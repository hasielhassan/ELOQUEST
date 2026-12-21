import type { EngineLine, EngineScore, PieceColor } from '../storage/types';

export interface ParsedBestMove {
  bestMove: string | null;
  ponder: string | null;
}

/**
 * Pure parser for Stockfish UCI protocol output lines.
 * Normalizes side-to-move scores to White's perspective when turn is provided.
 */
export function parseInfoLine(
  line: string,
  turnToMove: PieceColor = 'w',
): EngineLine | null {
  if (!line.startsWith('info ')) return null;
  if (!line.includes(' score ') || !line.includes(' pv ')) return null;
  if (line.includes('upperbound') || line.includes('lowerbound')) return null;

  const tokens = line.trim().split(/\s+/);
  let depth = 0;
  let multipv = 1;
  let nodes: number | undefined;
  let score: EngineScore | null = null;
  let pv: string[] = [];

  for (let i = 1; i < tokens.length; i++) {
    const t = tokens[i];
    if (t === 'depth' && i + 1 < tokens.length) {
      depth = parseInt(tokens[++i], 10) || 0;
    } else if (t === 'multipv' && i + 1 < tokens.length) {
      multipv = parseInt(tokens[++i], 10) || 1;
    } else if (t === 'nodes' && i + 1 < tokens.length) {
      nodes = parseInt(tokens[++i], 10) || undefined;
    } else if (t === 'score' && i + 2 < tokens.length) {
      const kind = tokens[++i];
      const rawVal = parseInt(tokens[++i], 10);
      if ((kind === 'cp' || kind === 'mate') && !Number.isNaN(rawVal)) {
        // UCI reports scores from side-to-move perspective; normalize to White.
        const sign = turnToMove === 'b' ? -1 : 1;
        score = { type: kind, value: rawVal * sign };
      }
    } else if (t === 'pv') {
      pv = tokens.slice(i + 1);
      break;
    }
  }

  if (!score || pv.length === 0) return null;
  return { multipv, depth, score, pv, nodes };
}

export function parseBestMoveLine(line: string): ParsedBestMove | null {
  if (!line.startsWith('bestmove ')) return null;
  const parts = line.trim().split(/\s+/);
  const best = parts[1] && parts[1] !== '(none)' ? parts[1] : null;
  const ponderIdx = parts.indexOf('ponder');
  const ponder =
    ponderIdx !== -1 && parts[ponderIdx + 1] ? parts[ponderIdx + 1] : null;
  return { bestMove: best, ponder };
}
