import type { Locale, MoveClassification, MoveQuality, PieceColor } from '../storage/types';
import type { CapsAccuracySummary } from '../chess/MoveClassifier';
import {
  extractMoveFacts,
  type ChessPieceType,
  type MotifDetail,
  type MoveFacts,
} from './ChessFactExtractor';
import { Chess, type Square } from 'chess.js';

export interface CoachFeedback {
  title: string;
  body: string;
}

export interface GameReviewSummary {
  opening?: { eco: string; name: string; nameEs: string; matchedPlies: number } | null;
  caps: CapsAccuracySummary;
  turningPoints: number[];
  totalPlies: number;
  playerColor?: PieceColor;
}

export interface WrongDrillMoveParams {
  fenBefore?: string;
  fenAfter?: string;
  playedUci?: string;
  playedSan: string;
  expectedUci?: string;
  expectedSan?: string;
  motifHint?: string;
  facts?: MoveFacts;
  revealSolution?: boolean;
}

const PIECE_NAME_EN: Record<ChessPieceType, string> = {
  p: 'pawn',
  n: 'knight',
  b: 'bishop',
  r: 'rook',
  q: 'queen',
  k: 'king',
};

const PIECE_NAME_ES: Record<ChessPieceType, string> = {
  p: 'peón',
  n: 'caballo',
  b: 'alfil',
  r: 'torre',
  q: 'dama',
  k: 'rey',
};

function pieceLabel(piece: ChessPieceType, locale: Locale): string {
  return locale === 'es' ? PIECE_NAME_ES[piece] : PIECE_NAME_EN[piece];
}

function formatTargets(detail: MotifDetail, locale: Locale): string {
  const parts: string[] = [];
  for (let i = 0; i < detail.targetSquares.length; i++) {
    const sq = detail.targetSquares[i];
    const pt = detail.targetPieces[i];
    if (pt) {
      parts.push(
        locale === 'es'
          ? `${pieceLabel(pt, locale)} en ${sq}`
          : `${pieceLabel(pt, locale)} on ${sq}`,
      );
    } else {
      parts.push(sq);
    }
  }
  if (parts.length === 0) return '';
  if (parts.length === 1) return parts[0];
  const conj = locale === 'es' ? ' y ' : ' and ';
  return `${parts.slice(0, -1).join(', ')}${conj}${parts[parts.length - 1]}`;
}

function describePlayedMotif(detail: MotifDetail, locale: Locale): string {
  const es = locale === 'es';
  const targets = formatTargets(detail, locale);

  switch (detail.motif) {
    case 'fork':
      return es
        ? `crea un ataque doble (tenedor) sobre ${targets || 'dos piezas rivales'}`
        : `sets up a fork attacking ${targets || 'two enemy pieces at once'}`;
    case 'pin':
      return es
        ? `clava ${targets || 'una pieza rival contra una de mayor valor'}`
        : `pins ${targets || 'an enemy piece against a higher-value target'}`;
    case 'skewer':
      return es
        ? `lanza una enfilada (pincho) sobre ${targets || 'piezas alineadas'}`
        : `skewers ${targets || 'aligned enemy pieces'}`;
    case 'discoveredAttack':
      return es
        ? `destapa un ataque descubierto${targets ? ` contra ${targets}` : ''}`
        : `unleashes a discovered attack${targets ? ` against ${targets}` : ''}`;
    case 'backRank':
      return es
        ? 'explota la debilidad de la octava fila contra un rey atrapado'
        : 'exploits back-rank weakness against a trapped king';
    case 'mateThreat':
      return es
        ? 'crea una amenaza directa de jaque mate'
        : 'creates a direct checkmate threat';
    case 'sacrifice':
      return es
        ? `sacrifica material en ${detail.attackerSquare ?? 'el ataque'} para abrir líneas decisivas`
        : `sacrifices material on ${detail.attackerSquare ?? 'the attack'} to force a decisive initiative`;
    case 'hangingPiece':
      return es
        ? targets
          ? `apunta a material indefenso (${targets})`
          : 'aprovecha una pieza rival indefensa'
        : targets
          ? `targets undefended material (${targets})`
          : 'targets an undefended enemy piece';
    case 'kingSafety':
      return es
        ? 'refuerza la seguridad del rey'
        : 'improves king safety';
    case 'centerControl':
      return es
        ? `controla casillas clave del centro desde ${detail.attackerSquare ?? 'el tablero'}`
        : `claims key central control from ${detail.attackerSquare ?? 'the center'}`;
  }
}

