import React, { useMemo, useState } from 'react';
import { ArrowRight, CheckCircle2, Lightbulb, Sparkles } from 'lucide-react';
import { ChessBoard } from '../components/ChessBoard';
import { soundEngine } from '../core/audio/SoundEngine';
import { ChessRules } from '../core/chess/ChessRules';
import type {
  BoardArrow,
  MethodologyId,
  PromotionPiece,
  SquareBadge,
} from '../core/storage/types';
import { getPlayerTier } from '../core/training/RatingEngine';
import brandIcon from '../assets/brand-icon.png';
import heroPiecesImg from '../assets/hero-pieces.jpg';
import { DIAGNOSTIC_TESTS } from '../data/diagnostic';
import { METHODOLOGIES } from '../data/methodologies';
import { useApp } from '../state/AppContext';

export const OnboardingSurface: React.FC = () => {
  const { user, updateUser, setLocale, addXp } = useApp();
  const es = user.locale === 'es';

  const [step, setStep] = useState<number>(0); // 0 = intro, 1..3 = diagnostic, 4 = summary
  const [name, setName] = useState<string>(
    user.name === 'Player' ? '' : user.name,
  );
  const [vibe, setVibe] = useState<MethodologyId>(user.preferredMethodology);

  // Diagnostic board state
  const [diagIdx, setDiagIdx] = useState<number>(0);
  const [moveIdx, setMoveIdx] = useState<number>(0);
  const [diagScore, setDiagScore] = useState<number>(0);
  const [solvedCount, setSolvedCount] = useState<number>(0);
  const [fen, setFen] = useState<string>(DIAGNOSTIC_TESTS[0].fen);
  const [lastMove, setLastMove] = useState<{ from: string; to: string } | null>(
    null,
  );
  const [arrows, setArrows] = useState<BoardArrow[]>([]);
  const [badge, setBadge] = useState<SquareBadge | null>(null);
  const [feedback, setFeedback] = useState<string>('');
  const [locked, setLocked] = useState<boolean>(false);

  const currentTest = DIAGNOSTIC_TESTS[diagIdx];
  const selectedMethod = useMemo(
    () => METHODOLOGIES.find((m) => m.id === vibe) ?? METHODOLOGIES[0],
    [vibe],
  );

  const loadDiagnostic = (nextIndex: number) => {
    const t = DIAGNOSTIC_TESTS[nextIndex];
    setDiagIdx(nextIndex);
    setMoveIdx(0);
    setFen(t.fen);
    setLastMove(null);
    setArrows([]);
    setBadge(null);
    setFeedback(t.prompt[user.locale]);
    setLocked(false);
  };

  const finalizeProfile = (finalScore: number, solved: number) => {
    const cleanName = name.trim() || (es ? 'Jugador' : 'Player');
    const baseElo = 600 + finalScore;
    const scores: Record<MethodologyId, number> = {
      tactical: 74,
      traps: 72,
      positional: 70,
      woodpecker: 76,
    };
    scores[vibe] = 96;
    if (solved >= 2) {
      scores.tactical = Math.min(98, scores.tactical + 12);
      scores.woodpecker = Math.min(95, scores.woodpecker + 10);
    } else {
      scores.woodpecker = Math.min(94, scores.woodpecker + 12);
      scores.traps = Math.min(92, scores.traps + 10);
    }

    updateUser((prev) => ({
      ...prev,
      name: cleanName,
      elo: baseElo,
      eloHistory: [Math.max(400, baseElo - 30), baseElo],
      preferredMethodology: vibe,
      methodologyScores: scores,
      skills: {
        tactics: Math.min(92, 42 + solved * 15),
        openings: vibe === 'traps' ? 64 : 50,
        endgames: vibe === 'positional' ? 62 : 44,
        vision: Math.min(90, 44 + solved * 14),
        precision: Math.min(88, 48 + solved * 12),
      },
    }));
    soundEngine.play('victory');
    setStep(4);
  };

  const advanceDiagnostic = (nextScore: number, nextSolved: number) => {
    if (diagIdx < DIAGNOSTIC_TESTS.length - 1) {
      loadDiagnostic(diagIdx + 1);
      setStep((s) => s + 1);
    } else {
      finalizeProfile(nextScore, nextSolved);
    }
  };

  const handleDiagMove = (
    from: string,
    to: string,
    promotion?: PromotionPiece,
  ) => {
    if (locked) return;
    const uci = `${from}${to}${promotion || ''}`;
    const expected = currentTest.solution[moveIdx];

    if (uci === expected || uci.slice(0, 4) === expected) {
      const rules = new ChessRules(fen);
      rules.makeUciMove(expected);
      setFen(rules.fen());
      setLastMove({ from, to });
      setArrows([]);
      const isBrilliant = diagIdx === 2 && moveIdx === 0;
      setBadge({
        square: to,
        symbol: isBrilliant ? '!!' : '!',
        color: isBrilliant ? '#0ea5a4' : '#2f855a',
      });
      soundEngine.play(isBrilliant ? 'brilliant' : 'success');

      const nextStepIdx = moveIdx + 1;
      setMoveIdx(nextStepIdx);

      if (nextStepIdx < currentTest.solution.length) {
        setLocked(true);
        setFeedback(
          es
            ? '!! ¡BRILLANTE! Las negras están forzadas a responder… ¡remata ahora!'
            : '!! BRILLIANT! Black is forced to capture… finish the checkmate!',
        );
        setTimeout(() => {
          const reply = currentTest.solution[nextStepIdx];
          rules.makeUciMove(reply);
          setFen(rules.fen());
          setLastMove({ from: reply.slice(0, 2), to: reply.slice(2, 4) });
          setBadge(null);
          setMoveIdx(nextStepIdx + 1);
          setLocked(false);
          soundEngine.play('capture');
        }, 520);
      } else {
        setLocked(true);
        const nextScore = diagScore + currentTest.eloPoints;
        const nextSolved = solvedCount + 1;
        setDiagScore(nextScore);
        setSolvedCount(nextSolved);
        setFeedback(
          es
            ? '¡Exacto! Calibrando tu nivel inicial…'
            : 'Spot on! Calibrating your starting rating…',
        );
        setTimeout(() => advanceDiagnostic(nextScore, nextSolved), 850);
      }
    } else {
      soundEngine.play('error');
      setBadge({ square: to, symbol: '?', color: '#d64545' });
      setFeedback(
        es
          ? 'Esa jugada no es la más precisa. Intenta otra casilla o pide una pista.'
          : 'Not the sharpest move here. Try another square or reveal a hint.',
      );
    }
  };

  const completeOnboarding = () => {
    updateUser((prev) => ({ ...prev, onboarded: true }));
    addXp(50, es ? 'Diagnóstico completado' : 'Placement completed');
  };

  return (
    <div
      style={{
        minHeight: '100vh',
        background: 'var(--bg-canvas)',
        padding: '24px 16px 48px',
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
      }}
    >
      <div style={{ width: '100%', maxWidth: step === 0 || step === 4 ? 760 : 940 }}>
        {/* Minimal Brand Header + Language Switcher */}
        <div className="eq-row-between" style={{ marginBottom: 22 }}>
          <div className="eq-row" style={{ gap: 10 }}>
            <img
              src={brandIcon}
              alt="ELOQUEST"
              style={{ width: 38, height: 38, borderRadius: 11 }}
            />
            <div>
              <div style={{ fontFamily: 'var(--font-display)', fontWeight: 800, fontSize: '1.1rem' }}>
                ELO<span style={{ color: 'var(--accent-coral)' }}>QUEST</span>
              </div>
              <div className="eq-display-kicker" style={{ fontSize: '0.62rem' }}>
                STOCKFISH 19 ACADEMY
              </div>
            </div>
          </div>

          <button
            type="button"
            className="eq-pill"
            onClick={() => setLocale(user.locale === 'en' ? 'es' : 'en')}
          >
            {user.locale === 'en' ? 'ESPAÑOL' : 'ENGLISH'}
          </button>
        </div>

        {/* STEP 0: WELCOME + STYLE */}
        {step === 0 && (
          <div className="eq-stack eq-animate-in">
            <div className="eq-card eq-card--forest" style={{ padding: 0 }}>
              <div
                style={{
                  display: 'grid',
                  gridTemplateColumns: 'repeat(auto-fit, minmax(260px, 1fr))',
                  alignItems: 'center',
                }}
              >
                <div style={{ padding: '28px 26px' }} className="eq-stack-sm">
                  <span
                    className="eq-badge"
                    style={{
                      background: 'rgba(255,255,255,0.14)',
                      color: '#ffffff',
                      alignSelf: 'flex-start',
                    }}
                  >
                    <Sparkles size={13} />
                    {es
                      ? 'EVALUACIÓN INTERACTIVA · 60 SEG'
                      : 'INTERACTIVE PLACEMENT · 60 SEC'}
                  </span>
                  <h1
                    style={{
                      fontSize: 'clamp(1.65rem, 3.4vw, 2.3rem)',
                      lineHeight: 1.08,
                      color: '#ffffff',
                    }}
                  >
                    {es ? 'ELEVA TU AJEDREZ CON STOCKFISH 19' : 'LEVEL UP YOUR CHESS WITH STOCKFISH 19'}
                  </h1>
                  <p style={{ fontSize: '0.9rem', color: 'var(--text-on-hero-muted)' }}>
                    {es
                      ? '100% local, instalable como app offline. Calibremos tu estilo y hagamos 3 retos rápidos en el tablero.'
                      : '100% client-side, installable offline PWA. Let’s calibrate your style and solve 3 quick board positions.'}
                  </p>
                </div>
                <img
                  src={heroPiecesImg}
                  alt="Sculpted obsidian chess pieces"
                  style={{
                    width: '100%',
                    height: '100%',
                    minHeight: 210,
                    maxHeight: 270,
                    objectFit: 'cover',
                  }}
                />
              </div>
            </div>

            <div className="eq-card eq-stack">
              <div>
                <label
                  htmlFor="onb-gamertag"
                  className="eq-display-kicker"
                  style={{ display: 'block', marginBottom: 8 }}
                >
                  {es ? 'Tu Nombre / Gamertag' : 'Your Name / Handle'}
                </label>
                <input
                  id="onb-gamertag"
                  type="text"
                  maxLength={20}
                  className="eq-input"
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  placeholder={es ? 'Ej: Ana, ShadowKnight…' : 'e.g. Anna Wilson, MagnusFan…'}
                />
              </div>

              <div>
                <div className="eq-display-kicker" style={{ marginBottom: 10 }}>
                  {es
                    ? '¿Qué estilo te emociona más sobre el tablero?'
                    : 'Which chess style excites you most?'}
                </div>
                <div className="eq-grid-2" style={{ gap: 12 }}>
                  {METHODOLOGIES.map((m) => {
                    const active = vibe === m.id;
                    return (
                      <button
                        key={m.id}
                        type="button"
                        onClick={() => {
                          setVibe(m.id);
                          soundEngine.play('click');
                        }}
                        className="eq-card"
                        style={{
                          padding: 15,
                          textAlign: 'left',
                          borderColor: active
                            ? 'var(--accent-coral)'
                            : 'var(--border-subtle)',
                          background: active
                            ? 'var(--eq-coral-100)'
                            : 'var(--bg-surface)',
                          color: active ? '#1a2c24' : 'var(--text-primary)',
                        }}
                      >
                        <div style={{ fontWeight: 700, fontSize: '0.94rem', marginBottom: 3 }}>
                          {m.name[user.locale]}
                        </div>
                        <div
                          style={{
                            fontSize: '0.78rem',
                            color: active ? '#4a5a53' : 'var(--text-secondary)',
                          }}
                        >
                          {m.tagline[user.locale]}
                        </div>
                      </button>
                    );
                  })}
                </div>
              </div>

              <div className="eq-row" style={{ flexWrap: 'wrap', gap: 10, paddingTop: 4 }}>
                <button
                  id="onb-start-btn"
                  type="button"
                  className="eq-btn eq-btn--primary eq-btn--lg"
                  style={{ flex: 1 }}
                  onClick={() => {
                    soundEngine.play('success');
                    loadDiagnostic(0);
                    setStep(1);
                  }}
                >
                  {es ? 'Comenzar Prueba en Tablero' : 'Start 3-Puzzle Placement'}
                  <ArrowRight size={18} />
                </button>
                <button
                  id="onb-skip-btn"
                  type="button"
                  className="eq-btn eq-btn--outline eq-btn--lg"
                  onClick={() => finalizeProfile(450, 2)}
                >
                  {es ? 'Entrar Directo' : 'Quick Start'}
                </button>
              </div>
            </div>
          </div>
        )}

        {/* STEPS 1..3: INTERACTIVE BOARD DIAGNOSTIC */}
        {step >= 1 && step <= 3 && (
          <div className="eq-stack eq-animate-in">
            <div>
              <div className="eq-row-between" style={{ marginBottom: 8 }}>
                <span className="eq-display-kicker">
                  {es
                    ? `PRUEBA DE NIVELACIÓN (${diagIdx + 1}/3)`
                    : `PLACEMENT TEST (${diagIdx + 1}/3)`}
                </span>
                <span className="eq-badge eq-badge--coral">
                  {currentTest.levelLabel[user.locale]}
                </span>
              </div>
              <div className="eq-progress-track">
                <div
                  className="eq-progress-fill"
                  style={{ width: `${((diagIdx + 1) / DIAGNOSTIC_TESTS.length) * 100}%` }}
                />
              </div>
            </div>

            <div className="eq-grid-12">
              <div className="eq-col-7" style={{ maxWidth: 480, width: '100%', margin: '0 auto' }}>
                <ChessBoard
                  fen={fen}
                  orientation="w"
                  allowedColor="w"
                  interactive={!locked}
                  boardTheme={user.boardTheme}
                  lastMove={lastMove}
                  arrows={arrows}
                  badge={badge}
                  onMove={handleDiagMove}
                />
              </div>

              <div className="eq-col-5 eq-card eq-stack">
                <div>
                  <span className="eq-display-kicker" style={{ color: 'var(--accent-coral)' }}>
                    COACH NOVA
                  </span>
                  <h2 style={{ fontSize: '1.35rem', marginTop: 4 }}>
                    {currentTest.title[user.locale]}
                  </h2>
                </div>

                <div
                  className="eq-card eq-card--subtle"
                  style={{ padding: 15, fontSize: '0.9rem', lineHeight: 1.55 }}
                >
                  {feedback || currentTest.prompt[user.locale]}
                </div>

                <div className="eq-row" style={{ gap: 10 }}>
                  <button
                    type="button"
                    className="eq-btn eq-btn--outline"
                    style={{ flex: 1 }}
                    onClick={() => {
                      soundEngine.play('click');
                      setFeedback(currentTest.hintText[user.locale]);
                      setArrows([currentTest.hintArrow]);
                    }}
                  >
                    <Lightbulb size={16} />
                    {es ? 'Ver Pista' : 'Show Hint'}
                  </button>
                  <button
                    type="button"
                    className="eq-btn eq-btn--ghost"
                    onClick={() => advanceDiagnostic(diagScore, solvedCount)}
                  >
                    {es ? 'Saltar' : 'Skip'} <ArrowRight size={15} />
                  </button>
                </div>
              </div>
            </div>
          </div>
        )}

        {/* STEP 4: PERSONALIZED PROFILE RESULT */}
        {step === 4 && (
          <div className="eq-card eq-stack eq-animate-pop" style={{ padding: 28 }}>
            <div style={{ textAlign: 'center' }} className="eq-stack-sm">
              <span
                className="eq-badge eq-badge--forest"
                style={{ alignSelf: 'center' }}
              >
                <CheckCircle2 size={14} />
                {es ? 'DIAGNÓSTICO COMPLETADO' : 'PLACEMENT COMPLETE'}
              </span>
              <h1 style={{ fontSize: '1.85rem' }}>
                {es
                  ? `¡Listo, ${user.name}! Este es tu perfil`
                  : `Welcome, ${user.name}! Your chess profile is ready`}
              </h1>
            </div>

            <div className="eq-grid-2" style={{ gap: 14 }}>
              <div className="eq-card eq-card--subtle" style={{ textAlign: 'center' }}>
                <div className="eq-display-kicker">
                  {es ? 'ELO Inicial Estimado' : 'Estimated Starting ELO'}
                </div>
                <div
                  className="eq-mono"
                  style={{
                    fontSize: '2.2rem',
                    fontWeight: 800,
                    color: 'var(--eq-forest-700)',
                    margin: '6px 0 2px',
                  }}
                >
                  {user.elo}
                </div>
                <div style={{ fontSize: '0.82rem', color: 'var(--text-secondary)' }}>
                  {getPlayerTier(user.elo, user.locale)} ({solvedCount}/3)
                </div>
              </div>

              <div className="eq-card eq-card--subtle" style={{ textAlign: 'center' }}>
                <div className="eq-display-kicker">
                  {es ? 'Tu Mejor Metodología' : 'Best Methodology Match'}
                </div>
                <div style={{ fontSize: '1.15rem', fontWeight: 800, margin: '10px 0 4px' }}>
                  {selectedMethod.name[user.locale]}
                </div>
                <span className="eq-badge eq-badge--coral">
                  {user.methodologyScores[selectedMethod.id]}% Match
                </span>
              </div>
            </div>

            <div className="eq-card eq-card--forest" style={{ padding: 22 }}>
              <div style={{ fontSize: '0.78rem', fontWeight: 700, opacity: 0.85, marginBottom: 10 }}>
                {es ? 'TU PLAN PERSONALIZADO (SEMANA 1)' : 'YOUR 14-DAY TRAINING ROADMAP'}
              </div>
              <ul
                style={{
                  margin: '0 0 18px',
                  paddingLeft: 18,
                  fontSize: '0.88rem',
                  color: 'var(--text-on-hero-muted)',
                  display: 'flex',
                  flexDirection: 'column',
                  gap: 6,
                }}
              >
                <li>
                  {es
                    ? `Enfoque principal: ${selectedMethod.focus.es.join(', ')}.`
                    : `Core focus: ${selectedMethod.focus.en.join(', ')}.`}
                </li>
                <li>
                  {es
                    ? `Meta de ELO en 14 días: ${user.elo + 150} jugando contra Stockfish 19 y drills SM-2.`
                    : `14-day ELO target: ${user.elo + 150} via Stockfish 19 coaching & SM-2 drills.`}
                </li>
                <li>
                  {es
                    ? 'Acceso libre a las 4 metodologías, Puzzle Rush y Laboratorio de Análisis.'
                    : 'Full offline access to all 4 methodologies, Puzzle Rush & Analysis Lab.'}
                </li>
              </ul>

              <button
                id="onb-enter-academy-btn"
                type="button"
                className="eq-btn eq-btn--hero-outline"
                onClick={completeOnboarding}
              >
                <span>
                  {es ? 'Entrar a mi Academia (+50 XP)' : 'Enter My Academy (+50 XP)'}
                </span>
                <ArrowRight size={19} />
              </button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
};
