import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Check,
  Clock,
  Copy,
  Flag,
  Globe,
  Handshake,
  Link2,
  Microscope,
  RefreshCw,
  RotateCcw,
  Share2,
  ShieldCheck,
  Wifi,
  WifiOff,
} from 'lucide-react';
import { ChessBoard } from './ChessBoard';
import { MoveHistoryPanel } from './MoveHistoryPanel';
import { soundEngine } from '../core/audio/SoundEngine';
import { ChessRules, STARTING_FEN } from '../core/chess/ChessRules';
import { PIECE_UNICODE } from '../core/chess/pieces';
import { cloudService } from '../core/cloud/CloudService';
import {
  OnlineMatchClient,
  type OnlineConnectionStatus,
  type OnlineRoomEventPayload,
  type OnlineSeat,
} from '../core/cloud/OnlineMatchClient';
import { t } from '../core/i18n/translations';
import type {
  AnalyzedMoveRecord,
  GameRecord,
  PieceColor,
  PromotionPiece,
} from '../core/storage/types';
import { useApp } from '../state/AppContext';

interface TimeControlOption {
  id: string;
  label: string;
  baseSeconds: number;
  incrementSeconds: number;
}

const ONLINE_TIME_CONTROLS: TimeControlOption[] = [
  { id: '3+2', label: '3+2 Blitz', baseSeconds: 180, incrementSeconds: 2 },
  { id: '10+0', label: '10 min', baseSeconds: 600, incrementSeconds: 0 },
  { id: '15+10', label: '15+10', baseSeconds: 900, incrementSeconds: 10 },
  { id: '0+0', label: 'Unlimited', baseSeconds: 0, incrementSeconds: 0 },
];