function describeMissedMotif(detail: MotifDetail, locale: Locale): string {
  const es = locale === 'es';
  const targets = formatTargets(detail, locale);

  switch (detail.motif) {
    case 'mateThreat':
      return es
        ? 'forzaba una red de jaque mate'
        : 'forced a checkmate attack';
    case 'backRank':
      return es
        ? 'castigaba la debilidad de la última fila'
        : 'punished the weak back rank';
    case 'fork':
      return es
        ? `ganaba material con un ataque doble sobre ${targets || 'dos piezas'}`
        : `won material with a fork on ${targets || 'two targets'}`;
    case 'pin':
      return es
        ? `clavaba ${targets || 'una pieza rival'}`
        : `pinned ${targets || 'an enemy piece'}`;
    case 'skewer':
      return es
        ? `enfilaba ${targets || 'piezas alineadas'}`
        : `skewered ${targets || 'aligned enemy pieces'}`;
    case 'discoveredAttack':
      return es
        ? `abría un ataque descubierto${targets ? ` sobre ${targets}` : ''}`
        : `unleashed a discovered attack${targets ? ` on ${targets}` : ''}`;
    case 'hangingPiece':
      return es
        ? `capturaba o atacaba material indefenso${targets ? ` (${targets})` : ''}`
        : `won or attacked undefended material${targets ? ` (${targets})` : ''}`;
    case 'sacrifice':
      return es
        ? 'lanzaba un sacrificio táctico ganador'
        : 'launched a winning tactical sacrifice';
    case 'kingSafety':
      return es
        ? 'ponía al rey a salvo primero'
        : 'secured the king first';
    case 'centerControl':
      return es
        ? 'tomaba el control del centro'
        : 'seized central control';
  }
}

function pickPrimaryDetail(
  details: MotifDetail[],
  source: 'played' | 'missed',
): MotifDetail | null {
  const priority = [
    'mateThreat',
    'backRank',
    'sacrifice',
    'fork',
    'discoveredAttack',
    'skewer',
    'pin',
    'hangingPiece',
    'kingSafety',
    'centerControl',
  ];
  const filtered = details.filter((d) => d.source === source);
  for (const m of priority) {
    const hit = filtered.find((d) => d.motif === m);
    if (hit) return hit;
  }
  return filtered[0] ?? null;
}

/**
 * Generates concise, instructive Coach Nova commentary from genuine Stockfish evaluation metrics.
 */
