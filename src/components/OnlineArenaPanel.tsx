import React, { useCallback, useEffect, useId, useMemo, useRef, useState } from 'react';
import {
  CalendarClock,
  Check,
  Clock,
  Copy,
  EyeOff,
  Flag,
  Globe,
  Handshake,
  Link2,
  Loader2,
  Microscope,
  RefreshCw,
  RotateCcw,
  Share2,
  ShieldCheck,
  Shuffle,
  Wifi,
  WifiOff,
  X,
  Zap,
} from 'lucide-react';
import { ChessBoard } from './ChessBoard';
import { DailyChessPanel } from './DailyChessPanel';
import { MoveHistoryPanel } from './MoveHistoryPanel';
import { PlayerStrip } from './PlayerStrip';
import { soundEngine } from '../core/audio/SoundEngine';
import { generateChess960Position } from '../core/chess/Chess960';
import { ChessRules, STARTING_FEN } from '../core/chess/ChessRules';
import { computeFogVisibleSquares } from '../core/chess/FogOfWar';
import { isPremoveExecutable, type PremoveSpec } from '../core/chess/premove';
import { cloudService, type CreatedRoomResponse } from '../core/cloud/CloudService';
import { listDailyGames } from '../core/cloud/DailyChessClient';
import {
  computeSeekRatingWindow,
  getSpeedBucket,
  MatchmakingClient,
  type MatchmakingSpeedBucket,
  type MatchmakingStatus,
  type MatchmakingVariant,
} from '../core/cloud/MatchmakingClient';
import {
  OnlineMatchClient,
  type MatchVariant,
  type OnlineConnectionStatus,
  type OnlineRoomEventPayload,
  type OnlineRoomSnapshot,
  type OnlineSeat,
} from '../core/cloud/OnlineMatchClient';
import { t, tf, type TranslationKey } from '../core/i18n/translations';
import type {
  AnalyzedMoveRecord,
  GameRecord,
  Locale,
  PieceColor,
  PromotionPiece,
} from '../core/storage/types';
import { Modal } from '../design-system/components/Modal';
import { getPlayRoomHref, useApp } from '../state/AppContext';

interface TimeControlOption {
  id: string;
  label: string;
  baseSeconds: number;
  incrementSeconds: number;
}

const ONLINE_TIME_CONTROLS: TimeControlOption[] = [
  { id: '1+0', label: '1+0', baseSeconds: 60, incrementSeconds: 0 },
  { id: '2+1', label: '2+1', baseSeconds: 120, incrementSeconds: 1 },
  { id: '3+0', label: '3+0', baseSeconds: 180, incrementSeconds: 0 },
  { id: '3+2', label: '3+2', baseSeconds: 180, incrementSeconds: 2 },
  { id: '5+0', label: '5+0', baseSeconds: 300, incrementSeconds: 0 },
  { id: '10+0', label: '10+0', baseSeconds: 600, incrementSeconds: 0 },
  { id: '15+10', label: '15+10', baseSeconds: 900, incrementSeconds: 10 },
  { id: '0+0', label: 'Unlimited', baseSeconds: 0, incrementSeconds: 0 },
];

const DEFAULT_ONLINE_TC = ONLINE_TIME_CONTROLS[5]; // 10+0
const MATCHMAKING_TIME_CONTROLS = ONLINE_TIME_CONTROLS.filter((tc) => tc.baseSeconds > 0);
const DEFAULT_MM_TC = MATCHMAKING_TIME_CONTROLS[4]; // 5+0
const LOW_CLOCK_TICK_THRESHOLD_MS = 20_000;

const SPEED_BUCKET_LABEL_KEYS: Record<MatchmakingSpeedBucket, TranslationKey> = {
  bullet: 'mmSpeedBullet',
  blitz: 'mmSpeedBlitz',
  rapid: 'mmSpeedRapid',
};

function formatElapsedTime(seconds: number): string {
  const safe = Math.max(0, Math.floor(seconds));
  const m = Math.floor(safe / 60);
  const s = safe % 60;
  return `${m}:${String(s).padStart(2, '0')}`;
}

type ExtendedRoomSnapshot = OnlineRoomSnapshot & {
  variant?: MatchVariant;
  initialFen?: string;
};

function formatOnlineTermination(termination: string | null | undefined, locale: Locale): string {
  const es = locale === 'es';
  const normalized = (termination ?? '').trim().toLowerCase();
  switch (normalized) {
    case 'king_capture':
      return t(locale, 'fogKingCaptureWins');
    case 'checkmate':
      return es ? 'Jaque mate' : 'Checkmate';
    case 'stalemate':
      return es ? 'Ahogado' : 'Stalemate';
    case 'threefold':
    case 'threefold_repetition':
      return es ? 'Triple repetición' : 'Threefold repetition';
    case 'insufficient':
    case 'insufficient_material':
      return es ? 'Material insuficiente' : 'Insufficient material';
    case 'fifty_move':
    case 'fifty-move':
    case '50_move':
      return es ? 'Regla de 50 jugadas' : '50-move rule';
    case 'timeout':
    case 'time_out':
      return es ? 'Tiempo agotado' : 'Time out';
    case 'abandonment':
      return es ? 'Abandono por desconexión' : 'Abandoned';
    case 'aborted':
      return es ? 'Partida abortada' : 'Match aborted';
    case 'resign':
    case 'resignation':
      return es ? 'Abandono' : 'Resignation';
    case 'agreement':
    case 'draw_agreement':
      return es ? 'Tablas por acuerdo' : 'Draw by agreement';
    case 'draw':
      return es ? 'Tablas' : 'Draw';
    default:
      return es ? 'Partida finalizada' : 'Match ended';
  }
}

interface OnlineArenaPanelProps {
  initialRoomCode?: string | null;
  onReviewPgn: (pgn: string) => void;
}

