import type { Locale, MoveClassification } from '../storage/types';

export interface CoachFeedback {
  title: string;
  body: string;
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
    case 'brilliant':
      return {
        title: es ? '¡Jugada Brillante!' : 'Brilliant Move!',
        body: es
          ? `${playedSan} es la línea más incisiva de Stockfish 19 (${scoreDisplay}). ¡Cálculo de nivel maestro!`
          : `${playedSan} hits Stockfish 19's sharpest tactical strike (${scoreDisplay}). Master-grade calculation!`,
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
          ? `${playedSan} cede ligera ventaja (−${classification.cpLoss} cp).${bestSan ? ` Stockfish prefería ${bestSan}.` : ''}`
          : `${playedSan} lets a bit of edge slip (−${classification.cpLoss} cp).${bestSan ? ` Stockfish preferred ${bestSan}.` : ''}`,
      };
    case 'mistake':
      return {
        title: es ? 'Error Táctico' : 'Mistake',
        body: es
          ? `${playedSan} concede iniciativa importante.${bestSan ? ` Prueba deshacer y explorar ${bestSan}.` : ''}`
          : `${playedSan} gives away meaningful control.${bestSan ? ` Try undoing and testing ${bestSan}.` : ''}`,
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