export function buildCoachCommentary(params: {
  classification: MoveClassification;
  playedSan: string;
  bestSan?: string | null;
  scoreDisplay: string;
  locale: Locale;
}): CoachFeedback {
  const { classification, playedSan, bestSan, scoreDisplay, locale } = params;
  const es = locale === 'es';

  switch (classification.quality) {
    case 'book':
      return {
        title: es ? 'Jugada de Libro' : 'Book Move',
        body: es
          ? `${playedSan} sigue la teoría principal de apertura (${scoreDisplay}). Desarrollo sólido y probado.`
          : `${playedSan} follows established opening theory (${scoreDisplay}). Sound, proven development.`,
      };
    case 'brilliant':
      return {
        title: es ? '¡Jugada Brillante!' : 'Brilliant Move!',
        body: es
          ? `${playedSan} encuentra un sacrificio táctico decisivo de Stockfish 19 (${scoreDisplay}). ¡Cálculo de nivel maestro!`
          : `${playedSan} finds a decisive tactical sacrifice confirmed by Stockfish 19 (${scoreDisplay}). Master-grade calculation!`,
      };
    case 'great':
      return {
        title: es ? 'Gran Jugada' : 'Great Move',
        body: es
          ? `${playedSan} es la única jugada precisa en una posición crítica (${scoreDisplay}). Excelente sangre fría.`
          : `${playedSan} is the only accurate move in a sharp position (${scoreDisplay}). Clutch calculation.`,
      };
    case 'best':
      return {
        title: es ? 'Mejor Jugada' : 'Best Move',
        body: es
          ? `${playedSan} coincide con la evaluación óptima del motor (${scoreDisplay}). Mantienes máxima iniciativa.`
          : `${playedSan} matches Stockfish's optimal evaluation (${scoreDisplay}). You keep full initiative.`,
      };
    case 'good':
      return {
        title: es ? 'Buena Jugada' : 'Good Move',
        body: es
          ? `${playedSan} mantiene la posición sólida (${scoreDisplay})${bestSan && bestSan !== playedSan ? `. Alternativa top: ${bestSan}.` : '.'}`
          : `${playedSan} keeps your structure healthy (${scoreDisplay})${bestSan && bestSan !== playedSan ? `. Top engine line: ${bestSan}.` : '.'}`,
      };
    case 'inaccuracy':
      return {
        title: es ? 'Imprecisión' : 'Inaccuracy',
        body: es
          ? `${playedSan} cede ligera ventaja (-${classification.cpLoss} cp).${bestSan ? ` Stockfish prefería ${bestSan}.` : ''}`
          : `${playedSan} lets a bit of edge slip (-${classification.cpLoss} cp).${bestSan ? ` Stockfish preferred ${bestSan}.` : ''}`,
      };
    case 'mistake':
      return {
        title: es ? 'Error Táctico' : 'Mistake',
        body: es
          ? `${playedSan} concede iniciativa importante.${bestSan ? ` Prueba deshacer y explorar ${bestSan}.` : ''}`
          : `${playedSan} gives away meaningful control.${bestSan ? ` Try undoing and testing ${bestSan}.` : ''}`,
      };
    case 'miss':
      return {
        title: es ? 'Oportunidad Perdida' : 'Missed Win',
        body: es
          ? `${playedSan} deja escapar una táctica ganadora aunque mantienes la partida jugable.${bestSan ? ` La jugada decisiva era ${bestSan}.` : ''}`
          : `${playedSan} misses a winning tactical opportunity while keeping the position playable.${bestSan ? ` The decisive move was ${bestSan}.` : ''}`,
      };
    case 'blunder':
      return {
        title: es ? 'Error Grave (Blunder)' : 'Blunder',
        body: es
          ? `¡Alerta! ${playedSan} deja material o táctica decisiva (${scoreDisplay}).${bestSan ? ` La defensa clave era ${bestSan}.` : ''}`
          : `Tactical alert! ${playedSan} drops decisive material or tempo (${scoreDisplay}).${bestSan ? ` The critical move was ${bestSan}.` : ''}`,
      };
  }
}

/**
 * Tier 0 MoveNarrator: produces a grounded, human-readable bilingual explanation
 * strictly from deterministic `MoveFacts` (zero hallucinated squares or motifs).
 */
