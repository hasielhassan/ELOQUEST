import type { Locale, PieceColor } from '../storage/types';
import type { ChessPieceType, MoveFacts } from '../training/ChessFactExtractor';

export type SpokenGameStatus =
  | 'check'
  | 'checkmate'
  | 'stalemate'
  | 'draw'
  | 'resignation'
  | 'timeout';

export interface FormatSanSpeechOptions {
  /** Side that played the move (`'w'` or `'b'`). Falls back to `facts.moverColor` when provided. */
  color?: PieceColor;
  /** Prefix with side phrasing ("White plays ..." / "Blancas juegan ..."), useful in blindfold mode. */
  includeSide?: boolean;
  /** Optional Tier 0 grounded move facts for color fallback or captured-piece context. */
  facts?: MoveFacts;
  /** Optional game status suffix (e.g. stalemate, draw, timeout). */
  gameStatus?: SpokenGameStatus;
  /** When true and `facts.capturedPiece` is set, include the captured piece name in the phrase. */
  mentionCapturedPiece?: boolean;
}

export interface BlindfoldMoveAnnouncementParams {
  san: string;
  color: PieceColor;
  moveNumber: number;
  coachingText?: string;
  facts?: MoveFacts;
  gameStatus?: SpokenGameStatus;
}

type SanPieceLetter = 'K' | 'Q' | 'R' | 'B' | 'N' | 'P';

const PIECE_NAMES: Record<Locale, Record<ChessPieceType, string>> = {
  en: {
    k: 'King',
    q: 'Queen',
    r: 'Rook',
    b: 'Bishop',
    n: 'Knight',
    p: 'Pawn',
  },
  es: {
    k: 'Rey',
    q: 'Dama',
    r: 'Torre',
    b: 'Alfil',
    n: 'Caballo',
    p: 'Peón',
  },
};

const SIDE_NAMES: Record<Locale, Record<PieceColor, string>> = {
  en: { w: 'White', b: 'Black' },
  es: { w: 'Blancas', b: 'Negras' },
};

const SAN_PIECE_TO_TYPE: Record<SanPieceLetter, ChessPieceType> = {
  K: 'k',
  Q: 'q',
  R: 'r',
  B: 'b',
  N: 'n',
  P: 'p',
};

const SAN_MOVE_REGEX =
  /^([KQRBN])?([a-h])?([1-8])?(x)?([a-h][1-8])(?:=?([QRBN]))?$/;

/**
 * Returns the localized spoken name for a chess piece (`'k'`/`'K'` -> `"King"` / `"Rey"`).
 */
export function formatPieceForSpeech(
  piece: ChessPieceType | SanPieceLetter,
  locale: Locale,
): string {
  const normalized = piece.toLowerCase() as ChessPieceType;
  return PIECE_NAMES[locale][normalized];
}

/**
 * Formats a terminal or notable game status into spoken EN/ES phrasing.
 */
export function formatGameStatusForSpeech(
  status: SpokenGameStatus,
  locale: Locale,
): string {
  const es = locale === 'es';
  switch (status) {
    case 'check':
      return es ? 'jaque' : 'check';
    case 'checkmate':
      return es ? 'jaque mate' : 'checkmate';
    case 'stalemate':
      return es ? 'ahogado' : 'stalemate';
    case 'draw':
      return es ? 'tablas' : 'draw';
    case 'resignation':
      return es ? 'abandono' : 'resignation';
    case 'timeout':
      return es ? 'por tiempo' : 'on time';
  }
}

function normalizeSanInput(rawSan: string): {
  core: string;
  isCheck: boolean;
  isCheckmate: boolean;
  isEnPassant: boolean;
} {
  let working = rawSan.trim();

  // Strip optional leading move number prefix (e.g. "12. Nf3" or "12... c5")
  working = working.replace(/^\d+\.(?:\.\.)?\s*/, '');

  // Detect and strip optional en passant annotation
  let isEnPassant = false;
  if (/\s*e\.p\.$/i.test(working)) {
    isEnPassant = true;
    working = working.replace(/\s*e\.p\.$/i, '').trim();
  }

  // Strip trailing commentary glyphs (!, ?, !!, !?, ?!, ??) around check marks
  working = working.replace(/[!?]+$/g, '').trim();

  let isCheckmate = false;
  let isCheck = false;

  if (working.endsWith('#')) {
    isCheckmate = true;
    working = working.slice(0, -1);
  } else if (working.endsWith('++')) {
    isCheck = true;
    working = working.slice(0, -2);
  } else if (working.endsWith('+')) {
    isCheck = true;
    working = working.slice(0, -1);
  }

  // Handle glyphs that appeared immediately before +/# (e.g., "Nf7!+")
  working = working.replace(/[!?]+$/g, '').trim();

  return { core: working, isCheck, isCheckmate, isEnPassant };
}