export const OnlineArenaPanel: React.FC<OnlineArenaPanelProps> = ({
  initialRoomCode,
  onReviewPgn,
}) => {
  const {
    user,
    pwa,
    cloudConfig,
    cloudUser,
    startGoogleSignIn,
    refreshCloudSession,
    recordGameResult,
    addXp,
    pushToast,
  } = useApp();

  const es = user.locale === 'es';
  const roomCodeInputId = useId();
  const [onlineSubTab, setOnlineSubTab] = useState<'live' | 'daily'>('live');
  const [dailyTurnCount, setDailyTurnCount] = useState<number>(0);
  const [timeControl, setTimeControl] = useState<TimeControlOption>(DEFAULT_ONLINE_TC);
  const [privateVariant, setPrivateVariant] = useState<MatchVariant>('standard');
  const [sidePref, setSidePref] = useState<'w' | 'b' | 'random'>('random');
  const [ratedToggle, setRatedToggle] = useState<boolean>(true);
  const [joinCodeInput, setJoinCodeInput] = useState<string>('');
  const [busy, setBusy] = useState<boolean>(false);
  const [confirmAction, setConfirmAction] = useState<'resign' | 'leave' | null>(null);

  // Public Matchmaking Queue state
  const mmClientRef = useRef<MatchmakingClient | null>(null);
  const [mmTimeControl, setMmTimeControl] = useState<TimeControlOption>(DEFAULT_MM_TC);
  const [mmVariant, setMmVariant] = useState<MatchmakingVariant>('standard');
  const [mmRatedToggle, setMmRatedToggle] = useState<boolean>(true);
  const [mmStatus, setMmStatus] = useState<MatchmakingStatus | 'idle'>('idle');
  const [mmQueueSize, setMmQueueSize] = useState<number | null>(null);
  const [mmSpeedBucket, setMmSpeedBucket] = useState<MatchmakingSpeedBucket>(() =>
    getSpeedBucket(DEFAULT_MM_TC.baseSeconds),
  );
  const [mmQueuedAt, setMmQueuedAt] = useState<number | null>(null);
  const [mmNowMs, setMmNowMs] = useState<number>(() => Date.now());

  // Active online room state
  const clientRef = useRef<OnlineMatchClient | null>(null);
  const [connStatus, setConnStatus] = useState<OnlineConnectionStatus>('idle');
  const [roomEvent, setRoomEvent] = useState<OnlineRoomEventPayload | null>(null);
  const [inviteUrl, setInviteUrl] = useState<string>('');
  const [orientation, setOrientation] = useState<PieceColor>('w');
  const [viewPly, setViewPly] = useState<number>(0);
  const [liveWhiteMs, setLiveWhiteMs] = useState<number>(600_000);
  const [liveBlackMs, setLiveBlackMs] = useState<number>(600_000);
  const [copiedLink, setCopiedLink] = useState<boolean>(false);
  const [latencyMs, setLatencyMs] = useState<number | null>(null);
  const [premove, setPremove] = useState<PremoveSpec | null>(null);

  const premoveRef = useRef<PremoveSpec | null>(null);
  const lastMovesLenRef = useRef<number>(0);
  const savedFinishedKeyRef = useRef<string>('');
  const clockOffsetMsRef = useRef<number>(0);
  const telemetryCalibratedRef = useRef<boolean>(false);
  const timeoutClaimedKeyRef = useRef<string>('');
  const clockAnchorRef = useRef<{
    whiteMs: number;
    blackMs: number;
    serverAnchorMs: number;
    running: boolean;
    turn: PieceColor;
    movesCount: number;
  }>({
    whiteMs: 600_000,
    blackMs: 600_000,
    serverAnchorMs: 0,
    running: false,
    turn: 'w',
    movesCount: 0,
  });

  const updatePremove = useCallback((next: PremoveSpec | null) => {
    premoveRef.current = next;
    setPremove(next);
  }, []);

  const ratedEnabled = Boolean(cloudUser) && ratedToggle;
  const mmRatedEnabled = Boolean(cloudUser) && mmRatedToggle;
  const mmSearching = mmStatus === 'connecting' || mmStatus === 'searching';

  const stopMatchmaking = useCallback(() => {
    mmClientRef.current?.dispose();
    mmClientRef.current = null;
    setMmStatus('idle');
    setMmQueuedAt(null);
    setMmQueueSize(null);
  }, []);

  const disconnectRoom = useCallback(() => {
    clientRef.current?.disconnect();
    clientRef.current = null;
    setRoomEvent(null);
    setInviteUrl('');
    setConnStatus('idle');
    setViewPly(0);
    setConfirmAction(null);
    setLatencyMs(null);
    updatePremove(null);
    lastMovesLenRef.current = 0;
    savedFinishedKeyRef.current = '';
    clockOffsetMsRef.current = 0;
    telemetryCalibratedRef.current = false;
    timeoutClaimedKeyRef.current = '';
  }, [updatePremove]);

  useEffect(() => {
    return () => {
      clientRef.current?.disconnect();
      mmClientRef.current?.dispose();
    };
  }, []);

  useEffect(() => {
    if (!mmSearching || !mmQueuedAt) return;
    const timer = setInterval(() => {
      setMmNowMs(Date.now());
    }, 1000);
    return () => clearInterval(timer);
  }, [mmSearching, mmQueuedAt]);

  const connectToRoom = useCallback(
    (code: string) => {
      const clean = code.trim().toUpperCase();
      if (!clean) return;

      stopMatchmaking();
      disconnectRoom();
      const baseInvite = `${window.location.origin}${getPlayRoomHref(clean, user.locale)}`;
      setInviteUrl(baseInvite);

      const client = new OnlineMatchClient({
        onStatus: (status) => setConnStatus(status),
        onError: (msg) => pushToast(msg, 'error'),
        onTelemetry: (telemetry) => {
          clockOffsetMsRef.current = telemetry.clockOffsetMs;
          telemetryCalibratedRef.current = true;
          setLatencyMs(telemetry.rttMs);
        },
        onState: (payload) => {
          setRoomEvent(payload);
          if (payload.yourRole === 'w' || payload.yourRole === 'b') {
            setOrientation(payload.yourRole);
          }

          if (!telemetryCalibratedRef.current) {
            clockOffsetMsRef.current = payload.serverTime - Date.now();
          }

          // Play subtle move audio when new moves arrive
          const nextCount = payload.room.moves.length;
          if (nextCount > lastMovesLenRef.current) {
            const latest = payload.room.moves[nextCount - 1];
            soundEngine.play(
              latest.san.includes('+') || latest.san.includes('#')
                ? 'check'
                : latest.san.includes('x')
                  ? 'capture'
                  : 'move',
            );
            setViewPly(nextCount);
          } else if (nextCount === 0 && lastMovesLenRef.current > 0) {
            // Rematch reset
            setViewPly(0);
            savedFinishedKeyRef.current = '';
            timeoutClaimedKeyRef.current = '';
            updatePremove(null);
            soundEngine.play('success');
          }
          lastMovesLenRef.current = nextCount;

          clockAnchorRef.current = {
            whiteMs: payload.room.whiteMs,
            blackMs: payload.room.blackMs,
            serverAnchorMs: payload.serverTime,
            running: payload.room.clockRunning,
            turn: payload.room.turn,
            movesCount: nextCount,
          };
          setLiveWhiteMs(payload.room.whiteMs);
          setLiveBlackMs(payload.room.blackMs);

          // Execute or clear queued premove when opponent move arrives or match ends
          if (payload.room.status !== 'active') {
            if (premoveRef.current) {
              updatePremove(null);
            }
          } else if (
            (payload.yourRole === 'w' || payload.yourRole === 'b') &&
            payload.room.turn === payload.yourRole &&
            premoveRef.current
          ) {
            const queued = premoveRef.current;
            updatePremove(null);
            if (isPremoveExecutable(payload.room.fen, queued)) {
              client.sendMove(queued.from, queued.to, queued.promotion);
            }
          }

          // Archive completed non-aborted game locally once and refresh verified PvP Elo if rated
          if (
            payload.room.status === 'finished' &&
            payload.room.result !== 'aborted' &&
            (payload.yourRole === 'w' || payload.yourRole === 'b')
          ) {
            const finishKey = `${payload.room.roomCode}:${payload.room.moves.length}:${payload.room.result}:${payload.room.termination}`;
            if (savedFinishedKeyRef.current !== finishKey) {
              savedFinishedKeyRef.current = finishKey;
              const myColor = payload.yourRole;
              const oppSeat = myColor === 'w' ? payload.room.black : payload.room.white;
              const myResult: 'win' | 'loss' | 'draw' =
                payload.room.result === 'draw'
                  ? 'draw'
                  : (payload.room.result === 'white' && myColor === 'w') ||
                      (payload.room.result === 'black' && myColor === 'b')
                    ? 'win'
                    : 'loss';
              const myDelta = payload.room.ratingUpdate
                ? myColor === 'w'
                  ? payload.room.ratingUpdate.whiteDelta
                  : payload.room.ratingUpdate.blackDelta
                : 0;

              const oppLabel = oppSeat
                ? `${oppSeat.displayName}${oppSeat.tag ? `#${oppSeat.tag}` : ''}`
                : es
                  ? 'Rival en línea'
                  : 'Online opponent';

              const rec: GameRecord = {
                id: `on_${Date.now()}`,
                playedAt: Date.now(),
                mode: 'online',
                playerColor: myColor,
                opponentName: oppLabel,
                opponentElo: oppSeat?.pvpElo ?? 1000,
                timeControlLabel: payload.room.timeControlLabel,
                result: myResult,
                termination: formatOnlineTermination(payload.room.termination, user.locale),
                accuracy: 0,
                eloDelta: myDelta,
                pgn: payload.room.pgn,
                finalFen: payload.room.fen,
                movesCount: payload.room.moves.length,
              };
              recordGameResult(rec);
              addXp(myResult === 'win' ? 40 : myResult === 'draw' ? 20 : 10, 'Online Match');
              soundEngine.play(myResult === 'win' ? 'victory' : 'check');
              if (payload.room.ratingUpdate) {
                void refreshCloudSession();
              }
            }
          }
        },
      });

      clientRef.current = client;
      const displayName = cloudUser?.displayName || user.name || 'Player';
      client.connect(clean, displayName);
    },
    [
      addXp,
      cloudUser?.displayName,
      disconnectRoom,
      es,
      pushToast,
      recordGameResult,
      refreshCloudSession,
      stopMatchmaking,
      updatePremove,
      user.locale,
      user.name,
    ],
  );

  // Auto-join room when opened via shared invite URL (`/play/XXXXXX` or `/es/play/XXXXXX`)
  const autoJoinedRef = useRef<string | null>(null);
  useEffect(() => {
    if (initialRoomCode && autoJoinedRef.current !== initialRoomCode) {
      autoJoinedRef.current = initialRoomCode;
      setOnlineSubTab('live');
      connectToRoom(initialRoomCode);
    }
  }, [connectToRoom, initialRoomCode]);

  // Fetch initial correspondence turn count badge for signed-in players
  useEffect(() => {
    if (!cloudUser || !pwa.isOnline) {
      return;
    }
    let active = true;
    void listDailyGames().then((res) => {
      if (active && res) {
        setDailyTurnCount(res.myTurnCount);
      }
    });
    return () => {
      active = false;
    };
  }, [cloudUser, pwa.isOnline]);

  const visibleDailyTurnCount = cloudUser && pwa.isOnline ? dailyTurnCount : 0;

  const fastClockTick = Boolean(
    roomEvent?.room.clockRunning &&
      (liveWhiteMs < LOW_CLOCK_TICK_THRESHOLD_MS ||
        liveBlackMs < LOW_CLOCK_TICK_THRESHOLD_MS),
  );

  // Smooth local clock ticking anchored to serverTime + clockOffsetMs (100ms under 20s, else 250ms)
  useEffect(() => {
    const tickMs = fastClockTick ? 100 : 250;
    const timer = setInterval(() => {
      const anchor = clockAnchorRef.current;
      if (!anchor.running) return;
      const estimatedServerNow = Date.now() + clockOffsetMsRef.current;
      const elapsed = Math.max(0, estimatedServerNow - anchor.serverAnchorMs);
      if (anchor.turn === 'w') {
        const nextW = Math.max(0, anchor.whiteMs - elapsed);
        setLiveWhiteMs(nextW);
        setLiveBlackMs(anchor.blackMs);
        if (nextW === 0) {
          const claimKey = `${anchor.turn}:${anchor.movesCount}`;
          if (timeoutClaimedKeyRef.current !== claimKey) {
            timeoutClaimedKeyRef.current = claimKey;
            clientRef.current?.claimTimeout();
          }
        }
      } else {
        const nextB = Math.max(0, anchor.blackMs - elapsed);
        setLiveBlackMs(nextB);
        setLiveWhiteMs(anchor.whiteMs);
        if (nextB === 0) {
          const claimKey = `${anchor.turn}:${anchor.movesCount}`;
          if (timeoutClaimedKeyRef.current !== claimKey) {
            timeoutClaimedKeyRef.current = claimKey;
            clientRef.current?.claimTimeout();
          }
        }
      }
    }, tickMs);
    return () => clearInterval(timer);
  }, [fastClockTick]);

  const handleStartQuickMatch = () => {
    stopMatchmaking();
    const now = Date.now();
    const bucket = getSpeedBucket(mmTimeControl.baseSeconds);
    setMmSpeedBucket(bucket);
    setMmQueuedAt(now);
    setMmNowMs(now);
    setMmQueueSize(null);
    setMmStatus('connecting');
    soundEngine.play('click');

    const mmClient = new MatchmakingClient({
      onStatus: (status, info) => {
        if (info?.speedBucket) setMmSpeedBucket(info.speedBucket);
        if (typeof info?.queueSize === 'number') setMmQueueSize(info.queueSize);
        if (status === 'error') {
          setMmStatus('idle');
          setMmQueuedAt(null);
          pushToast(info?.message || t(user.locale, 'mmErrorToast'), 'error');
        } else if (status === 'cancelled') {
          setMmStatus('idle');
          setMmQueuedAt(null);
        } else {
          setMmStatus(status);
        }
      },
      onMatched: (payload) => {
        soundEngine.play('victory');
        pushToast(
          tf(user.locale, 'mmMatchedToast', {
            opponent: payload.opponentName,
            elo: payload.opponentElo,
          }),
          'xp',
        );
        connectToRoom(payload.roomCode);
      },
    });
    mmClientRef.current = mmClient;
    mmClient.startSeek({
      baseSeconds: mmTimeControl.baseSeconds,
      incrementSeconds: mmTimeControl.incrementSeconds,
      rated: mmRatedEnabled,
      variant: mmVariant,
      playerName: cloudUser?.displayName || user.name || 'Player',
      rating: cloudUser?.pvpElo ?? user.elo,
      rd: cloudUser?.pvpRd ?? user.ratingDeviation,
    });
  };

  const handleCancelQuickMatch = () => {
    soundEngine.play('click');
    mmClientRef.current?.cancelSeek();
    mmClientRef.current = null;
    setMmStatus('idle');
    setMmQueuedAt(null);
    setMmQueueSize(null);
  };

  const handleCreateRoom = async () => {
    setBusy(true);
    try {
      let created: CreatedRoomResponse | null = null;
      const guestName = cloudUser?.displayName || user.name || 'Player';
      if (privateVariant === 'chess960') {
        const pos = generateChess960Position();
        created = await cloudService.createOnlineRoom({
          timeControlLabel: timeControl.label,
          baseSeconds: timeControl.baseSeconds,
          incrementSeconds: timeControl.incrementSeconds,
          hostColorPref: sidePref,
          rated: ratedEnabled,
          guestName,
          variant: 'chess960',
          initialFen: pos.fen,
        });
      } else if (privateVariant === 'fog_of_war') {
        created = await cloudService.createOnlineRoom({
          timeControlLabel: timeControl.label,
          baseSeconds: timeControl.baseSeconds,
          incrementSeconds: timeControl.incrementSeconds,
          hostColorPref: sidePref,
          rated: false,
          guestName,
          variant: 'fog_of_war',
        });
      } else {
        created = await cloudService.createOnlineRoom({
          timeControlLabel: timeControl.label,
          baseSeconds: timeControl.baseSeconds,
          incrementSeconds: timeControl.incrementSeconds,
          hostColorPref: sidePref,
          rated: ratedEnabled,
          guestName,
          variant: 'standard',
        });
      }
      if (!created) {
        pushToast(
          es
            ? 'Las salas en línea no están disponibles ahora. Revisa tu conexión a internet e inténtalo de nuevo.'
            : 'Online rooms are unavailable right now. Check your internet connection and try again.',
          'error',
        );
        return;
      }
      connectToRoom(created.roomCode);
      setInviteUrl(`${window.location.origin}${getPlayRoomHref(created.roomCode, user.locale)}`);
    } finally {
      setBusy(false);
    }
  };

  const handleJoinRoom = async () => {
    const clean = joinCodeInput.trim().toUpperCase().replace(/[^A-Z0-9]/g, '');
    if (clean.length < 4) {
      pushToast(es ? 'Ingresa un código de sala válido' : 'Enter a valid room code', 'error');
      return;
    }
    setBusy(true);
    try {
      const info = await cloudService.getRoomInfo(clean);
      if (!info) {
        pushToast(
          es ? 'Sala no encontrada o expirada' : 'Room not found or expired',
          'error',
        );
        return;
      }
      connectToRoom(clean);
    } finally {
      setBusy(false);
    }
  };

  const handleCopyInvite = () => {
    if (!inviteUrl) return;
    void navigator.clipboard?.writeText(inviteUrl);
    setCopiedLink(true);
    setTimeout(() => setCopiedLink(false), 2000);
    pushToast(t(user.locale, 'arenaOnlineInviteCopied'), 'xp');
  };

  const handleShareInvite = async () => {
    if (!inviteUrl || !roomEvent) return;
    if (typeof navigator.share === 'function') {
      try {
        await navigator.share({
          title: es ? 'ELOQUEST: Partida de ajedrez en vivo' : 'ELOQUEST: Live chess match',
          text: es
            ? `Únete a mi partida de ajedrez en ELOQUEST. Sala: ${roomEvent.room.roomCode}`
            : `Join my live chess match on ELOQUEST. Room: ${roomEvent.room.roomCode}`,
          url: inviteUrl,
        });
        return;
      } catch {
        // Fallback to copy
      }
    }
    handleCopyInvite();
  };

  const room: ExtendedRoomSnapshot | null = (roomEvent?.room as ExtendedRoomSnapshot | undefined) ?? null;
  const yourRole = roomEvent?.yourRole ?? 'spectator';
  const roomInitialFen = room?.initialFen || STARTING_FEN;
  const roomVariant: MatchVariant =
    room?.variant === 'chess960'
      ? 'chess960'
      : room?.variant === 'fog_of_war'
        ? 'fog_of_war'
        : 'standard';
  const isFogRoom = roomVariant === 'fog_of_war';
  const isFogActive = Boolean(room && isFogRoom && room.status !== 'finished');

  const fogVisibleSquares = useMemo<ReadonlySet<string> | null>(() => {
    if (!room || !isFogActive) return null;
    if (yourRole === 'w' || yourRole === 'b') {
      return computeFogVisibleSquares(room.fen, yourRole);
    }
    return new Set<string>();
  }, [room, isFogActive, yourRole]);

  const moveRecords: AnalyzedMoveRecord[] = useMemo(() => {
    if (!room) return [];
    return room.moves.map((m) => ({
      ply: m.ply,
      san: m.san,
      uci: m.uci,
      fenAfter: m.fenAfter,
      evalWhiteCp: 0,
      scoreDisplay: '',
    }));
  }, [room]);

  const displayedFen = !room
    ? roomInitialFen
    : isFogActive
      ? room.fen
      : viewPly === 0
        ? roomInitialFen
        : room.moves[viewPly - 1]?.fenAfter ?? room.fen;

  const displayedLastMove =
    room && !isFogActive && viewPly > 0 && room.moves[viewPly - 1]
      ? {
          from: room.moves[viewPly - 1].uci.slice(0, 2),
          to: room.moves[viewPly - 1].uci.slice(2, 4),
        }
      : room && isFogActive && room.moves.length > 0
        ? {
            from: room.moves[room.moves.length - 1].uci.slice(0, 2),
            to: room.moves[room.moves.length - 1].uci.slice(2, 4),
          }
        : null;

  const material = useMemo(() => {
    if (isFogActive) {
      return { whiteCaptured: [], blackCaptured: [], whiteAdvantage: 0 };
    }
    return new ChessRules(displayedFen).getMaterialBalance();
  }, [displayedFen, isFogActive]);

  const canPlayMove = Boolean(
    room &&
      room.status === 'active' &&
      (yourRole === 'w' || yourRole === 'b') &&
      room.turn === yourRole &&
      (isFogActive || viewPly === room.moves.length),
  );

  const canQueuePremove = Boolean(
    !isFogActive &&
      user.premoveEnabled !== false &&
      room &&
      room.status === 'active' &&
      (yourRole === 'w' || yourRole === 'b') &&
      room.turn !== yourRole &&
      viewPly === room.moves.length,
  );

  const handleOnlineMove = (from: string, to: string, promo?: PromotionPiece) => {
    if (!room) return;
    if (!isFogActive && viewPly !== room.moves.length) {
      setViewPly(room.moves.length);
      return;
    }
    if (!canPlayMove) return;
    clientRef.current?.sendMove(from, to, promo);
  };

  const renderSeatBar = (color: PieceColor, seat: OnlineSeat | null) => {
    const isTurn = Boolean(room?.status === 'active' && room.turn === color);
    const isLocalSeat = yourRole === color;
    const ms = color === 'w' ? liveWhiteMs : liveBlackMs;
    const captured = color === 'w' ? material.whiteCaptured : material.blackCaptured;
    const adv = color === 'w' ? material.whiteAdvantage : -material.whiteAdvantage;

    return (
      <PlayerStrip
        name={seat ? seat.displayName : t(user.locale, 'arenaOnlineWaitingOpponent')}
        subtitle={color === 'w' ? t(user.locale, 'white') : t(user.locale, 'black')}
        tag={seat?.tag ?? null}
        badgeText={seat && !seat.tag ? (es ? 'Invitado' : 'Guest') : null}
        rating={seat?.authenticated ? `PvP ${seat.pvpElo}` : null}
        avatarColor={color}
        connectionStatus={seat ? (seat.connected ? 'connected' : 'offline') : 'offline'}
        captured={captured}
        advantage={adv}
        clockMs={room && room.baseSeconds > 0 ? ms : null}
        latencyMs={isLocalSeat && connStatus === 'connected' ? latencyMs : null}
        isTurn={isTurn}
      />
    );
  };

  // ==================== VIEW 1: ONLINE LOBBY SETUP ====================
  if (!room) {
    const onlineAvailable = pwa.isOnline && cloudConfig?.multiplayerEnabled !== false;
    const effectiveRd = cloudUser?.pvpRd ?? user.ratingDeviation;
    const mmElapsedSec = mmQueuedAt ? Math.max(0, Math.floor((mmNowMs - mmQueuedAt) / 1000)) : 0;
    const mmWindow = mmQueuedAt
      ? computeSeekRatingWindow({ queuedAt: mmQueuedAt, rd: effectiveRd }, mmNowMs)
      : 75;

    return (
      <div className="eq-stack">
        {/* Online Mode Sub-Tabs: Live vs Daily Correspondence Chess */}
        <div
          className="eq-row"
          style={{ gap: 8, flexWrap: 'wrap' }}
          role="tablist"
          aria-label={t(user.locale, 'arenaTabOnline')}
        >
          <button
            type="button"
            role="tab"
            aria-selected={onlineSubTab === 'live'}
            className={`eq-pill ${onlineSubTab === 'live' ? 'eq-pill--active' : ''}`}
            onClick={() => {
              setOnlineSubTab('live');
              soundEngine.play('click');
            }}
          >
            <Zap size={14} aria-hidden="true" />
            {t(user.locale, 'onlineSubTabLive')}
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={onlineSubTab === 'daily'}
            className={`eq-pill ${onlineSubTab === 'daily' ? 'eq-pill--active' : ''}`}
            onClick={() => {
              setOnlineSubTab('daily');
              soundEngine.play('click');
            }}
          >
            <CalendarClock size={14} aria-hidden="true" />
            {t(user.locale, 'onlineSubTabDaily')}
            {visibleDailyTurnCount > 0 && (
              <span className="eq-badge eq-badge--forest eq-mono" style={{ marginLeft: 4 }}>
                {tf(user.locale, 'dailyYourTurnBadge', { count: visibleDailyTurnCount })}
              </span>
            )}
          </button>
        </div>

        {onlineSubTab === 'daily' ? (
          <DailyChessPanel onTurnCountChange={setDailyTurnCount} />
        ) : (
          <>
        {/* Quick Match (Public Matchmaking Queue) */}
        <section
          className="eq-card eq-matchmaking-panel eq-stack"
          aria-label={t(user.locale, 'mmTitle')}
        >
          <div className="eq-row-between" style={{ flexWrap: 'wrap', gap: 10 }}>
            <div>
              <div className="eq-row" style={{ gap: 8 }}>
                <Zap size={19} color="var(--text-accent)" aria-hidden="true" />
                <h2 style={{ fontSize: '1.2rem', margin: 0 }}>{t(user.locale, 'mmTitle')}</h2>
                <span className="eq-badge eq-badge--forest">
                  {tf(user.locale, 'mmQueuePool', {
                    bucket: t(user.locale, SPEED_BUCKET_LABEL_KEYS[mmSpeedBucket]),
                  })}
                </span>
              </div>
              <p style={{ margin: '4px 0 0', fontSize: '0.84rem', color: 'var(--text-secondary)' }}>
                {t(user.locale, 'mmSubtitle')}
              </p>
            </div>
            <span className="eq-badge eq-badge--gold eq-mono">
              {cloudUser ? `PvP ${cloudUser.pvpElo}` : `Elo ${user.elo}`}
            </span>
          </div>

          {mmSearching ? (
            <div
              className="eq-matchmaking-searching"
              role="status"
              aria-live="polite"
            >
              <div className="eq-row-between" style={{ flexWrap: 'wrap', gap: 12 }}>
                <div className="eq-row" style={{ gap: 10 }}>
                  <Loader2
                    size={20}
                    color="var(--text-accent)"
                    className="eq-spin"
                    aria-hidden="true"
                  />
                  <div>
                    <strong style={{ fontSize: '0.94rem', color: 'var(--text-primary)' }}>
                      {mmStatus === 'connecting'
                        ? t(user.locale, 'mmConnecting')
                        : t(user.locale, 'mmSearching')}
                    </strong>
                    <div className="eq-row" style={{ gap: 8, flexWrap: 'wrap', marginTop: 4 }}>
                      <span className="eq-badge eq-badge--forest eq-mono">
                        {mmTimeControl.label}
                      </span>
                      <span className="eq-badge eq-badge--gold">
                        {mmVariant === 'chess960'
                          ? t(user.locale, 'mmVariantChess960')
                          : t(user.locale, 'mmVariantStandard')}
                      </span>
                      <span className="eq-mono" style={{ fontSize: '0.78rem', color: 'var(--text-secondary)' }}>
                        {tf(user.locale, 'mmElapsedTime', {
                          time: formatElapsedTime(mmElapsedSec),
                        })}
                      </span>
                      <span className="eq-mono" style={{ fontSize: '0.78rem', color: 'var(--text-accent)', fontWeight: 700 }}>
                        {tf(user.locale, 'mmRatingWindow', { window: mmWindow })}
                      </span>
                      {typeof mmQueueSize === 'number' && mmQueueSize > 0 && (
                        <span className="eq-mono" style={{ fontSize: '0.76rem', color: 'var(--text-muted)' }}>
                          {tf(user.locale, 'mmQueuePlayers', { count: mmQueueSize })}
                        </span>
                      )}
                    </div>
                  </div>
                </div>

                <button
                  type="button"
                  className="eq-btn eq-btn--outline eq-btn--sm"
                  onClick={handleCancelQuickMatch}
                >
                  <X size={14} aria-hidden="true" />
                  {t(user.locale, 'mmCancelSearch')}
                </button>
              </div>
            </div>
          ) : (
            <>
              <div>
                <div className="eq-display-kicker" style={{ marginBottom: 8 }}>
                  {t(user.locale, 'arenaTimeControlLabel')}
                </div>
                <div className="eq-wrap-pills">
                  {MATCHMAKING_TIME_CONTROLS.map((tc) => (
                    <button
                      key={tc.id}
                      type="button"
                      aria-pressed={mmTimeControl.id === tc.id}
                      className={`eq-pill ${mmTimeControl.id === tc.id ? 'eq-pill--active' : ''}`}
                      onClick={() => {
                        setMmTimeControl(tc);
                        setMmSpeedBucket(getSpeedBucket(tc.baseSeconds));
                        soundEngine.play('click');
                      }}
                    >
                      <Clock size={14} aria-hidden="true" />
                      {tc.label}
                    </button>
                  ))}
                </div>
              </div>

              <div className="eq-row-between" style={{ flexWrap: 'wrap', gap: 12 }}>
                <div>
                  <div className="eq-display-kicker" style={{ marginBottom: 8 }}>
                    {t(user.locale, 'mmVariantLabel')}
                  </div>
                  <div
                    className="eq-row"
                    style={{ gap: 8, flexWrap: 'wrap' }}
                    role="group"
                    aria-label={t(user.locale, 'mmVariantLabel')}
                  >
                    {(['standard', 'chess960'] as const).map((variantOption) => (
                      <button
                        key={variantOption}
                        type="button"
                        aria-pressed={mmVariant === variantOption}
                        className={`eq-pill ${mmVariant === variantOption ? 'eq-pill--active' : ''}`}
                        onClick={() => {
                          setMmVariant(variantOption);
                          soundEngine.play('click');
                        }}
                      >
                        {variantOption === 'chess960' && <Shuffle size={13} aria-hidden="true" />}
                        {variantOption === 'chess960'
                          ? t(user.locale, 'mmVariantChess960')
                          : t(user.locale, 'mmVariantStandard')}
                      </button>
                    ))}
                  </div>
                </div>

                <label
                  className={`eq-switch ${!cloudUser ? 'eq-switch--disabled' : ''}`}
                  style={{ paddingTop: 12 }}
                >
                  <input
                    type="checkbox"
                    checked={mmRatedEnabled}
                    disabled={!cloudUser}
                    onChange={(e) => setMmRatedToggle(e.target.checked)}
                  />
                  <span className="eq-switch-track" aria-hidden="true" />
                  <span>
                    {mmRatedEnabled
                      ? t(user.locale, 'mmRatedLabel')
                      : t(user.locale, 'mmCasualLabel')}
                  </span>
                </label>
              </div>

              <button
                type="button"
                className="eq-btn eq-btn--coral eq-btn--lg eq-btn--full"
                disabled={!onlineAvailable}
                onClick={handleStartQuickMatch}
              >
                <Zap size={18} aria-hidden="true" />
                {t(user.locale, 'mmFindOpponent')}
              </button>
            </>
          )}
        </section>

        {/* Private Invite Room & Join by Code */}
        <div className="eq-grid-12">
          <div className="eq-col-7 eq-card eq-stack">
            <div className="eq-row-between" style={{ flexWrap: 'wrap', gap: 8 }}>
              <div className="eq-row" style={{ gap: 8 }}>
                <Globe size={20} color="var(--text-accent)" aria-hidden="true" />
                <h2 style={{ fontSize: '1.2rem' }}>
                  {t(user.locale, 'mmPrivateRoomTitle')}
                </h2>
              </div>
              <span className="eq-badge eq-badge--forest">
                <ShieldCheck size={13} aria-hidden="true" />
                {es ? 'Partida cifrada en vivo' : 'Encrypted live match'}
              </span>
            </div>

            <p style={{ fontSize: '0.86rem', color: 'var(--text-secondary)' }}>
              {es
                ? 'Crea una sala instantánea y comparte el enlace con un amigo. Jugadas, relojes y privacidad de IP gestionados en tiempo real en el borde, incluso en datos móviles.'
                : 'Create an instant match room and share the invite link with a friend. Authoritative moves, Fischer clocks, and IP privacy over encrypted WebSockets, even on mobile data or school Wi-Fi.'}
            </p>

            {!onlineAvailable && (
              <div
                className="eq-card eq-card--subtle eq-row"
                role="status"
                aria-live="polite"
                style={{
                  padding: 12,
                  gap: 10,
                  background: 'var(--bg-warning-subtle)',
                  border: '1px solid var(--text-warning)',
                }}
              >
                <WifiOff size={18} color="var(--text-warning)" aria-hidden="true" />
                <span style={{ fontSize: '0.82rem', color: 'var(--text-primary)' }}>
                  {es
                    ? 'Modo sin conexión o despliegue estático detectado. Las partidas contra Stockfish 19 y dos jugadores locales siguen disponibles.'
                    : 'Offline mode or static-only host detected. Stockfish 19 AI and local pass and play remain fully available.'}
                </span>
              </div>
            )}

            <div>
              <div className="eq-display-kicker" style={{ marginBottom: 8 }}>
                {t(user.locale, 'arenaTimeControlLabel')}
              </div>
              <div className="eq-wrap-pills">
                {ONLINE_TIME_CONTROLS.map((tc) => (
                  <button
                    key={tc.id}
                    type="button"
                    aria-pressed={timeControl.id === tc.id}
                    className={`eq-pill ${timeControl.id === tc.id ? 'eq-pill--active' : ''}`}
                    onClick={() => {
                      setTimeControl(tc);
                      soundEngine.play('click');
                    }}
                  >
                    <Clock size={14} aria-hidden="true" />
                    {tc.id === '0+0' ? t(user.locale, 'unlimited') : tc.label}
                  </button>
                ))}
              </div>
            </div>

            <div>
              <div className="eq-display-kicker" style={{ marginBottom: 8 }}>
                {t(user.locale, 'mmVariantLabel')}
              </div>
              <div
                className="eq-row"
                style={{ gap: 8, flexWrap: 'wrap' }}
                role="group"
                aria-label={t(user.locale, 'mmVariantLabel')}
              >
                {(['standard', 'chess960', 'fog_of_war'] as const).map((variantOption) => (
                  <button
                    key={variantOption}
                    type="button"
                    aria-pressed={privateVariant === variantOption}
                    className={`eq-pill ${privateVariant === variantOption ? 'eq-pill--active' : ''}`}
                    onClick={() => {
                      setPrivateVariant(variantOption);
                      soundEngine.play('click');
                    }}
                  >
                    {variantOption === 'chess960' && <Shuffle size={13} aria-hidden="true" />}
                    {variantOption === 'fog_of_war' && <EyeOff size={13} aria-hidden="true" />}
                    {variantOption === 'chess960'
                      ? t(user.locale, 'mmVariantChess960')
                      : variantOption === 'fog_of_war'
                        ? t(user.locale, 'fogOfWarLabel')
                        : t(user.locale, 'mmVariantStandard')}
                    {variantOption === 'fog_of_war' && (
                      <span className="eq-badge eq-badge--forest" style={{ marginLeft: 4 }}>
                        {t(user.locale, 'fogOnlineOnlyBadge')}
                      </span>
                    )}
                  </button>
                ))}
              </div>
              {privateVariant === 'fog_of_war' && (
                <p style={{ margin: '6px 0 0', fontSize: '0.78rem', color: 'var(--text-secondary)' }}>
                  {t(user.locale, 'fogCasualNote')}
                </p>
              )}
            </div>

            <div className="eq-row-between" style={{ flexWrap: 'wrap', gap: 12 }}>
              <div>
                <div className="eq-display-kicker" style={{ marginBottom: 8 }}>
                  {t(user.locale, 'arenaColorLabel')}
                </div>
                <div className="eq-row" style={{ gap: 8, flexWrap: 'wrap' }}>
                  {(['w', 'b', 'random'] as const).map((side) => (
                    <button
                      key={side}
                      type="button"
                      aria-pressed={sidePref === side}
                      className={`eq-pill ${sidePref === side ? 'eq-pill--active' : ''}`}
                      onClick={() => setSidePref(side)}
                    >
                      {side === 'w'
                        ? t(user.locale, 'white')
                        : side === 'b'
                          ? t(user.locale, 'black')
                          : t(user.locale, 'random')}
                    </button>
                  ))}
                </div>
              </div>

              <label
                className={`eq-switch ${!cloudUser || privateVariant === 'fog_of_war' ? 'eq-switch--disabled' : ''}`}
                style={{ paddingTop: 12 }}
              >
                <input
                  type="checkbox"
                  checked={privateVariant === 'fog_of_war' ? false : ratedEnabled}
                  disabled={!cloudUser || privateVariant === 'fog_of_war'}
                  onChange={(e) => setRatedToggle(e.target.checked)}
                />
                <span className="eq-switch-track" aria-hidden="true" />
                <span>
                  {es
                    ? 'Partida PvP clasificatoria (Elo verificado)'
                    : 'Rated PvP match (verified Elo)'}
                </span>
              </label>
            </div>

            {!cloudUser && (
              <div
                className="eq-card eq-card--subtle eq-row-between"
                style={{ padding: '10px 14px', flexWrap: 'wrap', gap: 10 }}
              >
                <span style={{ fontSize: '0.8rem', color: 'var(--text-secondary)' }}>
                  {es
                    ? 'Juega al instante como invitado en partidas amistosas. Inicia sesión con Google para activar Elo PvP verificado.'
                    : 'Play right away as a guest in casual rooms. Optionally sign in with Google to enable server-verified PvP Elo.'}
                </span>
                {cloudConfig?.googleAuthEnabled && (
                  <button
                    type="button"
                    className="eq-btn eq-btn--outline eq-btn--sm"
                    onClick={() => startGoogleSignIn()}
                  >
                    {t(user.locale, 'profileCloudSignIn')}
                  </button>
                )}
              </div>
            )}

            <button
              type="button"
              className="eq-btn eq-btn--primary eq-btn--lg eq-btn--full"
              disabled={busy || !onlineAvailable}
              onClick={() => void handleCreateRoom()}
            >
              <Link2 size={18} aria-hidden="true" />
              {busy
                ? es
                  ? 'Creando sala…'
                  : 'Creating room…'
                : t(user.locale, 'arenaOnlineCreateRoom')}
            </button>
          </div>

          {/* Right Card: Join Existing Room Code */}
          <div
            className="eq-col-5 eq-card eq-card--forest eq-stack"
            style={{ justifyContent: 'space-between' }}
          >
            <div className="eq-stack-sm">
              <div className="eq-display-kicker" style={{ color: 'var(--eq-gold-400)' }}>
                {es ? '¿Tienes un código?' : 'Have an invite code?'}
              </div>
              <h2 style={{ fontSize: '1.3rem' }}>
                {es ? 'Unirse a una sala' : 'Join a friend’s room'}
              </h2>
              <p style={{ fontSize: '0.85rem', color: 'var(--text-on-hero-muted)' }}>
                {es
                  ? 'Ingresa el código de 6 caracteres o abre directamente el enlace compartido.'
                  : 'Enter the 6-character room code or open the invite link your friend sent you.'}
              </p>
            </div>

            <div className="eq-stack-sm">
              <label
                htmlFor={roomCodeInputId}
                style={{
                  fontSize: '0.8rem',
                  fontWeight: 600,
                  color: 'var(--text-on-hero)',
                }}
              >
                {t(user.locale, 'arenaOnlineRoomCode')}
              </label>
              <input
                id={roomCodeInputId}
                type="text"
                autoComplete="off"
                autoCapitalize="characters"
                spellCheck={false}
                value={joinCodeInput}
                onChange={(e) => setJoinCodeInput(e.target.value.toUpperCase().slice(0, 10))}
                placeholder="K7M9Q2"
                className="eq-input eq-mono"
                style={{
                  fontSize: '1.1rem',
                  fontWeight: 700,
                  letterSpacing: '0.18em',
                  textAlign: 'center',
                }}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') void handleJoinRoom();
                }}
              />
              <button
                type="button"
                className="eq-btn eq-btn--hero-outline"
                disabled={busy || joinCodeInput.trim().length < 4 || !onlineAvailable}
                onClick={() => void handleJoinRoom()}
              >
                <span>{t(user.locale, 'arenaOnlineJoinRoom')}</span>
                <Wifi size={18} aria-hidden="true" />
              </button>
            </div>
          </div>
        </div>
          </>
        )}
      </div>
    );
  }

  // ==================== VIEW 2: WAITING LOBBY OR LIVE ONLINE MATCH ====================
  const topColor: PieceColor = orientation === 'w' ? 'b' : 'w';
  const bottomColor: PieceColor = orientation;
  const topSeat = topColor === 'w' ? room.white : room.black;
  const bottomSeat = bottomColor === 'w' ? room.white : room.black;
  const isActivePlayer =
    room.status === 'active' && (yourRole === 'w' || yourRole === 'b');
  const localizedTermination = formatOnlineTermination(room.termination, user.locale);

  const incomingDrawOffer =
    isActivePlayer &&
    Boolean(room.drawOfferBy) &&
    room.drawOfferBy !== yourRole;

  const connStatusLabel =
    connStatus === 'connected'
      ? t(user.locale, 'arenaOnlineConnected')
      : connStatus === 'reconnecting'
        ? t(user.locale, 'arenaOnlineReconnecting')
        : connStatus === 'connecting'
          ? t(user.locale, 'arenaOnlineConnecting')
          : t(user.locale, 'arenaOnlineDisconnected');

  return (
    <div className="eq-grid-12">
      {/* Left: Live Board & Player Bars */}
      <div className="eq-col-8 eq-stack-sm">
        {/* Waiting Invite Banner */}
        {room.status === 'waiting' && (
          <div className="eq-card eq-card--forest eq-stack-sm" style={{ padding: 18 }}>
            <div className="eq-row-between" style={{ flexWrap: 'wrap', gap: 10 }}>
              <div>
                <div className="eq-display-kicker" style={{ color: 'var(--eq-gold-400)' }}>
                  {t(user.locale, 'arenaOnlineWaitingOpponent')}
                </div>
                <div className="eq-row" style={{ gap: 10, marginTop: 4, flexWrap: 'wrap' }}>
                  <span
                    className="eq-mono"
                    style={{ fontSize: '1.5rem', fontWeight: 700, letterSpacing: '0.14em' }}
                  >
                    {room.roomCode}
                  </span>
                  <span className="eq-badge eq-badge--gold">{room.timeControlLabel}</span>
                  {roomVariant === 'chess960' && (
                    <span className="eq-badge eq-badge--coral">
                      <Shuffle size={12} aria-hidden="true" />
                      {t(user.locale, 'chess960Label')}
                    </span>
                  )}
                  {isFogRoom && (
                    <span className="eq-badge eq-badge--coral">
                      <EyeOff size={12} aria-hidden="true" />
                      {t(user.locale, 'fogOfWarLabel')}
                    </span>
                  )}
                  {room.ratedRequested && !isFogRoom && (
                    <span
                      className="eq-badge"
                      style={{ background: 'rgba(255,255,255,0.16)', color: '#ffffff' }}
                    >
                      {t(user.locale, 'arenaOnlineRated')}
                    </span>
                  )}
                </div>
              </div>

              <div className="eq-row" style={{ gap: 8, flexWrap: 'wrap' }}>
                <button
                  type="button"
                  className="eq-btn eq-btn--coral eq-btn--sm"
                  onClick={handleCopyInvite}
                >
                  {copiedLink ? (
                    <Check size={14} aria-hidden="true" />
                  ) : (
                    <Copy size={14} aria-hidden="true" />
                  )}
                  {copiedLink
                    ? es
                      ? 'Copiado'
                      : 'Copied'
                    : t(user.locale, 'arenaOnlineCopyInvite')}
                </button>
                <button
                  type="button"
                  className="eq-btn eq-btn--sm"
                  style={{ background: 'rgba(255,255,255,0.14)', color: '#ffffff' }}
                  onClick={() => void handleShareInvite()}
                >
                  <Share2 size={14} aria-hidden="true" />
                  {t(user.locale, 'arenaOnlineShareInvite')}
                </button>
              </div>
            </div>
          </div>
        )}

        {/* Fog of War Status Strip */}
        {isFogRoom && (
          <div
            className="eq-card eq-card--subtle eq-row"
            role="status"
            aria-live="polite"
            style={{ padding: '10px 14px', gap: 8, flexWrap: 'wrap' }}
          >
            <span className="eq-badge eq-badge--coral">
              <EyeOff size={12} aria-hidden="true" />
              {t(user.locale, 'fogOfWarLabel')}
            </span>
            {room.status === 'finished' ? (
              <span className="eq-badge eq-badge--forest">
                {t(user.locale, 'fogFullGameRevealed')}
              </span>
            ) : (
              <>
                <span className="eq-badge eq-badge--forest">
                  {t(user.locale, 'fogHiddenPiecesBadge')}
                </span>
                <span className="eq-badge eq-badge--gold">
                  {t(user.locale, 'fogKingCaptureWins')}
                </span>
                {yourRole === 'spectator' && (
                  <span style={{ fontSize: '0.78rem', color: 'var(--text-secondary)' }}>
                    {t(user.locale, 'fogSpectatorNotice')}
                  </span>
                )}
              </>
            )}
          </div>
        )}

        {/* Incoming Draw Offer */}
        {incomingDrawOffer && (
          <div
            className="eq-card eq-row-between"
            role="status"
            aria-live="polite"
            style={{
              padding: '12px 16px',
              borderColor: 'var(--accent-gold)',
              background: 'var(--bg-gold-subtle)',
              flexWrap: 'wrap',
              gap: 10,
            }}
          >
            <strong style={{ fontSize: '0.88rem', color: 'var(--text-primary)' }}>
              {es ? 'Tu rival ofrece tablas.' : 'Your opponent offered a draw.'}
            </strong>
            <div className="eq-row" style={{ gap: 8, flexWrap: 'wrap' }}>
              <button
                type="button"
                className="eq-btn eq-btn--primary eq-btn--sm"
                onClick={() => clientRef.current?.acceptDraw()}
              >
                {t(user.locale, 'arenaAcceptDraw')}
              </button>
              <button
                type="button"
                className="eq-btn eq-btn--outline eq-btn--sm"
                onClick={() => clientRef.current?.declineDraw()}
              >
                {t(user.locale, 'arenaDeclineDraw')}
              </button>
            </div>
          </div>
        )}

        {renderSeatBar(topColor, topSeat)}

        <div className="eq-board-stage">
          <div style={{ flex: 1 }}>
            <ChessBoard
              fen={displayedFen}
              orientation={orientation}
              boardTheme={user.boardTheme}
              showCoordinates={user.showCoordinates}
              interactive={canPlayMove}
              allowedColor={yourRole === 'w' || yourRole === 'b' ? yourRole : 'both'}
              premoveEnabled={canQueuePremove}
              premoveColor={yourRole === 'w' || yourRole === 'b' ? yourRole : undefined}
              premove={premove}
              onPremoveChange={updatePremove}
              lastMove={displayedLastMove}
              fogVisibleSquares={fogVisibleSquares}
              locale={user.locale}
              onMove={handleOnlineMove}
            />
          </div>
        </div>

        {renderSeatBar(bottomColor, bottomSeat)}
      </div>

      {/* Right: Match Status, Controls & Move History */}
      <div className="eq-col-4 eq-stack-sm">
        <div className="eq-card eq-stack-sm">
          <div className="eq-row-between" style={{ gap: 8, flexWrap: 'wrap' }}>
            <div className="eq-row" style={{ gap: 6 }} title={connStatusLabel}>
              <Wifi
                size={15}
                color={
                  connStatus === 'connected' ? 'var(--text-accent)' : 'var(--text-warning)'
                }
                aria-hidden="true"
              />
              <span className="eq-mono" style={{ fontSize: '0.8rem', fontWeight: 700 }}>
                {room.roomCode}
              </span>
            </div>
            <div className="eq-row" style={{ gap: 6, flexWrap: 'wrap' }}>
              {roomVariant === 'chess960' && (
                <span className="eq-badge eq-badge--gold">
                  <Shuffle size={12} aria-hidden="true" />
                  {t(user.locale, 'chess960Label')}
                </span>
              )}
              {isFogRoom && (
                <span className="eq-badge eq-badge--coral">
                  <EyeOff size={12} aria-hidden="true" />
                  {t(user.locale, 'fogOfWarLabel')}
                </span>
              )}
              <span className="eq-badge eq-badge--forest">
                {room.ratedActive
                  ? t(user.locale, 'arenaOnlineRated')
                  : t(user.locale, 'arenaOnlineCasual')}
              </span>
            </div>
          </div>

          <div
            role="status"
            aria-live="polite"
            style={{ fontSize: '0.82rem', color: 'var(--text-secondary)' }}
          >
            {room.status === 'waiting'
              ? es
                ? 'Envía el enlace a tu amigo para comenzar.'
                : 'Share the invite link to start playing.'
              : room.status === 'active'
                ? room.turn === yourRole
                  ? es
                    ? 'Es tu turno.'
                    : 'Your turn to move.'
                  : es
                    ? 'Turno del rival…'
                    : 'Opponent is thinking…'
                : es
                  ? `Partida terminada (${localizedTermination}).`
                  : `Match finished (${localizedTermination}).`}
          </div>

          {/* Game Over Summary & Rematch */}
          {room.status === 'finished' && (
            <div className="eq-card eq-card--subtle eq-stack-sm" style={{ padding: 14 }}>
              <div style={{ fontWeight: 700, fontSize: '1rem' }}>
                {room.result === 'aborted'
                  ? es
                    ? 'Partida abortada'
                    : 'Match aborted'
                  : room.result === 'draw'
                    ? es
                      ? 'Tablas'
                      : 'Draw'
                    : room.result === 'white'
                      ? es
                        ? 'Ganan las blancas'
                        : 'White wins'
                      : es
                        ? 'Ganan las negras'
                        : 'Black wins'}
              </div>
              <div style={{ fontSize: '0.78rem', color: 'var(--text-secondary)' }}>
                {localizedTermination}
              </div>

              {room.ratingUpdate && (yourRole === 'w' || yourRole === 'b') && (
                <div className="eq-badge eq-badge--gold eq-mono">
                  PvP Elo:{' '}
                  {yourRole === 'w'
                    ? `${room.ratingUpdate.whiteDelta >= 0 ? '+' : ''}${room.ratingUpdate.whiteDelta} → ${room.ratingUpdate.whiteNewElo}`
                    : `${room.ratingUpdate.blackDelta >= 0 ? '+' : ''}${room.ratingUpdate.blackDelta} → ${room.ratingUpdate.blackNewElo}`}
                </div>
              )}

              <div className="eq-row" style={{ gap: 8, flexWrap: 'wrap', marginTop: 4 }}>
                {(yourRole === 'w' || yourRole === 'b') && (
                  <button
                    type="button"
                    className="eq-btn eq-btn--primary eq-btn--sm"
                    disabled={room.rematchVotes.includes(yourRole)}
                    onClick={() => clientRef.current?.requestRematch()}
                  >
                    <RefreshCw size={14} aria-hidden="true" />
                    {room.rematchVotes.includes(yourRole)
                      ? es
                        ? 'Revancha solicitada…'
                        : 'Rematch requested…'
                      : t(user.locale, 'arenaRematch')}
                  </button>
                )}
                {room.pgn && (
                  <button
                    type="button"
                    className="eq-btn eq-btn--outline eq-btn--sm"
                    onClick={() => {
                      const pgn = room.pgn;
                      disconnectRoom();
                      onReviewPgn(pgn);
                    }}
                  >
                    <Microscope size={14} aria-hidden="true" />
                    {t(user.locale, 'reviewGame')}
                  </button>
                )}
              </div>
            </div>
          )}

          {/* Action Controls */}
          <div className="eq-row" style={{ gap: 8, flexWrap: 'wrap' }}>
            <button
              type="button"
              className="eq-btn eq-btn--outline eq-btn--sm"
              onClick={() => setOrientation((o) => (o === 'w' ? 'b' : 'w'))}
            >
              <RotateCcw size={14} aria-hidden="true" /> {t(user.locale, 'flipBoard')}
            </button>

            {isActivePlayer && (
              <>
                <button
                  type="button"
                  className="eq-btn eq-btn--outline eq-btn--sm"
                  disabled={room.drawOfferBy === yourRole}
                  onClick={() => clientRef.current?.offerDraw()}
                >
                  <Handshake size={14} aria-hidden="true" />
                  {room.drawOfferBy === yourRole
                    ? es
                      ? 'Tablas ofrecidas'
                      : 'Draw offered'
                    : t(user.locale, 'arenaOfferDraw')}
                </button>
                <button
                  type="button"
                  className="eq-btn eq-btn--danger eq-btn--sm"
                  onClick={() => setConfirmAction('resign')}
                >
                  <Flag size={14} aria-hidden="true" /> {t(user.locale, 'resign')}
                </button>
              </>
            )}

            <button
              type="button"
              className="eq-btn eq-btn--ghost eq-btn--sm"
              onClick={() => {
                if (isActivePlayer) {
                  setConfirmAction('leave');
                } else {
                  disconnectRoom();
                }
              }}
            >
              {es ? 'Salir de la sala' : 'Leave room'}
            </button>
          </div>
        </div>

        <MoveHistoryPanel
          moves={moveRecords}
          activePly={viewPly}
          locale={user.locale}
          onSelectPly={(ply) => {
            setViewPly(ply);
            if (ply !== room.moves.length && premoveRef.current) {
              updatePremove(null);
            }
          }}
        />
      </div>

      {/* Confirmation Guard Modal for Active PvP Match */}
      <Modal
        open={Boolean(confirmAction)}
        onClose={() => setConfirmAction(null)}
        closeLabel={t(user.locale, 'modalClose')}
        title={
          confirmAction === 'resign'
            ? t(user.locale, 'confirmResignTitle')
            : es
              ? '¿Salir de la partida en curso?'
              : 'Leave active match?'
        }
      >
        <div className="eq-stack">
          <p style={{ fontSize: '0.88rem', color: 'var(--text-secondary)', margin: 0 }}>
            {confirmAction === 'resign'
              ? t(user.locale, 'confirmResignBody')
              : room.ratedActive
                ? es
                  ? 'Esta es una partida PvP clasificatoria en curso. Si sales ahora, tu reloj seguirá corriendo hasta que vuelvas o se agote el tiempo.'
                  : 'This is an active rated PvP match. Leaving keeps your clock running until you reconnect or time runs out.'
                : es
                  ? 'Te desconectarás de la sala mientras la partida sigue en curso.'
                  : 'You will disconnect from the room while the match is still in progress.'}
          </p>
          <div className="eq-row" style={{ gap: 10, justifyContent: 'flex-end', flexWrap: 'wrap' }}>
            <button
              type="button"
              className="eq-btn eq-btn--outline"
              onClick={() => setConfirmAction(null)}
            >
              {t(user.locale, 'cancel')}
            </button>
            <button
              type="button"
              className="eq-btn eq-btn--danger"
              onClick={() => {
                const action = confirmAction;
                setConfirmAction(null);
                if (action === 'resign') {
                  clientRef.current?.resign();
                } else if (action === 'leave') {
                  disconnectRoom();
                }
              }}
            >
              {confirmAction === 'resign'
                ? es
                  ? 'Rendirse en la partida'
                  : 'Resign match'
                : es
                  ? 'Salir de la sala'
                  : 'Leave room'}
            </button>
          </div>
        </div>
      </Modal>
    </div>
  );
};

