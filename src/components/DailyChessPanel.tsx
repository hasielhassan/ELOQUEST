import React, { useCallback, useEffect, useId, useMemo, useState } from 'react';
import {
  ArrowLeft,
  CalendarClock,
  Check,
  Copy,
  Flag,
  GitBranch,
  Plus,
  RefreshCw,
  ShieldCheck,
  Shuffle,
  Trash2,
  UserPlus,
  WifiOff,
} from 'lucide-react';
import { ChessBoard } from './ChessBoard';
import { MoveHistoryPanel } from './MoveHistoryPanel';
import { PlayerStrip } from './PlayerStrip';
import { soundEngine } from '../core/audio/SoundEngine';
import { generateChess960Position } from '../core/chess/Chess960';
import { ChessRules } from '../core/chess/ChessRules';
import {
  createDailyGame,
  getDailyGame,
  joinDailyGame,
  listDailyGames,
  playDailyMove,
  resignDailyGame,
  saveDailyConditionals,
  type DailyConditionalInput,
  type DailyDaysPerMove,
  type DailyGameDetailResponse,
  type DailyGameDto,
  type DailyGameListResponse,
  type DailyVariant,
} from '../core/cloud/DailyChessClient';
import { t, tf } from '../core/i18n/translations';
import type { AnalyzedMoveRecord, PieceColor, PromotionPiece } from '../core/storage/types';
import { Modal } from '../design-system/components/Modal';
import { useApp } from '../state/AppContext';

export interface DailyChessPanelProps {
  onTurnCountChange?: (count: number) => void;
}

const UCI_RE = /^[a-h][1-8][a-h][1-8][qrbn]?$/;
const MAX_CONDITIONALS = 20;

function normalizeFenKey(fen: string): string {
  const parts = fen.trim().split(/\s+/);
  if (parts.length < 4) return fen.trim();
  return `${parts[0]} ${parts[1]} ${parts[2]} ${parts[3]}`;
}

function formatDeadline(deadlineAt: number | null): string {
  if (!deadlineAt) return '';
  const diffMs = deadlineAt - Date.now();
  if (diffMs <= 0) return '0h';
  const totalHours = Math.ceil(diffMs / (60 * 60 * 1000));
  if (totalHours >= 24) {
    const days = Math.floor(totalHours / 24);
    const hours = totalHours % 24;
    return hours > 0 ? `${days}d ${hours}h` : `${days}d`;
  }
  return `${totalHours}h`;
}