export function narrateMoveFacts(facts: MoveFacts, locale: Locale): string {
  const es = locale === 'es';
  const played = facts.playedSan;
  const best = facts.bestSan;
  const primaryPlayed = pickPrimaryDetail(facts.motifDetails, 'played');
  const primaryMissed = pickPrimaryDetail(facts.motifDetails, 'missed');
  const pvSnippet = facts.pvSan.length > 1 ? facts.pvSan.slice(0, 4).join(' ') : null;

  // 1. Checkmate delivered
  if (facts.isCheckmate) {
    return es
      ? `${played} da jaque mate y cierra la partida de forma inmediata.`
      : `${played} delivers checkmate and ends the game immediately.`;
  }

  // 2. Book theory move
  if (facts.quality === 'book') {
    if (facts.openingName) {
      return es
        ? `${played} es jugada teórica de libro dentro de ${facts.openingName}.`
        : `${played} is a standard book move in the ${facts.openingName}.`;
    }
    return es
      ? `${played} sigue teoría estándar de apertura con desarrollo natural.`
      : `${played} follows standard opening theory with natural development.`;
  }

  // 3. Brilliant move (top move + genuine sacrifice)
  if (facts.quality === 'brilliant') {
    const motifText = primaryPlayed ? describePlayedMotif(primaryPlayed, locale) : '';
    const lineNote = pvSnippet
      ? es
        ? ` Línea principal: ${pvSnippet}.`
        : ` Main line: ${pvSnippet}.`
      : '';
    return es
      ? `¡Brillante! ${played} ${motifText || 'ejecuta un sacrificio táctico ganador'}.${lineNote}`
      : `Brilliant! ${played} ${motifText || 'delivers a sound tactical sacrifice'}.${lineNote}`;
  }

  // 4. Great move (only winning/saving move)
  if (facts.quality === 'great') {
    const motifText = primaryPlayed ? describePlayedMotif(primaryPlayed, locale) : '';
    return es
      ? `Gran jugada: ${played} es la única respuesta precisa${motifText ? ` y ${motifText}` : ''}.`
      : `Great move: ${played} is the only accurate move here${motifText ? `, and it ${motifText}` : ''}.`;
  }

  // 5. Castling positive narration
  if (
    facts.castling &&
    (facts.quality === 'best' || facts.quality === 'good')
  ) {
    const sideLabel =
      facts.castling === 'kingside'
        ? es
          ? 'en corto'
          : 'kingside'
        : es
          ? 'en largo'
          : 'queenside';
    return es
      ? `${played} enroca ${sideLabel}, protege al rey y activa la torre.`
      : `${played} castles ${sideLabel}, tucking the king to safety and connecting the rooks.`;
  }

  // 6. Best / Good moves
  if (facts.quality === 'best' || facts.quality === 'good') {
    const pieces: string[] = [];
    if (facts.promotion) {
      pieces.push(
        es
          ? `${played} corona a ${pieceLabel(facts.promotion, locale)} en ${facts.toSquare}`
          : `${played} promotes to a ${pieceLabel(facts.promotion, locale)} on ${facts.toSquare}`,
      );
    } else if (primaryPlayed) {
      pieces.push(`${played} ${describePlayedMotif(primaryPlayed, locale)}`);
    } else if (facts.capturedPiece) {
      pieces.push(
        es
          ? `${played} captura el ${pieceLabel(facts.capturedPiece, locale)} en ${facts.toSquare} manteniendo buena coordinación`
          : `${played} captures the ${pieceLabel(facts.capturedPiece, locale)} on ${facts.toSquare} while keeping strong coordination`,
      );
    } else if (facts.isCheck) {
      pieces.push(
        es
          ? `${played} da jaque y conserva la iniciativa`
          : `${played} gives check and keeps the initiative`,
      );
    } else {
      pieces.push(
        es
          ? `${played} mejora el ${pieceLabel(facts.pieceMoved, locale)} hacia ${facts.toSquare} en el ${facts.gamePhase === 'opening' ? 'inicio' : facts.gamePhase === 'endgame' ? 'final' : 'medio juego'}`
          : `${played} improves the ${pieceLabel(facts.pieceMoved, locale)} to ${facts.toSquare} in the ${facts.gamePhase}`,
      );
    }

    if (facts.quality === 'good' && best && best !== played) {
      pieces.push(
        es
          ? `La opción más precisa era ${best}`
          : `Slightly more accurate was ${best}`,
      );
    }
    return `${pieces.join('. ')}.`;
  }

  // 7. Missed tactical opportunity
  if (facts.quality === 'miss') {
    const missedClause = primaryMissed
      ? describeMissedMotif(primaryMissed, locale)
      : es
        ? 'aprovechaba una ventaja táctica clara'
        : 'converted a clear tactical advantage';
    const bestRef = best
      ? es
        ? `${best} ${missedClause}`
        : `${best} ${missedClause}`
      : missedClause;
    const pvNote = pvSnippet
      ? es
        ? ` Secuencia ganadora: ${pvSnippet}.`
        : ` Winning line: ${pvSnippet}.`
      : '';
    return es
      ? `Oportunidad perdida: ${played} deja escapar la ventaja; ${bestRef}.${pvNote}`
      : `Missed opportunity: ${played} lets the winning edge slip; ${bestRef}.${pvNote}`;
  }

  // 8. Inaccuracy / Mistake / Blunder
  const severity =
    facts.quality === 'blunder'
      ? es
        ? 'Error grave'
        : 'Blunder'
      : facts.quality === 'mistake'
        ? es
          ? 'Error'
          : 'Mistake'
        : es
          ? 'Imprecisión'
          : 'Inaccuracy';

  const problemReasons: string[] = [];
  if (facts.hangingOwnSquares.length > 0) {
    const sqList = facts.hangingOwnSquares.slice(0, 2).join(', ');
    problemReasons.push(
      es
        ? `deja material vulnerable en ${sqList}`
        : `leaves material vulnerable on ${sqList}`,
    );
  } else if (facts.motifs.includes('kingSafety')) {
    problemReasons.push(
      es
        ? 'debilita la estructura protectora del rey'
        : 'weakens the pawn shelter around the king',
    );
  } else if (facts.cpDeltaForMover <= -300) {
    problemReasons.push(
      es
        ? 'cede ventaja decisiva al rival'
        : 'hands over a decisive advantage to the opponent',
    );
  } else {
    problemReasons.push(
      es
        ? 'cede iniciativa y precisión posicional'
        : 'gives up initiative and positional accuracy',
    );
  }

  let betterClause = '';
  if (best && best !== played) {
    if (primaryMissed) {
      betterClause = es
        ? ` Era mejor ${best}, que ${describeMissedMotif(primaryMissed, locale)}.`
        : ` Better was ${best}, which ${describeMissedMotif(primaryMissed, locale)}.`;
    } else if (pvSnippet) {
      betterClause = es
        ? ` Stockfish prefería ${best} (${pvSnippet}).`
        : ` Stockfish preferred ${best} (${pvSnippet}).`;
    } else {
      betterClause = es
        ? ` Stockfish prefería ${best}.`
        : ` Stockfish preferred ${best}.`;
    }
  }

  return `${severity}: ${played} ${problemReasons[0]}.${betterClause}`;
}