function formatClockMs(ms: number): string {
  const totalSeconds = Math.max(0, Math.ceil(ms / 1000));
  const m = Math.floor(totalSeconds / 60);
  const s = totalSeconds % 60;
  return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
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
  const [timeControl, setTimeControl] = useState<TimeControlOption>(ONLINE_TIME_CONTROLS[1]);
  const [sidePref, setSidePref] = useState<'w' | 'b' | 'random'>('random');
  const [ratedToggle, setRatedToggle] = useState<boolean>(true);
  const [joinCodeInput, setJoinCodeInput] = useState<string>('');
  const [busy, setBusy] = useState<boolean>(false);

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

  const lastMovesLenRef = useRef<number>(0);
  const savedFinishedKeyRef = useRef<string>('');
  const clockAnchorRef = useRef<{
    whiteMs: number;
    blackMs: number;
    receivedAt: number;
    running: boolean;
    turn: PieceColor;
  }>({
    whiteMs: 600_000,
    blackMs: 600_000,
    receivedAt: 0,
    running: false,
    turn: 'w',
  });

  const ratedEnabled = Boolean(cloudUser) && ratedToggle;

  const disconnectRoom = useCallback(() => {
    clientRef.current?.disconnect();
    clientRef.current = null;
    setRoomEvent(null);
    setInviteUrl('');
    setConnStatus('idle');
    setViewPly(0);
    lastMovesLenRef.current = 0;
    savedFinishedKeyRef.current = '';
  }, []);

  useEffect(() => {
    return () => {
      clientRef.current?.disconnect();
    };
  }, []);

  const connectToRoom = useCallback(
    (code: string) => {
      const clean = code.trim().toUpperCase();
      if (!clean) return;

      disconnectRoom();
      const baseInvite = `${window.location.origin}/#/arena?room=${clean}`;
      setInviteUrl(baseInvite);

      const client = new OnlineMatchClient({
        onStatus: (status) => setConnStatus(status),
        onError: (msg) => pushToast(msg, 'error'),
        onState: (payload) => {
          setRoomEvent(payload);
          if (payload.yourRole === 'w' || payload.yourRole === 'b') {
            setOrientation(payload.yourRole);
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
            soundEngine.play('success');
          }
          lastMovesLenRef.current = nextCount;

          clockAnchorRef.current = {
            whiteMs: payload.room.whiteMs,
            blackMs: payload.room.blackMs,
            receivedAt: Date.now(),
            running: payload.room.clockRunning,
            turn: payload.room.turn,
          };
          setLiveWhiteMs(payload.room.whiteMs);
          setLiveBlackMs(payload.room.blackMs);

          // Archive completed game locally once and refresh verified PvP Elo if rated
          if (
            payload.room.status === 'finished' &&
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
                  ? 'Oponente Online'
                  : 'Online Opponent';

              const rec: GameRecord = {
                id: `on_${Date.now()}`,
                playedAt: Date.now(),
                mode: 'online',
                playerColor: myColor,
                opponentName: oppLabel,
                opponentElo: oppSeat?.pvpElo ?? 1000,
                timeControlLabel: payload.room.timeControlLabel,
                result: myResult,
                termination: payload.room.termination ?? 'finished',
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
      user.name,
    ],
  );

  // Auto-join room when opened via shared invite URL (`#/arena?room=XXXXXX`)
  const autoJoinedRef = useRef<string | null>(null);
  useEffect(() => {
    if (initialRoomCode && autoJoinedRef.current !== initialRoomCode) {
      autoJoinedRef.current = initialRoomCode;
      connectToRoom(initialRoomCode);
    }
  }, [connectToRoom, initialRoomCode]);

  // Smooth local clock ticking synced to server anchor
  useEffect(() => {
    const timer = setInterval(() => {
      const anchor = clockAnchorRef.current;
      if (!anchor.running) return;
      const elapsed = Date.now() - anchor.receivedAt;
      if (anchor.turn === 'w') {
        const nextW = Math.max(0, anchor.whiteMs - elapsed);
        setLiveWhiteMs(nextW);
        setLiveBlackMs(anchor.blackMs);
        if (nextW === 0) clientRef.current?.claimTimeout();
      } else {
        const nextB = Math.max(0, anchor.blackMs - elapsed);
        setLiveBlackMs(nextB);
        setLiveWhiteMs(anchor.whiteMs);
        if (nextB === 0) clientRef.current?.claimTimeout();
      }
    }, 250);
    return () => clearInterval(timer);
  }, []);

  const handleCreateRoom = async () => {
    setBusy(true);
    try {
      const created = await cloudService.createOnlineRoom({
        timeControlLabel: timeControl.label,
        baseSeconds: timeControl.baseSeconds,
        incrementSeconds: timeControl.incrementSeconds,
        hostColorPref: sidePref,
        rated: ratedEnabled,
        guestName: cloudUser?.displayName || user.name || 'Player',
      });
      if (!created) {
        pushToast(
          es
            ? 'Salas en línea no disponibles (despliega el Worker de Cloudflare o conéctate a internet).'
            : 'Online rooms unavailable (requires Cloudflare Worker backend & internet).',
          'error',
        );
        return;
      }
      connectToRoom(created.roomCode);
      setInviteUrl(created.inviteUrl);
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
    pushToast(es ? 'Enlace de invitación copiado' : 'Invite link copied', 'xp');
  };

  const handleShareInvite = async () => {
    if (!inviteUrl || !roomEvent) return;
    if (typeof navigator.share === 'function') {
      try {
        await navigator.share({
          title: 'ELOQUEST — Live Chess Match',
          text: es
            ? `¡Te reto a una partida de ajedrez en ELOQUEST! Sala: ${roomEvent.room.roomCode}`
            : `Join my live chess match on ELOQUEST! Room: ${roomEvent.room.roomCode}`,
          url: inviteUrl,
        });
        return;
      } catch {
        // Fallback to copy
      }
    }
    handleCopyInvite();
  };

  const room = roomEvent?.room ?? null;
  const yourRole = roomEvent?.yourRole ?? 'spectator';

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

  const displayedFen =
    !room || viewPly === 0
      ? STARTING_FEN
      : room.moves[viewPly - 1]?.fenAfter ?? room.fen;

  const displayedLastMove =
    room && viewPly > 0 && room.moves[viewPly - 1]
      ? {
          from: room.moves[viewPly - 1].uci.slice(0, 2),
          to: room.moves[viewPly - 1].uci.slice(2, 4),
        }
      : null;

  const material = useMemo(
    () => new ChessRules(displayedFen).getMaterialBalance(),
    [displayedFen],
  );

  const canPlayMove = Boolean(
    room &&
      room.status === 'active' &&
      (yourRole === 'w' || yourRole === 'b') &&
      room.turn === yourRole &&
      viewPly === room.moves.length,
  );

  const handleOnlineMove = (from: string, to: string, promo?: PromotionPiece) => {
    if (!room) return;
    if (viewPly !== room.moves.length) {
      setViewPly(room.moves.length);
      return;
    }
    if (!canPlayMove) return;
    clientRef.current?.sendMove(from, to, promo);
  };

  const renderSeatBar = (color: PieceColor, seat: OnlineSeat | null) => {
    const isTurn = room?.status === 'active' && room.turn === color;
    const ms = color === 'w' ? liveWhiteMs : liveBlackMs;
    const captured = color === 'w' ? material.whiteCaptured : material.blackCaptured;
    const adv = color === 'w' ? material.whiteAdvantage : -material.whiteAdvantage;

    return (
      <div
        className="eq-card eq-row-between"
        style={{
          padding: '10px 14px',
          borderColor: isTurn ? 'var(--eq-gold-500)' : 'var(--border-subtle)',
          flexWrap: 'wrap',
          gap: 10,
        }}
      >
        <div className="eq-row" style={{ gap: 10 }}>
          <span
            style={{
              width: 10,
              height: 10,
              borderRadius: '50%',
              background: seat?.connected ? 'var(--eq-best)' : 'var(--text-muted)',
              display: 'inline-block',
            }}
            title={seat?.connected ? 'Connected' : 'Waiting / Offline'}
          />
          <div>
            <div className="eq-row" style={{ gap: 6, flexWrap: 'wrap' }}>
              <strong style={{ fontSize: '0.9rem' }}>
                {seat
                  ? seat.displayName
                  : es
                    ? 'Esperando oponente…'
                    : 'Waiting for opponent…'}
              </strong>
              {seat?.tag ? (
                <span className="eq-badge eq-badge--forest eq-mono" style={{ fontSize: '0.68rem' }}>
                  #{seat.tag}
                </span>
              ) : seat ? (
                <span className="eq-badge" style={{ fontSize: '0.66rem', background: 'var(--bg-surface-subtle)', color: 'var(--text-muted)' }}>
                  {es ? 'Invitado' : 'Guest'}
                </span>
              ) : null}
              {seat?.authenticated && (
                <span className="eq-mono" style={{ fontSize: '0.74rem', color: 'var(--text-muted)' }}>
                  PvP {seat.pvpElo}
                </span>
              )}
            </div>
            <div style={{ fontSize: '0.76rem', color: 'var(--text-muted)', display: 'flex', alignItems: 'center', gap: 4 }}>
              <span>{color === 'w' ? t(user.locale, 'white') : t(user.locale, 'black')}</span>
              {captured.length > 0 && (
                <span>
                  ·{' '}
                  {captured
                    .slice(0, 8)
                    .map((p) => PIECE_UNICODE[`${color === 'w' ? 'b' : 'w'}${p.toUpperCase()}`])
                    .join('')}
                  {adv > 0 ? ` +${adv}` : ''}
                </span>
              )}
            </div>
          </div>
        </div>

        {room && room.baseSeconds > 0 && (
          <div
            className="eq-mono"
            style={{
              padding: '6px 12px',
              borderRadius: 12,
              fontWeight: 800,
              fontSize: '0.95rem',
              background: isTurn ? 'var(--eq-gold-500)' : 'var(--bg-surface-subtle)',
              color: isTurn ? '#1a2c24' : 'var(--text-primary)',
            }}
          >
            {formatClockMs(ms)}
          </div>
        )}
      </div>
    );
  };

  // ==================== VIEW 1: ONLINE LOBBY SETUP ====================
  if (!room) {
    const onlineAvailable = pwa.isOnline && cloudConfig?.multiplayerEnabled !== false;

    return (
      <div className="eq-grid-12">
        <div className="eq-col-7 eq-card eq-stack">
          <div className="eq-row-between" style={{ flexWrap: 'wrap', gap: 8 }}>
            <div className="eq-row" style={{ gap: 8 }}>
              <Globe size={20} color="var(--eq-forest-700)" />
              <h2 style={{ fontSize: '1.2rem' }}>
                {es ? 'Partida Online con Amigo' : 'Play Online with a Friend'}
              </h2>
            </div>
            <span className="eq-badge eq-badge--forest">
              <ShieldCheck size={13} />
              {es ? 'Cloudflare Durable Object' : 'Cloudflare Durable Object'}
            </span>
          </div>

          <p style={{ fontSize: '0.86rem', color: 'var(--text-secondary)' }}>
            {es
              ? 'Crea una sala instantánea y comparte el enlace con un amigo. Jugadas, relojes y privacidad de IP gestionados en tiempo real en el borde — funciona incluso en datos móviles.'
              : 'Create an instant match room and share the invite link with a friend. Authoritative moves, Fischer clocks, and full IP privacy over encrypted WebSockets — works reliably on mobile and school/office Wi-Fi.'}
          </p>

          {!onlineAvailable && (
            <div
              className="eq-card eq-card--subtle eq-row"
              style={{ padding: 12, gap: 10, border: '1px solid var(--eq-inaccuracy)' }}
            >
              <WifiOff size={18} color="var(--eq-inaccuracy)" />
              <span style={{ fontSize: '0.82rem', color: 'var(--text-secondary)' }}>
                {es
                  ? 'Modo sin conexión o despliegue estático detectado. Las partidas con Stockfish 19 y Amigo Local siguen 100% disponibles.'
                  : 'Offline mode or static-only host detected. Stockfish 19 AI and Local Pass & Play remain 100% available.'}
              </span>
            </div>
          )}

          <div>
            <div className="eq-display-kicker" style={{ marginBottom: 8 }}>
              {es ? 'Control de Tiempo' : 'Time Control'}
            </div>
            <div className="eq-wrap-pills">
              {ONLINE_TIME_CONTROLS.map((tc) => (
                <button
                  key={tc.id}
                  type="button"
                  className={`eq-pill ${timeControl.id === tc.id ? 'eq-pill--active' : ''}`}
                  onClick={() => {
                    setTimeControl(tc);
                    soundEngine.play('click');
                  }}
                >
                  <Clock size={14} />
                  {tc.id === '0+0' ? t(user.locale, 'unlimited') : tc.label}
                </button>
              ))}
            </div>
          </div>

          <div className="eq-row-between" style={{ flexWrap: 'wrap', gap: 12 }}>
            <div>
              <div className="eq-display-kicker" style={{ marginBottom: 8 }}>
                {es ? 'Tu Color' : 'Your Side'}
              </div>
              <div className="eq-row" style={{ gap: 8 }}>
                {(['w', 'b', 'random'] as const).map((side) => (
                  <button
                    key={side}
                    type="button"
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
              className="eq-row"
              style={{
                fontSize: '0.84rem',
                fontWeight: 600,
                cursor: cloudUser ? 'pointer' : 'not-allowed',
                opacity: cloudUser ? 1 : 0.65,
                paddingTop: 18,
              }}
            >
              <input
                type="checkbox"
                checked={ratedEnabled}
                disabled={!cloudUser}
                onChange={(e) => setRatedToggle(e.target.checked)}
              />
              {es ? 'Partida PvP Clasificatoria (ELO verificado)' : 'Rated PvP Match (Verified ELO)'}
            </label>
          </div>

          {!cloudUser && (
            <div
              className="eq-card eq-card--subtle eq-row-between"
              style={{ padding: '10px 14px', flexWrap: 'wrap', gap: 10 }}
            >
              <span style={{ fontSize: '0.8rem', color: 'var(--text-secondary)' }}>
                {es
                  ? 'Puedes jugar como invitado sin cuenta (partida amistosa). Inicia sesión opcionalmente con Google para activar ELO PvP verificado.'
                  : 'Play right away as a guest (casual unrated). Optionally sign in with Google to enable server-verified PvP ELO.'}
              </span>
              {cloudConfig?.googleAuthEnabled && (
                <button
                  type="button"
                  className="eq-btn eq-btn--outline eq-btn--sm"
                  onClick={() => startGoogleSignIn('arena')}
                >
                  {es ? 'Iniciar con Google' : 'Sign in with Google'}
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
            <Link2 size={18} />
            {busy
              ? es
                ? 'Creando sala…'
                : 'Creating room…'
              : es
                ? 'Crear Sala e Invitar Amigo'
                : 'Create Room & Get Invite Link'}
          </button>
        </div>

        {/* Right Card: Join Existing Room Code */}
        <div className="eq-col-5 eq-card eq-card--forest eq-stack" style={{ justifyContent: 'space-between' }}>
          <div className="eq-stack-sm">
            <div className="eq-display-kicker" style={{ color: 'var(--eq-gold-400)' }}>
              {es ? '¿Tienes un código?' : 'Have an invite code?'}
            </div>
            <h3 style={{ fontSize: '1.3rem' }}>
              {es ? 'Unirse a una Sala' : 'Join a Friend’s Room'}
            </h3>
            <p style={{ fontSize: '0.85rem', color: 'var(--text-on-hero-muted)' }}>
              {es
                ? 'Ingresa el código de 6 caracteres o abre directamente el enlace compartido.'
                : 'Enter the 6-character room code or open the invite link your friend sent you.'}
            </p>
          </div>

          <div className="eq-stack-sm">
            <input
              type="text"
              value={joinCodeInput}
              onChange={(e) => setJoinCodeInput(e.target.value.toUpperCase().slice(0, 10))}
              placeholder="K7M9Q2"
              className="eq-mono"
              style={{
                width: '100%',
                padding: '12px 16px',
                borderRadius: 14,
                border: '1.5px solid rgba(255,255,255,0.3)',
                background: 'rgba(255,255,255,0.1)',
                color: '#ffffff',
                fontSize: '1.15rem',
                fontWeight: 800,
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
              <span>{es ? 'Unirse a la partida' : 'Join Live Match'}</span>
              <Wifi size={18} />
            </button>
          </div>
        </div>
      </div>
    );
  }

  // ==================== VIEW 2: WAITING LOBBY OR LIVE ONLINE MATCH ====================
  const topColor: PieceColor = orientation === 'w' ? 'b' : 'w';
  const bottomColor: PieceColor = orientation;
  const topSeat = topColor === 'w' ? room.white : room.black;
  const bottomSeat = bottomColor === 'w' ? room.white : room.black;

  const incomingDrawOffer =
    room.status === 'active' &&
    room.drawOfferBy &&
    (yourRole === 'w' || yourRole === 'b') &&
    room.drawOfferBy !== yourRole;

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
                  {es ? 'Esperando a tu oponente…' : 'Waiting for opponent to join…'}
                </div>
                <div className="eq-row" style={{ gap: 10, marginTop: 4 }}>
                  <span className="eq-mono" style={{ fontSize: '1.5rem', fontWeight: 800, letterSpacing: '0.14em' }}>
                    {room.roomCode}
                  </span>
                  <span className="eq-badge eq-badge--gold">{room.timeControlLabel}</span>
                  {room.ratedRequested && (
                    <span className="eq-badge" style={{ background: 'rgba(255,255,255,0.16)', color: '#fff' }}>
                      {es ? 'PvP Clasificatoria' : 'Rated PvP'}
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
                  {copiedLink ? <Check size={14} /> : <Copy size={14} />}
                  {copiedLink
                    ? es
                      ? 'Copiado'
                      : 'Copied'
                    : es
                      ? 'Copiar Enlace'
                      : 'Copy Invite Link'}
                </button>
                <button
                  type="button"
                  className="eq-btn eq-btn--sm"
                  style={{ background: 'rgba(255,255,255,0.14)', color: '#fff' }}
                  onClick={() => void handleShareInvite()}
                >
                  <Share2 size={14} />
                  {es ? 'Compartir' : 'Share'}
                </button>
              </div>
            </div>
          </div>
        )}

        {/* Incoming Draw Offer */}
        {incomingDrawOffer && (
          <div
            className="eq-card eq-row-between"
            style={{
              padding: '12px 16px',
              borderColor: 'var(--eq-gold-500)',
              background: 'var(--eq-gold-100)',
              flexWrap: 'wrap',
              gap: 10,
            }}
          >
            <strong style={{ fontSize: '0.88rem', color: '#1a2c24' }}>
              {es ? 'Tu oponente ofrece tablas.' : 'Your opponent offered a draw.'}
            </strong>
            <div className="eq-row" style={{ gap: 8 }}>
              <button
                type="button"
                className="eq-btn eq-btn--primary eq-btn--sm"
                onClick={() => clientRef.current?.acceptDraw()}
              >
                {es ? 'Aceptar Tablas' : 'Accept Draw'}
              </button>
              <button
                type="button"
                className="eq-btn eq-btn--outline eq-btn--sm"
                onClick={() => clientRef.current?.declineDraw()}
              >
                {es ? 'Rechazar' : 'Decline'}
              </button>
            </div>
          </div>
        )}

        {renderSeatBar(topColor, topSeat)}

        <ChessBoard
          fen={displayedFen}
          orientation={orientation}
          boardTheme={user.boardTheme}
          showCoordinates={user.showCoordinates}
          interactive={canPlayMove}
          allowedColor={yourRole === 'w' || yourRole === 'b' ? yourRole : 'both'}
          lastMove={displayedLastMove}
          onMove={handleOnlineMove}
        />

        {renderSeatBar(bottomColor, bottomSeat)}
      </div>

      {/* Right: Match Status, Controls & Move History */}
      <div className="eq-col-4 eq-stack-sm">
        <div className="eq-card eq-stack-sm">
          <div className="eq-row-between" style={{ gap: 8 }}>
            <div className="eq-row" style={{ gap: 6 }}>
              <Wifi
                size={15}
                color={connStatus === 'connected' ? 'var(--eq-best)' : 'var(--eq-inaccuracy)'}
              />
              <span className="eq-mono" style={{ fontSize: '0.8rem', fontWeight: 700 }}>
                {room.roomCode}
              </span>
            </div>
            <span className="eq-badge eq-badge--forest">
              {room.ratedActive
                ? es
                  ? 'PvP Verificado'
                  : 'Verified PvP'
                : es
                  ? 'Amistosa'
                  : 'Casual'}
            </span>
          </div>

          <div style={{ fontSize: '0.8rem', color: 'var(--text-secondary)' }}>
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
                    ? 'Turno del oponente…'
                    : 'Opponent is thinking…'
                : es
                  ? `Partida terminada (${room.termination ?? 'fin'}).`
                  : `Match finished (${room.termination ?? 'over'}).`}
          </div>

          {/* Game Over Summary & Rematch */}
          {room.status === 'finished' && (
            <div className="eq-card eq-card--subtle eq-stack-sm" style={{ padding: 14 }}>
              <div style={{ fontWeight: 800, fontSize: '1rem' }}>
                {room.result === 'draw'
                  ? es
                    ? 'Tablas'
                    : 'Draw'
                  : room.result === 'white'
                    ? es
                      ? 'Ganan las Blancas'
                      : 'White Wins'
                    : es
                      ? 'Ganan las Negras'
                      : 'Black Wins'}
              </div>
              <div style={{ fontSize: '0.78rem', color: 'var(--text-secondary)' }}>
                {room.termination}
              </div>

              {room.ratingUpdate && (yourRole === 'w' || yourRole === 'b') && (
                <div className="eq-badge eq-badge--gold eq-mono">
                  PvP ELO:{' '}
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
                    <RefreshCw size={14} />
                    {room.rematchVotes.includes(yourRole)
                      ? es
                        ? 'Esperando revancha…'
                        : 'Rematch Requested…'
                      : es
                        ? 'Revancha'
                        : 'Rematch'}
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
                    <Microscope size={14} />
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
              <RotateCcw size={14} /> {t(user.locale, 'flipBoard')}
            </button>

            {room.status === 'active' && (yourRole === 'w' || yourRole === 'b') && (
              <>
                <button
                  type="button"
                  className="eq-btn eq-btn--outline eq-btn--sm"
                  disabled={room.drawOfferBy === yourRole}
                  onClick={() => clientRef.current?.offerDraw()}
                >
                  <Handshake size={14} />
                  {room.drawOfferBy === yourRole
                    ? es
                      ? 'Tablas ofrecidas'
                      : 'Draw Offered'
                    : es
                      ? 'Tablas'
                      : 'Offer Draw'}
                </button>
                <button
                  type="button"
                  className="eq-btn eq-btn--danger eq-btn--sm"
                  onClick={() => clientRef.current?.resign()}
                >
                  <Flag size={14} /> {t(user.locale, 'resign')}
                </button>
              </>
            )}

            <button
              type="button"
              className="eq-btn eq-btn--ghost eq-btn--sm"
              onClick={disconnectRoom}
            >
              {es ? 'Salir de sala' : 'Leave Room'}
            </button>
          </div>
        </div>

        <MoveHistoryPanel
          moves={moveRecords}
          activePly={viewPly}
          locale={user.locale}
          onSelectPly={(ply) => setViewPly(ply)}
        />
      </div>
    </div>
  );
};