function formatDisambiguation(
  file: string | undefined,
  rank: string | undefined,
  locale: Locale,
): string {
  if (!file && !rank) return '';
  const es = locale === 'es';
  if (file && rank) {
    return es ? `de ${file}${rank}` : `from ${file}${rank}`;
  }
  if (file) {
    return es ? `de ${file}` : `from ${file}`;
  }
  return es ? `de fila ${rank}` : `from rank ${rank}`;
}

function appendSuffixes(
  basePhrase: string,
  locale: Locale,
  isCheck: boolean,
  isCheckmate: boolean,
  isEnPassant: boolean,
  gameStatus?: SpokenGameStatus,
): string {
  const parts: string[] = [basePhrase];

  if (isEnPassant) {
    parts.push(locale === 'es' ? 'al paso' : 'en passant');
  }

  if (isCheckmate) {
    parts.push(formatGameStatusForSpeech('checkmate', locale));
  } else if (isCheck) {
    parts.push(formatGameStatusForSpeech('check', locale));
  }

  if (gameStatus) {
    const alreadyCovered =
      (gameStatus === 'checkmate' && isCheckmate) ||
      (gameStatus === 'check' && (isCheck || isCheckmate));
    if (!alreadyCovered) {
      parts.push(formatGameStatusForSpeech(gameStatus, locale));
    }
  }

  return parts.join(', ');
}

/**
 * Converts Standard Algebraic Notation (SAN) into crisp, natural spoken chess descriptions
 * in English (`'en'`) or Spanish (`'es'`).
 */
export function formatSanForSpeech(
  san: string,
  locale: Locale,
  opts?: FormatSanSpeechOptions,
): string {
  const trimmed = san.trim();
  if (!trimmed) return '';

  const es = locale === 'es';
  const { core, isCheck, isCheckmate, isEnPassant } = normalizeSanInput(trimmed);
  const resolvedColor = opts?.color ?? opts?.facts?.moverColor;
  const includeSide = Boolean(opts?.includeSide && resolvedColor);

  const effectiveCheckmate = isCheckmate || Boolean(opts?.facts?.isCheckmate);
  const effectiveCheck = !effectiveCheckmate && (isCheck || Boolean(opts?.facts?.isCheck));

  // Castling (supports both letter O and digit 0)
  const normalizedCastle = core.replace(/0/g, 'O').toUpperCase();
  if (normalizedCastle === 'O-O' || normalizedCastle === 'O-O-O') {
    const isQueenside = normalizedCastle === 'O-O-O';
    const castlePhrase = isQueenside
      ? es
        ? 'enroque largo'
        : 'castles queenside'
      : es
        ? 'enroque corto'
        : 'castles kingside';

    const withSide = includeSide && resolvedColor
      ? es
        ? `${SIDE_NAMES.es[resolvedColor]} juegan ${castlePhrase}`
        : `${SIDE_NAMES.en[resolvedColor]} ${castlePhrase}`
      : castlePhrase;

    return appendSuffixes(
      withSide,
      locale,
      effectiveCheck,
      effectiveCheckmate,
      false,
      opts?.gameStatus,
    );
  }

  const match = SAN_MOVE_REGEX.exec(core);
  if (!match) {
    // Graceful fallback for non-standard/unknown notation
    const fallbackCore = includeSide && resolvedColor
      ? es
        ? `${SIDE_NAMES.es[resolvedColor]} juegan ${core || trimmed}`
        : `${SIDE_NAMES.en[resolvedColor]} plays ${core || trimmed}`
      : core || trimmed;

    return appendSuffixes(
      fallbackCore,
      locale,
      effectiveCheck,
      effectiveCheckmate,
      isEnPassant,
      opts?.gameStatus,
    );
  }

  const [, pieceChar, disambigFile, disambigRank, captureFlag, targetSquare, promoChar] = match;
  const isCapture = Boolean(captureFlag);
  const capturedPiece =
    opts?.mentionCapturedPiece && isCapture ? opts.facts?.capturedPiece ?? null : null;

  let movePhrase: string;

  if (pieceChar) {
    // Piece move (K, Q, R, B, N)
    const pieceType = SAN_PIECE_TO_TYPE[pieceChar as SanPieceLetter];
    const pieceName = PIECE_NAMES[locale][pieceType];
    const disambig = formatDisambiguation(disambigFile, disambigRank, locale);
    const subject = disambig ? `${pieceName} ${disambig}` : pieceName;

    if (isCapture) {
      if (capturedPiece) {
        const capturedName = PIECE_NAMES[locale][capturedPiece];
        movePhrase = es
          ? `${subject} por ${capturedName} en ${targetSquare}`
          : `${subject} takes ${capturedName} on ${targetSquare}`;
      } else {
        movePhrase = es
          ? `${subject} por ${targetSquare}`
          : `${subject} takes ${targetSquare}`;
      }
    } else {
      movePhrase = es ? `${subject} a ${targetSquare}` : `${subject} to ${targetSquare}`;
    }
  } else {
    // Pawn move or pawn capture
    if (isCapture) {
      const originFile = disambigFile ?? '';
      if (capturedPiece) {
        const capturedName = PIECE_NAMES[locale][capturedPiece];
        movePhrase = originFile
          ? es
            ? `${originFile} por ${capturedName} en ${targetSquare}`
            : `${originFile} takes ${capturedName} on ${targetSquare}`
          : es
            ? `Peón por ${capturedName} en ${targetSquare}`
            : `Pawn takes ${capturedName} on ${targetSquare}`;
      } else {
        movePhrase = originFile
          ? es
            ? `${originFile} por ${targetSquare}`
            : `${originFile} takes ${targetSquare}`
          : es
            ? `Peón por ${targetSquare}`
            : `Pawn takes ${targetSquare}`;
      }
    } else {
      movePhrase = targetSquare;
    }
  }

  // Promotion clause
  if (promoChar) {
    const promoType = SAN_PIECE_TO_TYPE[promoChar as SanPieceLetter];
    const promoName = PIECE_NAMES[locale][promoType];
    if (isCapture) {
      movePhrase = es
        ? `${movePhrase}, corona a ${promoName}`
        : `${movePhrase}, promotes to ${promoName}`;
    } else {
      movePhrase = es
        ? `${movePhrase} corona a ${promoName}`
        : `${movePhrase} promotes to ${promoName}`;
    }
  }

  const withSide = includeSide && resolvedColor
    ? es
      ? `${SIDE_NAMES.es[resolvedColor]} juegan ${movePhrase}`
      : `${SIDE_NAMES.en[resolvedColor]} plays ${movePhrase}`
    : movePhrase;

  return appendSuffixes(
    withSide,
    locale,
    effectiveCheck,
    effectiveCheckmate,
    isEnPassant,
    opts?.gameStatus,
  );
}