/**
 * Generates a concise bilingual post-game summary grounded in CAPS accuracy and turning points.
 */
export function narrateGameSummary(
  review: GameReviewSummary,
  locale: Locale,
): string {
  const es = locale === 'es';
  const { caps, opening, turningPoints, totalPlies, playerColor } = review;
  const focusCounts: Record<MoveQuality, number> =
    playerColor === 'w'
      ? caps.whiteCounts
      : playerColor === 'b'
        ? caps.blackCounts
        : caps.counts;

  const sentences: string[] = [];

  if (opening) {
    const opName = es ? opening.nameEs : opening.name;
    sentences.push(
      es
        ? `Apertura detectada: ${opName} (${opening.eco}), con ${totalPlies} medias jugadas analizadas.`
        : `Opening identified: ${opName} (${opening.eco}), across ${totalPlies} analyzed plies.`,
    );
  } else {
    sentences.push(
      es
        ? `Partida completada con ${totalPlies} medias jugadas analizadas.`
        : `Game review completed across ${totalPlies} analyzed plies.`,
    );
  }

  sentences.push(
    es
      ? `Precisión CAPS: Blancas ${caps.whiteAccuracy}%, Negras ${caps.blackAccuracy}%.`
      : `CAPS accuracy: White ${caps.whiteAccuracy}%, Black ${caps.blackAccuracy}%.`,
  );

  const highlights = focusCounts.brilliant + focusCounts.great;
  if (highlights > 0) {
    sentences.push(
      es
        ? `Destacados: ${focusCounts.brilliant} brillante(s) y ${focusCounts.great} gran(des) jugada(s).`
        : `Highlights: ${focusCounts.brilliant} brilliant and ${focusCounts.great} great move(s).`,
    );
  }

  const criticalErrors =
    focusCounts.blunder + focusCounts.mistake + focusCounts.miss;
  if (criticalErrors === 0) {
    sentences.push(
      es
        ? 'Partida muy limpia, sin errores graves ni tácticas perdidas.'
        : 'Very clean game with zero blunders, mistakes, or missed wins.',
    );
  } else {
    sentences.push(
      es
        ? `Puntos clave a repasar: ${focusCounts.blunder} error(es) grave(s), ${focusCounts.mistake} error(es) y ${focusCounts.miss} oportunidad(es) perdida(s) en ${turningPoints.length} momento(s) críticos.`
        : `Key review focus: ${focusCounts.blunder} blunder(s), ${focusCounts.mistake} mistake(s), and ${focusCounts.miss} missed win(s) across ${turningPoints.length} turning point(s).`,
    );
  }

  return sentences.join(' ');
}

