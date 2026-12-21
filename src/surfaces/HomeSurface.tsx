import React from 'react';
import {
  ArrowRight,
  ArrowUpRight,
  CheckCircle2,
  Flame,
  Play,
  Sparkles,
  Star,
  Swords,
  Trophy,
} from 'lucide-react';
import { PwaInstallBanner } from '../components/PwaInstallBanner';
import { t } from '../core/i18n/translations';
import { getDueCardIds } from '../core/training/SrsScheduler';
import heroPiecesImg from '../assets/hero-pieces.jpg';
import { buildWeeklyLeaderboard } from '../data/league';
import { METHODOLOGIES } from '../data/methodologies';
import { PUZZLE_BANK } from '../data/puzzles';
import { ROADMAP_NODES } from '../data/roadmap';
import { useApp } from '../state/AppContext';

export const HomeSurface: React.FC = () => {
  const { user, openLearnWithIntent, openArenaWithIntent, navigate } = useApp();
  const es = user.locale === 'es';

  const activeMethod =
    METHODOLOGIES.find((m) => m.id === user.preferredMethodology) ??
    METHODOLOGIES[0];
  const nextNode =
    ROADMAP_NODES.find((n) => !user.completedNodes.includes(n.id)) ??
    ROADMAP_NODES[0];
  const dueIds = getDueCardIds(
    user.srsCards,
    PUZZLE_BANK.map((p) => p.id),
  );
  const leaderboard = buildWeeklyLeaderboard(user.name, user.elo, user.xp);
  const userRank = leaderboard.findIndex((e) => e.isUser) + 1;

  const missionsCompleted =
    (user.dailyMissions.puzzlesSolved >= 3 ? 1 : 0) +
    (user.dailyMissions.lessonDone ? 1 : 0) +
    (user.dailyMissions.aiGamePlayed ? 1 : 0);

  return (
    <div className="eq-stack-lg eq-animate-in">
      <PwaInstallBanner />

      {/* Editorial Welcome Header (Visual Reference 2) */}
      <div className="eq-row-between" style={{ flexWrap: 'wrap', gap: 12 }}>
        <div>
          <div className="eq-row" style={{ gap: 10, alignItems: 'baseline' }}>
            <h1 className="eq-display-hero">
              {t(user.locale, 'welcome')} {user.name}
            </h1>
          </div>
          <div className="eq-row" style={{ marginTop: 6, gap: 10, flexWrap: 'wrap' }}>
            <span className="eq-display-kicker">{t(user.locale, 'masterChess')}</span>
            <span className="eq-badge eq-badge--coral">
              {activeMethod.name[user.locale]} ·{' '}
              {user.methodologyScores[activeMethod.id]}% Match
            </span>
          </div>
        </div>

        <button
          type="button"
          className="eq-btn eq-btn--primary"
          onClick={() => openLearnWithIntent({ nodeId: nextNode.id })}
        >
          <Play size={15} />
          {t(user.locale, 'continuePath')}
        </button>
      </div>

      {/* Top Editorial Bento Row (Directly honoring Visual Reference 2 & 3) */}
      <div className="eq-grid-12">
        {/* Left: Signature Forest Editorial Hero Showcase */}
        <div className="eq-col-7 eq-card eq-card--forest" style={{ padding: 0 }}>
          <div
            style={{
              display: 'grid',
              gridTemplateColumns: 'repeat(auto-fit, minmax(230px, 1fr))',
              alignItems: 'stretch',
              height: '100%',
            }}
          >
            <div
              style={{
                padding: '26px 24px',
                display: 'flex',
                flexDirection: 'column',
                justifyContent: 'space-between',
                gap: 18,
              }}
            >
              <div className="eq-stack-sm">
                <span
                  className="eq-badge"
                  style={{
                    background: 'rgba(255,255,255,0.14)',
                    color: '#ffffff',
                    alignSelf: 'flex-start',
                  }}
                >
                  <Sparkles size={12} />
                  {es ? 'SIGUIENTE MÓDULO' : 'NEXT UP IN YOUR PATH'}
                </span>
                <h2 style={{ fontSize: '1.5rem', lineHeight: 1.15 }}>
                  {nextNode.title[user.locale]}
                </h2>
                <p style={{ fontSize: '0.86rem', color: 'var(--text-on-hero-muted)' }}>
                  {nextNode.subtitle[user.locale]} · {nextNode.puzzleIds.length}{' '}
                  {es ? 'drills' : 'drills'} · +{nextNode.xp} XP
                </p>
              </div>

              <button
                id="home-start-next-lesson"
                type="button"
                className="eq-btn eq-btn--hero-outline"
                onClick={() => openLearnWithIntent({ nodeId: nextNode.id })}
              >
                <span>{es ? 'Entrenar módulo' : 'Start training'}</span>
                <ArrowRight size={18} />
              </button>
            </div>

            <div style={{ position: 'relative', minHeight: 220 }}>
              <img
                src={heroPiecesImg}
                alt="Sculpted obsidian chess pieces"
                style={{
                  width: '100%',
                  height: '100%',
                  objectFit: 'cover',
                }}
              />
            </div>
          </div>
        </div>

        {/* Right: Quick Action Editorial Tiles (Everyday Task + Stockfish AI + Puzzle Rush) */}
        <div className="eq-col-5 eq-stack">
          {/* Everyday Task Card (inspired by Reference 2's star-rated green tile) */}
          <div className="eq-card eq-stack-sm">
            <div className="eq-row-between">
              <h3 style={{ fontSize: '1.02rem' }}>{t(user.locale, 'dailyMissions')}</h3>
              <div className="eq-row" style={{ gap: 3 }}>
                {[0, 1, 2].map((i) => (
                  <Star
                    key={i}
                    size={16}
                    fill={i < missionsCompleted ? 'var(--accent-coral)' : 'none'}
                    color={
                      i < missionsCompleted
                        ? 'var(--accent-coral)'
                        : 'var(--text-muted)'
                    }
                  />
                ))}
              </div>
            </div>

            <MissionRow
              label={es ? 'Resuelve 3 tácticas' : 'Solve 3 tactical drills'}
              current={Math.min(3, user.dailyMissions.puzzlesSolved)}
              target={3}
              reward="+50 XP"
            />
            <MissionRow
              label={es ? 'Completa 1 módulo guiado' : 'Complete 1 mastery module'}
              current={user.dailyMissions.lessonDone ? 1 : 0}
              target={1}
              reward="+80 XP"
            />
            <MissionRow
              label={es ? 'Juega vs Stockfish 19' : 'Play a Stockfish 19 game'}
              current={user.dailyMissions.aiGamePlayed ? 1 : 0}
              target={1}
              reward="+100 XP"
            />
          </div>

          {/* Two side-by-side action tiles */}
          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 12 }}>
            <button
              type="button"
              id="home-quick-ai-btn"
              className="eq-card eq-card--interactive"
              style={{ textAlign: 'left', padding: 16 }}
              onClick={() => openArenaWithIntent({ tab: 'setup' })}
            >
              <div className="eq-row-between" style={{ marginBottom: 14 }}>
                <Swords size={20} color="var(--eq-forest-700)" />
                <span
                  className="eq-icon-circle eq-icon-circle--sm eq-icon-circle--active"
                  style={{ width: 28, height: 28 }}
                >
                  <ArrowUpRight size={14} />
                </span>
              </div>
              <div style={{ fontWeight: 700, fontSize: '0.9rem' }}>
                {t(user.locale, 'playVsAi')}
              </div>
              <div style={{ fontSize: '0.75rem', color: 'var(--text-muted)', marginTop: 2 }}>
                Stockfish 19
              </div>
            </button>

            <button
              type="button"
              id="home-quick-rush-btn"
              className="eq-card eq-card--interactive"
              style={{
                textAlign: 'left',
                padding: 16,
                background: 'var(--bg-surface-subtle)',
              }}
              onClick={() => openArenaWithIntent({ tab: 'rush' })}
            >
              <div className="eq-row-between" style={{ marginBottom: 14 }}>
                <Flame size={20} color="var(--accent-coral)" />
                <span className="eq-badge eq-badge--gold eq-mono">
                  {user.puzzleRushBest}
                </span>
              </div>
              <div style={{ fontWeight: 700, fontSize: '0.9rem' }}>
                {t(user.locale, 'puzzleRush')}
              </div>
              <div style={{ fontSize: '0.75rem', color: 'var(--text-muted)', marginTop: 2 }}>
                {es ? 'Sprint 3 min' : '3-min sprint'}
              </div>
            </button>
          </div>
        </div>
      </div>

      {/* Bottom Split: Mastery Roadmap + League / SRS Sidebar */}
      <div className="eq-grid-12">
        <div className="eq-col-8 eq-stack">
          <div className="eq-row-between">
            <h2 style={{ fontSize: '1.25rem' }}>{t(user.locale, 'masteryRoadmap')}</h2>
            <span className="eq-badge eq-badge--forest eq-mono">
              {user.completedNodes.length}/{ROADMAP_NODES.length}
            </span>
          </div>

          <div className="eq-stack-sm">
            {ROADMAP_NODES.map((node, idx) => {
              const done = user.completedNodes.includes(node.id);
              const isNext = node.id === nextNode.id;
              const isMatch = node.methodology === user.preferredMethodology;

              return (
                <button
                  key={node.id}
                  type="button"
                  onClick={() => openLearnWithIntent({ nodeId: node.id })}
                  className="eq-card eq-card--interactive"
                  style={{
                    display: 'flex',
                    alignItems: 'center',
                    gap: 16,
                    padding: '16px 18px',
                    textAlign: 'left',
                    borderColor: isNext
                      ? 'var(--eq-forest-700)'
                      : done
                        ? 'var(--eq-best)'
                        : 'var(--border-subtle)',
                  }}
                >
                  <div
                    style={{
                      width: 46,
                      height: 46,
                      borderRadius: 14,
                      background: done
                        ? 'var(--eq-best)'
                        : isNext
                          ? 'var(--accent-coral)'
                          : 'var(--bg-surface-subtle)',
                      color: done || isNext ? '#ffffff' : 'var(--text-primary)',
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'center',
                      fontWeight: 800,
                      fontFamily: 'var(--font-mono)',
                      flexShrink: 0,
                    }}
                  >
                    {done ? <CheckCircle2 size={22} /> : `0${idx + 1}`}
                  </div>

                  <div style={{ flex: 1, minWidth: 0 }}>
                    <div className="eq-row" style={{ gap: 6, marginBottom: 2, flexWrap: 'wrap' }}>
                      <span className="eq-display-kicker">
                        {es ? `Módulo ${idx + 1}` : `Module ${idx + 1}`} · {node.estimatedMinutes}m
                      </span>
                      {isMatch && (
                        <span className="eq-badge eq-badge--coral" style={{ padding: '2px 8px' }}>
                          {es ? 'Match' : 'Your style'}
                        </span>
                      )}
                    </div>
                    <div style={{ fontWeight: 700, fontSize: '0.98rem' }}>
                      {node.title[user.locale]}
                    </div>
                    <div style={{ fontSize: '0.8rem', color: 'var(--text-secondary)' }}>
                      {node.subtitle[user.locale]}
                    </div>
                  </div>

                  <div style={{ textAlign: 'right', flexShrink: 0 }}>
                    <div className="eq-mono" style={{ fontSize: '0.8rem', fontWeight: 800, color: 'var(--eq-gold-600)' }}>
                      +{node.xp} XP
                    </div>
                    <div
                      style={{
                        fontSize: '0.76rem',
                        fontWeight: 700,
                        color: 'var(--eq-forest-700)',
                        marginTop: 2,
                      }}
                    >
                      {done ? (es ? 'Repasar' : 'Review') : (es ? 'Entrenar →' : 'Start →')}
                    </div>
                  </div>
                </button>
              );
            })}
          </div>
        </div>

        {/* Right Column: SRS Review Callout + Compact League Preview */}
        <div className="eq-col-4 eq-stack">
          {dueIds.length > 0 && (
            <div
              className="eq-card"
              style={{
                borderColor: 'var(--accent-coral)',
                background: 'var(--bg-surface)',
              }}
            >
              <div className="eq-row-between" style={{ marginBottom: 8 }}>
                <span className="eq-badge eq-badge--coral">SM-2 SRS</span>
                <span className="eq-mono" style={{ fontWeight: 800, fontSize: '0.88rem' }}>
                  {dueIds.length} {es ? 'pendientes' : 'due'}
                </span>
              </div>
              <h3 style={{ fontSize: '1rem', marginBottom: 4 }}>
                {es ? 'Repetición Espaciada Lista' : 'Spaced Repetition Ready'}
              </h3>
              <p style={{ fontSize: '0.82rem', color: 'var(--text-secondary)', marginBottom: 14 }}>
                {es
                  ? 'Refuerza los patrones que entrenaste para fijarlos en memoria a largo plazo.'
                  : 'Lock in patterns you trained earlier right before forgetting sets in.'}
              </p>
              <button
                type="button"
                className="eq-btn eq-btn--coral eq-btn--full eq-btn--sm"
                onClick={() => openLearnWithIntent({ srsOnly: true })}
              >
                {t(user.locale, 'startSrsReview')}
              </button>
            </div>
          )}

          {/* League Preview Card (matching Reference 2's Rank card) */}
          <div className="eq-card eq-stack-sm">
            <div className="eq-row-between">
              <div className="eq-row" style={{ gap: 8 }}>
                <Trophy size={18} color="var(--eq-gold-600)" />
                <h3 style={{ fontSize: '1rem' }}>{t(user.locale, 'weeklyLeague')}</h3>
              </div>
              <span className="eq-badge eq-badge--gold eq-mono">#{userRank}</span>
            </div>

            <div className="eq-stack-sm" style={{ gap: 6 }}>
              {leaderboard.slice(0, 4).map((entry, idx) => (
                <div
                  key={entry.id}
                  className="eq-row-between"
                  style={{
                    padding: '9px 12px',
                    borderRadius: 12,
                    background: entry.isUser
                      ? 'var(--bg-highlight-row)'
                      : 'var(--bg-surface-subtle)',
                    fontSize: '0.84rem',
                    fontWeight: entry.isUser ? 700 : 500,
                    color: entry.isUser
                      ? 'var(--text-highlight-row)'
                      : 'var(--text-primary)',
                  }}
                >
                  <div className="eq-row" style={{ gap: 8 }}>
                    <span
                      className="eq-mono"
                      style={{
                        width: 22,
                        height: 22,
                        borderRadius: '50%',
                        background: idx === 0 ? 'var(--eq-gold-500)' : 'var(--bg-surface)',
                        color: idx === 0 ? '#1a2c24' : 'var(--text-secondary)',
                        display: 'inline-flex',
                        alignItems: 'center',
                        justifyContent: 'center',
                        fontSize: '0.72rem',
                        fontWeight: 800,
                      }}
                    >
                      {idx + 1}
                    </span>
                    <span>
                      {entry.name} {entry.isUser ? (es ? '(Tú)' : '(You)') : ''}
                    </span>
                  </div>
                  <span className="eq-mono" style={{ fontWeight: 700 }}>
                    {entry.xp} XP
                  </span>
                </div>
              ))}
            </div>

            <button
              type="button"
              className="eq-btn eq-btn--ghost eq-btn--sm eq-btn--full"
              onClick={() => navigate('profile')}
            >
              {es ? 'Ver ranking completo y analítica' : 'View full podium & analytics'}
              <ArrowRight size={14} />
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};

const MissionRow: React.FC<{
  label: string;
  current: number;
  target: number;
  reward: string;
}> = ({ label, current, target, reward }) => {
  const done = current >= target;
  const pct = Math.min(100, Math.round((current / target) * 100));
  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 5 }}>
      <div className="eq-row-between" style={{ fontSize: '0.82rem' }}>
        <span
          style={{
            fontWeight: 600,
            textDecoration: done ? 'line-through' : 'none',
            color: done ? 'var(--eq-best)' : 'var(--text-primary)',
          }}
        >
          {label}
        </span>
        <span
          className="eq-mono"
          style={{
            fontSize: '0.74rem',
            fontWeight: 700,
            color: done ? 'var(--eq-best)' : 'var(--accent-coral)',
          }}
        >
          {done ? '✓' : reward}
        </span>
      </div>
      <div className="eq-progress-track" style={{ height: 6 }}>
        <div className="eq-progress-fill" style={{ width: `${pct}%` }} />
      </div>
    </div>
  );
};