/**
 * Converts an engine evaluation string (e.g. `"+1.4"`, `"-0.8"`, `"0.0"`, `"M3"`, `"-M2"`)
 * into natural spoken English or Spanish.
 */
export function formatEvalForSpeech(scoreDisplay: string, locale: Locale): string {
  const trimmed = scoreDisplay.trim();
  if (!trimmed) return '';

  const es = locale === 'es';

  // Mate scores: M3, +M3, -M2, #3, -#2, M0
  const mateMatch = /^([+-])?[M#](\d+)$/i.exec(trimmed);
  if (mateMatch) {
    const sign = mateMatch[1];
    const moves = parseInt(mateMatch[2], 10);
    if (moves === 0) {
      return es ? 'Jaque mate' : 'Checkmate';
    }
    const side = sign === '-' ? SIDE_NAMES[locale].b : SIDE_NAMES[locale].w;
    return es ? `Mate en ${moves} para ${side}` : `Mate in ${moves} for ${side}`;
  }

  const numeric = Number.parseFloat(trimmed.replace(',', '.'));
  if (!Number.isFinite(numeric)) {
    return trimmed;
  }

  if (Math.abs(numeric) < 0.05) {
    return es ? 'Posición igualada, 0.0' : 'Equal position, 0.0';
  }

  const magnitude = Math.abs(numeric).toFixed(1);
  if (numeric > 0) {
    return es
      ? `Más ${magnitude}, ventaja blanca`
      : `Plus ${magnitude}, White advantage`;
  }
  return es
    ? `Menos ${magnitude}, ventaja negra`
    : `Minus ${magnitude}, Black advantage`;
}

/**
 * Builds a complete blindfold move announcement combining move number, side, spoken SAN,
 * and optional coaching commentary.
 */
export function formatBlindfoldMoveAnnouncement(
  params: BlindfoldMoveAnnouncementParams,
  locale: Locale,
): string {
  const { san, color, moveNumber, coachingText, facts, gameStatus } = params;
  const es = locale === 'es';

  const moveSpoken = formatSanForSpeech(san, locale, {
    color,
    includeSide: true,
    facts,
    gameStatus,
  });

  if (!moveSpoken) return '';

  const prefix =
    Number.isFinite(moveNumber) && moveNumber >= 1
      ? es
        ? `Jugada ${Math.floor(moveNumber)}. `
        : `Move ${Math.floor(moveNumber)}. `
      : '';

  const ensurePeriod = (text: string): string =>
    /[.!?]$/.test(text) ? text : `${text}.`;

  const announcement = ensurePeriod(`${prefix}${moveSpoken}`);
  const cleanCoaching = coachingText?.trim().replace(/\s+/g, ' ');

  if (!cleanCoaching) {
    return announcement;
  }

  return `${announcement} ${cleanCoaching}`;
}