/**
 * Generates targeted bilingual feedback when a learner plays a wrong move in a drill or puzzle.
 */
export function narrateWrongDrillMove(
  params: WrongDrillMoveParams,
  locale: Locale,
): string {
  const es = locale === 'es';
  const {
    fenBefore,
    fenAfter,
    playedUci,
    playedSan,
    expectedUci,
    expectedSan,
    motifHint,
    revealSolution,
  } = params;

  let facts = params.facts;
  if (!facts && fenBefore && playedUci) {
    try {
      let resolvedAfter = fenAfter;
      if (!resolvedAfter) {
        const sim = new Chess(fenBefore);
        const clean = playedUci.trim().toLowerCase();
        sim.move({
          from: clean.slice(0, 2) as Square,
          to: clean.slice(2, 4) as Square,
          promotion: clean.length >= 5 ? (clean[4] as 'q' | 'r' | 'b' | 'n') : undefined,
        });
        resolvedAfter = sim.fen();
      }
      facts = extractMoveFacts({
        fenBefore,
        fenAfter: resolvedAfter,
        playedUci,
        playedSan,
        bestUci: expectedUci,
        bestSan: expectedSan,
        evalBeforeCp: 350,
        evalAfterCp: -100,
        quality: 'mistake',
      });
    } catch {
      facts = undefined;
    }
  }

  const reasons: string[] = [];
  if (facts && facts.hangingOwnSquares.length > 0) {
    const sq = facts.hangingOwnSquares[0];
    reasons.push(
      es
        ? `${playedSan} deja vulnerable la pieza en ${sq}`
        : `${playedSan} leaves your piece on ${sq} vulnerable`,
    );
  } else {
    reasons.push(
      es
        ? `${playedSan} permite al rival escapar de la táctica`
        : `${playedSan} lets the opponent escape the tactic`,
    );
  }

  const missedDetail = facts
    ? pickPrimaryDetail(facts.motifDetails, 'missed')
    : null;

  if (revealSolution && expectedSan) {
    const whyBest = missedDetail ? ` (${describeMissedMotif(missedDetail, locale)})` : '';
    return es
      ? `${reasons[0]}. La solución correcta es ${expectedSan}${whyBest}.`
      : `${reasons[0]}. The winning move is ${expectedSan}${whyBest}.`;
  }

  if (missedDetail) {
    return es
      ? `${reasons[0]}. Busca una jugada que ${describeMissedMotif(missedDetail, locale)}.`
      : `${reasons[0]}. Look for a forcing move that ${describeMissedMotif(missedDetail, locale)}.`;
  }

  if (motifHint) {
    return es
      ? `${reasons[0]}. Pista táctica: ${motifHint}.`
      : `${reasons[0]}. Tactical hint: ${motifHint}.`;
  }

  return es
    ? `${reasons[0]}. Revisa primero jaques, capturas y amenazas forzadas.`
    : `${reasons[0]}. Check forcing checks, captures, and direct threats first.`;
}

export const MoveNarrator = {
  narrateMoveFacts,
  narrateGameSummary,
  narrateWrongDrillMove,
} as const;