export const DailyChessPanel: React.FC<DailyChessPanelProps> = ({
  onTurnCountChange,
}) => {
  const { user, pwa, cloudConfig, cloudUser, startGoogleSignIn, pushToast } = useApp();
  const locale = user.locale;
  const joinIdInputId = useId();
  const candidateInputId = useId();
  const replyInputId = useId();

  const [listData, setListData] = useState<DailyGameListResponse | null>(null);
  const [loadingList, setLoadingList] = useState<boolean>(false);
  const [creating, setCreating] = useState<boolean>(false);
  const [joiningId, setJoiningId] = useState<string>('');
  const [joinIdInput, setJoinIdInput] = useState<string>('');

  // New Daily Game form state
  const [daysPerMove, setDaysPerMove] = useState<DailyDaysPerMove>(3);
  const [variant, setVariant] = useState<DailyVariant>('standard');
  const [preferredColor, setPreferredColor] = useState<'w' | 'b' | 'random'>('random');

  // Active game view state
  const [activeDetail, setActiveDetail] = useState<DailyGameDetailResponse | null>(null);
  const [loadingDetail, setLoadingDetail] = useState<boolean>(false);
  const [submittingMove, setSubmittingMove] = useState<boolean>(false);
  const [viewPly, setViewPly] = useState<number>(0);
  const [copiedId, setCopiedId] = useState<boolean>(false);
  const [confirmResignOpen, setConfirmResignOpen] = useState<boolean>(false);

  // Conditional move tree state
  const [draftConditionals, setDraftConditionals] = useState<DailyConditionalInput[]>([]);
  const [candidateOppUci, setCandidateOppUci] = useState<string>('');
  const [replyUciInput, setReplyUciInput] = useState<string>('');
  const [conditionalError, setConditionalError] = useState<string | null>(null);
  const [savingConditionals, setSavingConditionals] = useState<boolean>(false);

  const loadGames = useCallback(async () => {
    if (!cloudUser || !pwa.isOnline) return;
    setLoadingList(true);
    try {
      const res = await listDailyGames();
      if (res) {
        setListData(res);
        onTurnCountChange?.(res.myTurnCount);
      }
    } finally {
      setLoadingList(false);
    }
  }, [cloudUser, pwa.isOnline, onTurnCountChange]);

  const openGame = useCallback(async (gameId: string) => {
    setLoadingDetail(true);
    try {
      const detail = await getDailyGame(gameId);
      if (detail) {
        setActiveDetail(detail);
        setViewPly(detail.moves.length);
        setDraftConditionals(
          detail.conditionals.map((c) => ({ fenKey: c.fenKey, replyUci: c.replyUci })),
        );
        setConditionalError(null);
      }
    } finally {
      setLoadingDetail(false);
    }
  }, []);

  useEffect(() => {
    if (!cloudUser || !pwa.isOnline) {
      onTurnCountChange?.(0);
      return;
    }
    let active = true;
    void listDailyGames().then((res) => {
      if (active && res) {
        setListData(res);
        onTurnCountChange?.(res.myTurnCount);
      }
    });
    return () => {
      active = false;
    };
  }, [cloudUser, pwa.isOnline, onTurnCountChange]);

  const handleCreateGame = async () => {
    setCreating(true);
    try {
      const initialFen =
        variant === 'chess960' ? generateChess960Position().fen : undefined;
      const res = await createDailyGame({
        daysPerMove,
        variant,
        preferredColor,
        initialFen,
      });
      if (!res.ok || !res.game) {
        pushToast(res.error ?? t(locale, 'dailyOfflineNotice'), 'error');
        return;
      }
      soundEngine.play('success');
      await loadGames();
      await openGame(res.game.id);
    } finally {
      setCreating(false);
    }
  };

  const handleJoinGame = async (gameId: string) => {
    const clean = gameId.trim();
    if (!clean) return;
    setJoiningId(clean);
    try {
      const res = await joinDailyGame(clean);
      if (!res.ok || !res.game) {
        pushToast(res.error ?? t(locale, 'dailyOfflineNotice'), 'error');
        return;
      }
      soundEngine.play('success');
      setJoinIdInput('');
      await loadGames();
      await openGame(res.game.id);
    } finally {
      setJoiningId('');
    }
  };

  const activeGame = activeDetail?.game ?? null;
  const activeMoves = useMemo(() => activeDetail?.moves ?? [], [activeDetail]);

  const moveRecords: AnalyzedMoveRecord[] = useMemo(
    () =>
      activeMoves.map((m) => ({
        ply: m.ply,
        san: m.san,
        uci: m.uci,
        fenAfter: m.fenAfter,
        evalWhiteCp: 0,
        scoreDisplay: '',
      })),
    [activeMoves],
  );

  const displayedFen = !activeGame
    ? ''
    : viewPly === 0
      ? activeGame.initialFen
      : activeMoves[viewPly - 1]?.fenAfter ?? activeGame.fen;

  const displayedLastMove =
    activeGame && viewPly > 0 && activeMoves[viewPly - 1]
      ? {
          from: activeMoves[viewPly - 1].uci.slice(0, 2),
          to: activeMoves[viewPly - 1].uci.slice(2, 4),
        }
      : null;

  const material = useMemo(() => {
    if (!displayedFen) {
      return { whiteCaptured: [], blackCaptured: [], whiteAdvantage: 0 };
    }
    return new ChessRules(displayedFen).getMaterialBalance();
  }, [displayedFen]);

  // ==================== SIGN-IN PROMPT (GUESTS) ====================
  if (!cloudUser) {
    return (
      <div className="eq-card eq-daily-panel eq-stack" style={{ gap: 14 }}>
        <div className="eq-row-between" style={{ gap: 8, flexWrap: 'wrap' }}>
          <div className="eq-row" style={{ gap: 8 }}>
            <CalendarClock size={20} color="var(--text-accent)" aria-hidden="true" />
            <h2 style={{ fontSize: '1.2rem', margin: 0 }}>
              {t(locale, 'dailySignInTitle')}
            </h2>
          </div>
          <span className="eq-badge eq-badge--forest">
            <ShieldCheck size={13} aria-hidden="true" />
            {t(locale, 'dailyZeroEmailBadge')}
          </span>
        </div>

        <p style={{ margin: 0, fontSize: '0.88rem', color: 'var(--text-secondary)', lineHeight: 1.5 }}>
          {t(locale, 'dailySignInDesc')}
        </p>

        {cloudConfig?.googleAuthEnabled && (
          <div>
            <button
              type="button"
              className="eq-btn eq-btn--coral"
              onClick={() => startGoogleSignIn()}
            >
              {t(locale, 'profileCloudSignIn')}
            </button>
          </div>
        )}
      </div>
    );
  }

  // ==================== ACTIVE DAILY GAME VIEW ====================
  if (activeGame && activeDetail) {
    const orientation: PieceColor = activeGame.yourColor ?? 'w';
    const topColor: PieceColor = orientation === 'w' ? 'b' : 'w';
    const bottomColor: PieceColor = orientation;
    const canPlayMove = Boolean(
      activeGame.status === 'active' &&
        activeGame.isYourTurn &&
        !submittingMove &&
        viewPly === activeMoves.length,
    );

    const handleMove = async (from: string, to: string, promotion?: PromotionPiece) => {
      if (!canPlayMove) return;
      setSubmittingMove(true);
      try {
        const res = await playDailyMove(activeGame.id, { from, to, promotion });
        if (!res.ok) {
          pushToast(res.error ?? t(locale, 'dailyOfflineNotice'), 'error');
          return;
        }
        soundEngine.play('move');
        const condCount = res.conditionalReplies?.length ?? 0;
        if (condCount > 0) {
          pushToast(
            tf(locale, 'dailyConditionalTriggeredToast', { count: condCount }),
            'xp',
          );
        } else {
          pushToast(t(locale, 'dailyMoveSubmittedToast'), 'xp');
        }
        await openGame(activeGame.id);
        await loadGames();
      } finally {
        setSubmittingMove(false);
      }
    };

    const handleAddConditional = () => {
      setConditionalError(null);
      const cleanReply = replyUciInput.trim().toLowerCase();
      if (!UCI_RE.test(cleanReply)) {
        setConditionalError(t(locale, 'dailyConditionalsInvalidUci'));
        return;
      }

      const sim = new ChessRules(activeGame.fen);
      const cleanCandidate = candidateOppUci.trim().toLowerCase();
      if (cleanCandidate) {
        if (!UCI_RE.test(cleanCandidate) || !sim.makeUciMove(cleanCandidate)) {
          setConditionalError(t(locale, 'dailyConditionalsInvalidUci'));
          return;
        }
      }

      const targetFenKey = normalizeFenKey(sim.fen());
      if (!sim.makeUciMove(cleanReply)) {
        setConditionalError(t(locale, 'dailyConditionalsInvalidUci'));
        return;
      }

      setDraftConditionals((prev) => {
        const filtered = prev.filter((item) => item.fenKey !== targetFenKey);
        return [...filtered, { fenKey: targetFenKey, replyUci: cleanReply }].slice(
          0,
          MAX_CONDITIONALS,
        );
      });
      setCandidateOppUci('');
      setReplyUciInput('');
      soundEngine.play('click');
    };

    const handleSaveConditionals = async () => {
      setSavingConditionals(true);
      try {
        const res = await saveDailyConditionals(activeGame.id, draftConditionals);
        if (!res.ok) {
          pushToast(res.error ?? t(locale, 'dailyOfflineNotice'), 'error');
          return;
        }
        soundEngine.play('success');
        pushToast(
          tf(locale, 'dailyConditionalsSavedToast', {
            count: res.count ?? draftConditionals.length,
          }),
          'xp',
        );
        await openGame(activeGame.id);
      } finally {
        setSavingConditionals(false);
      }
    };

    const handleConfirmResign = async () => {
      setConfirmResignOpen(false);
      const res = await resignDailyGame(activeGame.id);
      if (!res.ok) {
        pushToast(res.error ?? t(locale, 'dailyOfflineNotice'), 'error');
        return;
      }
      await openGame(activeGame.id);
      await loadGames();
    };

    const handleCopyGameId = () => {
      void navigator.clipboard?.writeText(activeGame.id);
      setCopiedId(true);
      setTimeout(() => setCopiedId(false), 1800);
      pushToast(t(locale, 'dailyCopiedIdToast'), 'xp');
    };

    const renderDailySeat = (color: PieceColor) => {
      const name = color === 'w' ? activeGame.whiteName : activeGame.blackName;
      const isTurn = activeGame.status === 'active' && activeGame.turn === color;
      const captured = color === 'w' ? material.whiteCaptured : material.blackCaptured;
      const adv = color === 'w' ? material.whiteAdvantage : -material.whiteAdvantage;
      return (
        <PlayerStrip
          name={name || t(locale, 'dailyWaitingForOpponent')}
          subtitle={color === 'w' ? t(locale, 'white') : t(locale, 'black')}
          avatarColor={color}
          captured={captured}
          advantage={adv}
          isTurn={isTurn}
        />
      );
    };

    return (
      <div className="eq-stack eq-daily-panel">
        <div className="eq-row-between" style={{ gap: 8, flexWrap: 'wrap' }}>
          <button
            type="button"
            className="eq-btn eq-btn--ghost eq-btn--sm"
            onClick={() => {
              setActiveDetail(null);
              void loadGames();
            }}
          >
            <ArrowLeft size={16} aria-hidden="true" />
            {t(locale, 'dailyBackToGames')}
          </button>

          <div className="eq-row" style={{ gap: 8, flexWrap: 'wrap' }}>
            <span className="eq-badge eq-badge--forest">
              <ShieldCheck size={12} aria-hidden="true" />
              {t(locale, 'dailyZeroEmailBadge')}
            </span>
            <button
              type="button"
              className="eq-btn eq-btn--outline eq-btn--sm"
              onClick={handleCopyGameId}
            >
              {copiedId ? (
                <Check size={14} aria-hidden="true" />
              ) : (
                <Copy size={14} aria-hidden="true" />
              )}
              {t(locale, 'dailyCopyIdBtn')}
            </button>
            <button
              type="button"
              className="eq-btn eq-btn--outline eq-btn--sm"
              disabled={loadingDetail}
              onClick={() => void openGame(activeGame.id)}
            >
              <RefreshCw size={14} aria-hidden="true" />
              {t(locale, 'dailyRefreshBtn')}
            </button>
          </div>
        </div>

        <div className="eq-grid-12">
          <div className="eq-col-7 eq-stack-sm">
            {renderDailySeat(topColor)}

            <div className="eq-board-stage">
              <div style={{ flex: 1 }}>
                <ChessBoard
                  fen={displayedFen}
                  orientation={orientation}
                  boardTheme={user.boardTheme}
                  showCoordinates={user.showCoordinates}
                  interactive={canPlayMove}
                  allowedColor={activeGame.yourColor ?? 'w'}
                  lastMove={displayedLastMove}
                  locale={locale}
                  onMove={(from, to, promo) => void handleMove(from, to, promo)}
                />
              </div>
            </div>

            {renderDailySeat(bottomColor)}
          </div>

          <div className="eq-col-5 eq-stack">
            {/* Game Status & Actions */}
            <div className="eq-card eq-stack-sm" style={{ gap: 10 }}>
              <div className="eq-row-between" style={{ gap: 8, flexWrap: 'wrap' }}>
                <span
                  className={`eq-badge ${
                    activeGame.status === 'active' && activeGame.isYourTurn
                      ? 'eq-badge--coral'
                      : 'eq-badge--forest'
                  }`}
                >
                  {activeGame.status === 'waiting'
                    ? t(locale, 'dailyWaitingForOpponent')
                    : activeGame.status === 'finished'
                      ? t(locale, 'dailyStatusFinished')
                      : activeGame.isYourTurn
                        ? t(locale, 'dailyTurnYours')
                        : t(locale, 'dailyTurnOpponent')}
                </span>
                <span className="eq-badge eq-badge--gold eq-mono">
                  {activeGame.daysPerMove === 1
                    ? t(locale, 'daily1Day')
                    : activeGame.daysPerMove === 7
                      ? t(locale, 'daily7Days')
                      : t(locale, 'daily3Days')}
                </span>
              </div>

              {activeGame.status === 'active' && activeGame.deadlineAt && (
                <div style={{ fontSize: '0.82rem', color: 'var(--text-secondary)' }}>
                  {tf(locale, 'dailyDeadlineLabel', {
                    time: formatDeadline(activeGame.deadlineAt),
                  })}
                </div>
              )}

              {activeGame.status === 'waiting' && !activeGame.yourColor && (
                <button
                  type="button"
                  className="eq-btn eq-btn--coral eq-btn--sm"
                  disabled={joiningId === activeGame.id}
                  onClick={() => void handleJoinGame(activeGame.id)}
                >
                  <UserPlus size={15} aria-hidden="true" />
                  {t(locale, 'dailyJoinBtn')}
                </button>
              )}

              {activeGame.status === 'active' && activeGame.yourColor && (
                <button
                  type="button"
                  className="eq-btn eq-btn--danger eq-btn--sm"
                  onClick={() => setConfirmResignOpen(true)}
                >
                  <Flag size={14} aria-hidden="true" />
                  {t(locale, 'dailyResignBtn')}
                </button>
              )}
            </div>

            {/* Move History */}
            <MoveHistoryPanel
              moves={moveRecords}
              activePly={viewPly}
              locale={locale}
              onSelectPly={setViewPly}
            />

            {/* Conditional Move Tree Manager */}
            {activeGame.status === 'active' && activeGame.yourColor && (
              <div className="eq-card eq-stack-sm" style={{ gap: 10 }}>
                <div className="eq-row-between" style={{ gap: 8, flexWrap: 'wrap' }}>
                  <div className="eq-row" style={{ gap: 6 }}>
                    <GitBranch size={15} color="var(--text-accent)" aria-hidden="true" />
                    <div className="eq-display-kicker">
                      {t(locale, 'dailyConditionalsTitle')}
                    </div>
                  </div>
                  <span className="eq-badge eq-badge--forest eq-mono">
                    {tf(locale, 'dailyConditionalsLimitHint', {
                      count: draftConditionals.length,
                    })}
                  </span>
                </div>

                <p style={{ margin: 0, fontSize: '0.78rem', color: 'var(--text-secondary)' }}>
                  {t(locale, 'dailyConditionalsDesc')}
                </p>

                <div className="eq-stack-sm" style={{ gap: 6 }}>
                  <label
                    htmlFor={candidateInputId}
                    style={{ fontSize: '0.78rem', fontWeight: 600 }}
                  >
                    {t(locale, 'dailyConditionalsCandidateLabel')}
                  </label>
                  <input
                    id={candidateInputId}
                    type="text"
                    className="eq-input eq-mono eq-daily-input"
                    value={candidateOppUci}
                    onChange={(e) => setCandidateOppUci(e.target.value)}
                    placeholder={t(locale, 'dailyConditionalsCandidatePlaceholder')}
                  />
                </div>

                <div className="eq-stack-sm" style={{ gap: 6 }}>
                  <label
                    htmlFor={replyInputId}
                    style={{ fontSize: '0.78rem', fontWeight: 600 }}
                  >
                    {t(locale, 'dailyConditionalsReplyLabel')}
                  </label>
                  <input
                    id={replyInputId}
                    type="text"
                    className="eq-input eq-mono eq-daily-input"
                    value={replyUciInput}
                    onChange={(e) => setReplyUciInput(e.target.value)}
                    placeholder={t(locale, 'dailyConditionalsReplyPlaceholder')}
                  />
                </div>

                {conditionalError && (
                  <div
                    role="alert"
                    style={{ fontSize: '0.78rem', color: 'var(--text-danger)' }}
                  >
                    {conditionalError}
                  </div>
                )}

                <div className="eq-row" style={{ gap: 8, flexWrap: 'wrap' }}>
                  <button
                    type="button"
                    className="eq-btn eq-btn--outline eq-btn--sm"
                    disabled={draftConditionals.length >= MAX_CONDITIONALS}
                    onClick={handleAddConditional}
                  >
                    <Plus size={14} aria-hidden="true" />
                    {t(locale, 'dailyConditionalsAddBtn')}
                  </button>
                  <button
                    type="button"
                    className="eq-btn eq-btn--primary eq-btn--sm"
                    disabled={savingConditionals}
                    onClick={() => void handleSaveConditionals()}
                  >
                    {savingConditionals
                      ? t(locale, 'dailyConditionalsSaving')
                      : t(locale, 'dailyConditionalsSaveBtn')}
                  </button>
                </div>

                {draftConditionals.length === 0 ? (
                  <p style={{ margin: 0, fontSize: '0.78rem', color: 'var(--text-muted)' }}>
                    {t(locale, 'dailyConditionalsEmpty')}
                  </p>
                ) : (
                  <div className="eq-conditionals-list">
                    {draftConditionals.map((cond) => (
                      <div key={cond.fenKey} className="eq-conditional-row">
                        <div style={{ minWidth: 0, flex: 1 }}>
                          <span
                            className="eq-mono"
                            style={{
                              fontSize: '0.84rem',
                              fontWeight: 700,
                              color: 'var(--text-accent)',
                            }}
                          >
                            {cond.replyUci}
                          </span>
                          <div
                            className="eq-mono"
                            style={{
                              fontSize: '0.68rem',
                              color: 'var(--text-muted)',
                              overflow: 'hidden',
                              textOverflow: 'ellipsis',
                              whiteSpace: 'nowrap',
                            }}
                            title={cond.fenKey}
                          >
                            {cond.fenKey}
                          </div>
                        </div>
                        <button
                          type="button"
                          className="eq-btn eq-btn--ghost eq-btn--sm"
                          aria-label={tf(locale, 'dailyConditionalsRemoveAria', {
                            uci: cond.replyUci,
                          })}
                          onClick={() =>
                            setDraftConditionals((prev) =>
                              prev.filter((item) => item.fenKey !== cond.fenKey),
                            )
                          }
                        >
                          <Trash2 size={14} aria-hidden="true" />
                        </button>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            )}
          </div>
        </div>

        {/* Destructive Confirm Resign Modal: Cancel left, red specific verb right */}
        <Modal
          open={confirmResignOpen}
          onClose={() => setConfirmResignOpen(false)}
          title={t(locale, 'dailyConfirmResignTitle')}
          closeLabel={t(locale, 'modalClose')}
        >
          <div className="eq-stack">
            <p style={{ margin: 0, fontSize: '0.88rem', color: 'var(--text-secondary)' }}>
              {t(locale, 'dailyConfirmResignBody')}
            </p>
            <div className="eq-row" style={{ gap: 10 }}>
              <button
                type="button"
                className="eq-btn eq-btn--outline"
                style={{ flex: 1 }}
                onClick={() => setConfirmResignOpen(false)}
              >
                {t(locale, 'cancel')}
              </button>
              <button
                type="button"
                className="eq-btn eq-btn--danger"
                style={{ flex: 1 }}
                onClick={() => void handleConfirmResign()}
              >
                {t(locale, 'dailyResignConfirmBtn')}
              </button>
            </div>
          </div>
        </Modal>
      </div>
    );
  }

  // ==================== DAILY LOBBY & GAMES LIST ====================
  const myTurnCount = listData?.myTurnCount ?? 0;
  const activeGames = listData?.activeGames ?? [];
  const waitingGames = listData?.waitingGames ?? [];
  const finishedGames = listData?.finishedGames ?? [];
  const hasAnyGames =
    activeGames.length > 0 || waitingGames.length > 0 || finishedGames.length > 0;

  const renderGameRow = (game: DailyGameDto) => {
    const canJoin = game.status === 'waiting' && !game.yourColor;
    const daysLabel =
      game.daysPerMove === 1
        ? t(locale, 'daily1Day')
        : game.daysPerMove === 7
          ? t(locale, 'daily7Days')
          : t(locale, 'daily3Days');

    return (
      <div key={game.id} className="eq-daily-game-row">
        <div className="eq-stack-sm" style={{ gap: 4, minWidth: 0, flex: 1 }}>
          <div className="eq-row" style={{ gap: 8, flexWrap: 'wrap' }}>
            <strong style={{ fontSize: '0.9rem', color: 'var(--text-primary)' }}>
              {game.whiteName} vs {game.blackName}
            </strong>
            <span className="eq-badge eq-badge--gold eq-mono">{daysLabel}</span>
            {game.variant === 'chess960' && (
              <span className="eq-badge eq-badge--forest">
                <Shuffle size={11} aria-hidden="true" />
                {t(locale, 'chess960Label')}
              </span>
            )}
            {game.status === 'active' && game.isYourTurn && (
              <span className="eq-badge eq-badge--coral">
                {t(locale, 'dailyTurnYours')}
              </span>
            )}
          </div>
          <div style={{ fontSize: '0.76rem', color: 'var(--text-muted)' }}>
            {game.status === 'active' && game.deadlineAt
              ? tf(locale, 'dailyDeadlineLabel', {
                  time: formatDeadline(game.deadlineAt),
                })
              : game.status === 'waiting'
                ? t(locale, 'dailyWaitingForOpponent')
                : game.result ?? t(locale, 'dailyStatusFinished')}
          </div>
        </div>

        <div className="eq-row" style={{ gap: 8 }}>
          {canJoin ? (
            <button
              type="button"
              className="eq-btn eq-btn--coral eq-btn--sm"
              disabled={joiningId === game.id}
              onClick={() => void handleJoinGame(game.id)}
            >
              <UserPlus size={14} aria-hidden="true" />
              {t(locale, 'dailyJoinBtn')}
            </button>
          ) : (
            <button
              type="button"
              className="eq-btn eq-btn--outline eq-btn--sm"
              onClick={() => void openGame(game.id)}
            >
              {t(locale, 'dailyOpenGameBtn')}
            </button>
          )}
        </div>
      </div>
    );
  };

  return (
    <div className="eq-stack eq-daily-panel">
      {!pwa.isOnline && (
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
            {t(locale, 'dailyOfflineNotice')}
          </span>
        </div>
      )}

      <div className="eq-grid-12">
        {/* New Daily Game Form */}
        <div className="eq-col-6 eq-card eq-stack" style={{ gap: 12 }}>
          <div className="eq-row-between" style={{ gap: 8, flexWrap: 'wrap' }}>
            <div className="eq-row" style={{ gap: 8 }}>
              <CalendarClock size={19} color="var(--text-accent)" aria-hidden="true" />
              <h2 style={{ fontSize: '1.15rem', margin: 0 }}>
                {t(locale, 'dailyNewGameTitle')}
              </h2>
            </div>
            <span className="eq-badge eq-badge--forest">
              <ShieldCheck size={12} aria-hidden="true" />
              {t(locale, 'dailyZeroEmailBadge')}
            </span>
          </div>

          <div>
            <div className="eq-display-kicker" style={{ marginBottom: 6 }}>
              {t(locale, 'dailyDaysPerMoveLabel')}
            </div>
            <div className="eq-row" style={{ gap: 8, flexWrap: 'wrap' }}>
              {([1, 3, 7] as const).map((days) => (
                <button
                  key={days}
                  type="button"
                  aria-pressed={daysPerMove === days}
                  className={`eq-pill ${daysPerMove === days ? 'eq-pill--active' : ''}`}
                  onClick={() => setDaysPerMove(days)}
                >
                  {days === 1
                    ? t(locale, 'daily1Day')
                    : days === 7
                      ? t(locale, 'daily7Days')
                      : t(locale, 'daily3Days')}
                </button>
              ))}
            </div>
          </div>

          <div>
            <div className="eq-display-kicker" style={{ marginBottom: 6 }}>
              {t(locale, 'mmVariantLabel')}
            </div>
            <div className="eq-row" style={{ gap: 8, flexWrap: 'wrap' }}>
              {(['standard', 'chess960'] as const).map((v) => (
                <button
                  key={v}
                  type="button"
                  aria-pressed={variant === v}
                  className={`eq-pill ${variant === v ? 'eq-pill--active' : ''}`}
                  onClick={() => setVariant(v)}
                >
                  {v === 'chess960' && <Shuffle size={13} aria-hidden="true" />}
                  {v === 'chess960'
                    ? t(locale, 'mmVariantChess960')
                    : t(locale, 'mmVariantStandard')}
                </button>
              ))}
            </div>
          </div>

          <div>
            <div className="eq-display-kicker" style={{ marginBottom: 6 }}>
              {t(locale, 'arenaColorLabel')}
            </div>
            <div className="eq-row" style={{ gap: 8, flexWrap: 'wrap' }}>
              {(['w', 'b', 'random'] as const).map((c) => (
                <button
                  key={c}
                  type="button"
                  aria-pressed={preferredColor === c}
                  className={`eq-pill ${preferredColor === c ? 'eq-pill--active' : ''}`}
                  onClick={() => setPreferredColor(c)}
                >
                  {c === 'w'
                    ? t(locale, 'white')
                    : c === 'b'
                      ? t(locale, 'black')
                      : t(locale, 'random')}
                </button>
              ))}
            </div>
          </div>

          <button
            type="button"
            className="eq-btn eq-btn--coral eq-btn--full"
            disabled={creating || !pwa.isOnline}
            onClick={() => void handleCreateGame()}
          >
            <Plus size={16} aria-hidden="true" />
            {creating ? t(locale, 'dailyCreating') : t(locale, 'dailyCreateBtn')}
          </button>

          {/* Join by ID */}
          <div
            className="eq-stack-sm"
            style={{
              gap: 6,
              paddingTop: 10,
              borderTop: '1px solid var(--border-subtle)',
            }}
          >
            <label
              htmlFor={joinIdInputId}
              style={{ fontSize: '0.78rem', fontWeight: 600 }}
            >
              {t(locale, 'dailyJoinByIdLabel')}
            </label>
            <div className="eq-row" style={{ gap: 8 }}>
              <input
                id={joinIdInputId}
                type="text"
                className="eq-input eq-mono eq-daily-input"
                style={{ flex: 1 }}
                value={joinIdInput}
                onChange={(e) => setJoinIdInput(e.target.value)}
                placeholder={t(locale, 'dailyJoinByIdPlaceholder')}
              />
              <button
                type="button"
                className="eq-btn eq-btn--primary eq-btn--sm"
                disabled={!pwa.isOnline || !joinIdInput.trim() || Boolean(joiningId)}
                onClick={() => void handleJoinGame(joinIdInput)}
              >
                {t(locale, 'dailyJoinBtn')}
              </button>
            </div>
          </div>
        </div>

        {/* Active / Open / Completed Daily Games List */}
        <div className="eq-col-6 eq-card eq-stack" style={{ gap: 12 }}>
          <div className="eq-row-between" style={{ gap: 8, flexWrap: 'wrap' }}>
            <div className="eq-row" style={{ gap: 8 }}>
              <h2 style={{ fontSize: '1.15rem', margin: 0 }}>
                {t(locale, 'onlineSubTabDaily')}
              </h2>
              {myTurnCount > 0 && (
                <span className="eq-badge eq-badge--coral">
                  {tf(locale, 'dailyYourTurnBadge', { count: myTurnCount })}
                </span>
              )}
            </div>
            <button
              type="button"
              className="eq-btn eq-btn--outline eq-btn--sm"
              disabled={loadingList || !pwa.isOnline}
              onClick={() => void loadGames()}
            >
              <RefreshCw size={14} aria-hidden="true" />
              {t(locale, 'dailyRefreshBtn')}
            </button>
          </div>

          {!hasAnyGames ? (
            <p style={{ margin: 0, fontSize: '0.84rem', color: 'var(--text-secondary)' }}>
              {t(locale, 'dailyEmptyList')}
            </p>
          ) : (
            <div className="eq-stack" style={{ gap: 12 }}>
              {activeGames.length > 0 && (
                <div className="eq-stack-sm" style={{ gap: 8 }}>
                  <span className="eq-display-kicker">
                    {t(locale, 'dailyActiveGamesHeading')} ({activeGames.length})
                  </span>
                  {activeGames.map(renderGameRow)}
                </div>
              )}

              {waitingGames.length > 0 && (
                <div className="eq-stack-sm" style={{ gap: 8 }}>
                  <span className="eq-display-kicker">
                    {t(locale, 'dailyWaitingGamesHeading')} ({waitingGames.length})
                  </span>
                  {waitingGames.map(renderGameRow)}
                </div>
              )}

              {finishedGames.length > 0 && (
                <div className="eq-stack-sm" style={{ gap: 8 }}>
                  <span className="eq-display-kicker">
                    {t(locale, 'dailyFinishedGamesHeading')} ({finishedGames.length})
                  </span>
                  {finishedGames.slice(0, 8).map(renderGameRow)}
                </div>
              )}
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
