import React, { useEffect, useId, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  ChessRules,
  coordsToSquare,
  squareToCoords,
  type LegalMoveInfo,
} from '../core/chess/ChessRules';
import { getFogLegalMoves, parseFogFen } from '../core/chess/FogOfWar';
import { PIECE_SVGS } from '../core/chess/pieces';
import {
  getPseudoLegalPremoveTargets,
  needsPremovePromotion,
  type PremoveSpec,
} from '../core/chess/premove';
import { t } from '../core/i18n/translations';
import type {
  BoardArrow,
  BoardThemeId,
  Locale,
  PieceColor,
  PromotionPiece,
  SquareBadge,
} from '../core/storage/types';

export interface ChessBoardProps {
  fen: string;
  orientation?: PieceColor;
  interactive?: boolean;
  allowedColor?: PieceColor | 'both';
  premoveEnabled?: boolean;
  premoveColor?: PieceColor;
  premove?: PremoveSpec | null;
  onPremoveChange?: (premove: PremoveSpec | null) => void;
  boardTheme?: BoardThemeId;
  showCoordinates?: boolean;
  lastMove?: { from: string; to: string } | null;
  arrows?: BoardArrow[];
  badge?: SquareBadge | null;
  hintSquare?: string | null;
  /** Optional visible square set for Fog of War; squares not in set receive `.eq-square--fog`. */
  fogVisibleSquares?: ReadonlySet<string> | null;
  locale?: Locale;
  onMove: (from: string, to: string, promotion?: PromotionPiece) => void;
}

interface PendingPromotion {
  from: string;
  to: string;
  color: PieceColor;
}

interface DragState {
  pointerId: number;
  pointerType: string;
  from: string;
  piece: string;
  startX: number;
  startY: number;
  x: number;
  y: number;
  offsetX: number;
  offsetY: number;
  squareSize: number;
  moved: boolean;
  hoverSquare: string | null;
}

const DRAG_THRESHOLD_PX = 6;
const SYNTHETIC_CLICK_GUARD_MS = 350;

const PIECE_NAMES: Record<Locale, Record<string, string>> = {
  en: {
    P: 'Pawn',
    N: 'Knight',
    B: 'Bishop',
    R: 'Rook',
    Q: 'Queen',
    K: 'King',
  },
  es: {
    P: 'Peón',
    N: 'Caballo',
    B: 'Alfil',
    R: 'Torre',
    Q: 'Dama',
    K: 'Rey',
  },
};

function describePiece(piece: string, locale: Locale): string {
  const isWhite = piece[0] === 'w';
  const pieceName = PIECE_NAMES[locale][piece[1]] || piece;
  if (locale === 'es') {
    const isFem = piece[1] === 'R' || piece[1] === 'Q';
    const colorWord = isWhite ? (isFem ? 'blanca' : 'blanco') : isFem ? 'negra' : 'negro';
    return `${pieceName} ${colorWord}`;
  }
  return `${isWhite ? 'White' : 'Black'} ${pieceName}`;
}

/**
 * Pro Interactive Chessboard:
 * - Click-to-move, keyboard roving-tabindex navigation, and pointer Drag-and-Drop (mouse + touch)
 * - Touch-lifted ghost piece & drop-target highlight so fingers never occlude the destination square
 * - Accessible Pawn Promotion Dialog (Q/R/B/N) with Escape handling & Queen auto-focus
 * - Orientation flipping (White or Black on bottom)
 * - SVG Coach/Stockfish arrows & move quality badges (!!, !, ?, ??)
 */
export const ChessBoard: React.FC<ChessBoardProps> = ({
  fen,
  orientation = 'w',
  interactive = true,
  allowedColor = 'both',
  premoveEnabled = false,
  premoveColor,
  premove = null,
  onPremoveChange,
  boardTheme = 'forest',
  showCoordinates = true,
  lastMove = null,
  arrows = [],
  badge = null,
  hintSquare = null,
  fogVisibleSquares = null,
  locale = 'en',
  onMove,
}) => {
  const es = locale === 'es';
  const boardId = useId().replace(/:/g, '');
  const promoTitleId = `${boardId}-promo-title`;

  const boardRef = useRef<HTMLDivElement | null>(null);
  const squareRefs = useRef<Record<string, HTMLButtonElement | null>>({});
  const promoQueenRef = useRef<HTMLButtonElement | null>(null);
  const suppressClickRef = useRef<boolean>(false);
  const suppressClickUntilRef = useRef<number>(0);

  const [trackedFen, setTrackedFen] = useState<string>(fen);
  const [selectedSquare, setSelectedSquare] = useState<string | null>(null);
  const [pendingPromo, setPendingPromo] = useState<PendingPromotion | null>(null);
  const [drag, setDrag] = useState<DragState | null>(null);
  const [focusedSquare, setFocusedSquare] = useState<string>(
    orientation === 'w' ? 'e2' : 'e7',
  );
  const [actionAnnouncement, setActionAnnouncement] = useState<string>('');

  // Reset transient interaction state synchronously whenever the FEN changes.
  // Parent owns `premove` execution/clearing so queued premoves are preserved here.
  if (trackedFen !== fen) {
    setTrackedFen(fen);
    setSelectedSquare(null);
    setPendingPromo(null);
    setDrag(null);
    setActionAnnouncement('');
  }

  const isFogMode = fogVisibleSquares != null;
  const fogParsed = useMemo(
    () => (isFogMode ? parseFogFen(fen) : null),
    [fen, isFogMode],
  );
  const rules = useMemo(
    () => (isFogMode ? null : new ChessRules(fen)),
    [fen, isFogMode],
  );
  const matrix = useMemo<(string | null)[][]>(() => {
    if (isFogMode) {
      if (!fogParsed) {
        return Array.from({ length: 8 }, () => Array<string | null>(8).fill(null));
      }
      return fogParsed.board.map((row) =>
        row.map((cell) => (cell ? `${cell.color}${cell.type.toUpperCase()}` : null)),
      );
    }
    return rules ? rules.getBoardMatrix() : [];
  }, [isFogMode, fogParsed, rules]);

  const turn: PieceColor = isFogMode ? (fogParsed?.turn ?? 'w') : (rules?.turn() ?? 'w');
  const inCheck = isFogMode ? false : Boolean(rules?.inCheck());
  const kingInCheckSq = useMemo(
    () => (!isFogMode && inCheck && rules ? rules.findKingSquare(turn) : null),
    [isFogMode, inCheck, rules, turn],
  );

  const getPieceAtSquare = (sq: string): string | null => {
    if (!isFogMode && rules) return rules.getPieceAt(sq);
    const { row, col } = squareToCoords(sq);
    return matrix[row]?.[col] ?? null;
  };

  const getLegalMovesFrom = (sq: string): LegalMoveInfo[] => {
    if (!isFogMode && rules) return rules.getLegalMoves(sq);
    return getFogLegalMoves(fen, sq).map((m) => ({
      from: m.from,
      to: m.to,
      san: m.uci,
      uci: m.uci,
      promotion: m.promotion,
      isEnPassant: false,
      isCastle: false,
    }));
  };

  const checkAnnouncement = inCheck
    ? (() => {
        const sideLabel =
          turn === 'w' ? (es ? 'Blancas' : 'White') : es ? 'Negras' : 'Black';
        return es ? `${sideLabel} en jaque.` : `${sideLabel} is in check.`;
      })()
    : '';
  const liveAnnouncement = actionAnnouncement || checkAnnouncement;

  const canInteractWithTurn =
    interactive && (allowedColor === 'both' || allowedColor === turn);
  const canPremove = !interactive && Boolean(premoveEnabled && premoveColor);

  // Accessible promotion picker: auto-focus Queen & allow Escape to cancel.
  useEffect(() => {
    if (!pendingPromo) return;
    const raf = window.requestAnimationFrame(() => {
      promoQueenRef.current?.focus();
    });

    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        e.stopPropagation();
        const originSq = pendingPromo.from;
        setPendingPromo(null);
        setActionAnnouncement(es ? 'Coronación cancelada.' : 'Promotion cancelled.');
        window.requestAnimationFrame(() => {
          squareRefs.current[originSq]?.focus();
        });
      }
    };

    window.addEventListener('keydown', onKeyDown);
    return () => {
      window.cancelAnimationFrame(raf);
      window.removeEventListener('keydown', onKeyDown);
    };
  }, [pendingPromo, es]);

  // Allow Escape anywhere to cancel a queued premove.
  useEffect(() => {
    if (!premove || pendingPromo) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        setSelectedSquare(null);
        onPremoveChange?.(null);
        setActionAnnouncement(es ? 'Pre-jugada cancelada.' : 'Premove cancelled.');
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [premove, pendingPromo, onPremoveChange, es]);

  const legalFromSelected = useMemo<LegalMoveInfo[]>(() => {
    if (!selectedSquare || !canInteractWithTurn) return [];
    if (!isFogMode && rules) return rules.getLegalMoves(selectedSquare);
    return getFogLegalMoves(fen, selectedSquare).map((m) => ({
      from: m.from,
      to: m.to,
      san: m.uci,
      uci: m.uci,
      promotion: m.promotion,
      isEnPassant: false,
      isCastle: false,
    }));
  }, [selectedSquare, canInteractWithTurn, isFogMode, rules, fen]);

  const legalTargetsMap = useMemo(() => {
    const map = new Map<string, LegalMoveInfo>();
    for (const m of legalFromSelected) {
      map.set(m.to, m);
    }
    return map;
  }, [legalFromSelected]);

  const premoveTargetsSet = useMemo<Set<string>>(() => {
    if (!selectedSquare || !canPremove || !premoveColor) return new Set();
    return new Set(getPseudoLegalPremoveTargets(fen, selectedSquare, premoveColor));
  }, [selectedSquare, canPremove, premoveColor, fen]);

  const clearQueuedPremove = () => {
    if (!premove) return;
    onPremoveChange?.(null);
    setActionAnnouncement(es ? 'Pre-jugada cancelada.' : 'Premove cancelled.');
  };

  const attemptMove = (from: string, to: string): boolean => {
    if (!canInteractWithTurn) return false;
    const moves = getLegalMovesFrom(from);
    const matches = moves.filter((m) => m.to === to);
    if (matches.length === 0) return false;

    if (matches.some((m) => Boolean(m.promotion))) {
      setPendingPromo({ from, to, color: turn });
      setSelectedSquare(null);
      setActionAnnouncement(
        es
          ? `Selecciona pieza para coronar en ${to}.`
          : `Choose a piece to promote on ${to}.`,
      );
      return true;
    }

    const movingPiece = getPieceAtSquare(from);
    setSelectedSquare(null);
    setFocusedSquare(to);
    setActionAnnouncement(
      movingPiece
        ? es
          ? `${describePiece(movingPiece, locale)} de ${from} a ${to}.`
          : `Moved ${describePiece(movingPiece, locale)} from ${from} to ${to}.`
        : `${from} to ${to}.`,
    );
    onMove(from, to);
    return true;
  };

  const attemptPremove = (from: string, to: string): boolean => {
    if (!canPremove || !premoveColor) return false;
    const targets = getPseudoLegalPremoveTargets(fen, from, premoveColor);
    if (!targets.includes(to)) return false;

    const isPromo = needsPremovePromotion(fen, from, to, premoveColor);
    const spec: PremoveSpec = isPromo ? { from, to, promotion: 'q' } : { from, to };
    const movingPiece = getPieceAtSquare(from);
    setSelectedSquare(null);
    setFocusedSquare(to);
    setActionAnnouncement(
      movingPiece
        ? es
          ? `Pre-jugada en cola: ${describePiece(movingPiece, locale)} de ${from} a ${to}.`
          : `Premove queued: ${describePiece(movingPiece, locale)} from ${from} to ${to}.`
        : `${from} to ${to}.`,
    );
    onPremoveChange?.(spec);
    return true;
  };

  const handleSquareClick = (
    e: React.MouseEvent<HTMLButtonElement>,
    sq: string,
  ) => {
    if (suppressClickRef.current) {
      suppressClickRef.current = false;
      if (e.timeStamp < suppressClickUntilRef.current) {
        return;
      }
    }

    setFocusedSquare(sq);

    if (canInteractWithTurn) {
      if (selectedSquare) {
        if (selectedSquare === sq) {
          setSelectedSquare(null);
          setActionAnnouncement(es ? 'Selección cancelada.' : 'Selection cleared.');
          return;
        }
        if (attemptMove(selectedSquare, sq)) {
          return;
        }
      }

      const piece = getPieceAtSquare(sq);
      if (piece && piece[0] === turn) {
        const legalCount = getLegalMovesFrom(sq).length;
        setSelectedSquare(sq);
        setActionAnnouncement(
          es
            ? `${describePiece(piece, locale)} en ${sq} seleccionado, ${legalCount} jugadas legales.`
            : `Selected ${describePiece(piece, locale)} on ${sq}, ${legalCount} legal ${legalCount === 1 ? 'move' : 'moves'}.`,
        );
      } else {
        setSelectedSquare(null);
      }
      return;
    }

    if (canPremove && premoveColor) {
      if (selectedSquare) {
        if (selectedSquare === sq) {
          setSelectedSquare(null);
          setActionAnnouncement(es ? 'Selección cancelada.' : 'Selection cleared.');
          return;
        }
        if (attemptPremove(selectedSquare, sq)) {
          return;
        }
      }

      const piece = getPieceAtSquare(sq);
      if (piece && piece[0] === premoveColor) {
        const targetCount = getPseudoLegalPremoveTargets(fen, sq, premoveColor).length;
        setSelectedSquare(sq);
        setActionAnnouncement(
          es
            ? `${describePiece(piece, locale)} en ${sq} seleccionado para pre-jugada, ${targetCount} destinos.`
            : `Selected ${describePiece(piece, locale)} on ${sq} for premove, ${targetCount} targets.`,
        );
      } else {
        setSelectedSquare(null);
        clearQueuedPremove();
      }
      return;
    }

    if (premove) {
      clearQueuedPremove();
    }
  };

  const squareFromClientPoint = (clientX: number, clientY: number): string | null => {
    const el = boardRef.current;
    if (!el) return null;
    const rect = el.getBoundingClientRect();
    if (
      clientX < rect.left ||
      clientX > rect.right ||
      clientY < rect.top ||
      clientY > rect.bottom
    ) {
      return null;
    }
    const visCol = Math.min(
      7,
      Math.max(0, Math.floor(((clientX - rect.left) / rect.width) * 8)),
    );
    const visRow = Math.min(
      7,
      Math.max(0, Math.floor(((clientY - rect.top) / rect.height) * 8)),
    );
    const row = orientation === 'w' ? visRow : 7 - visRow;
    const col = orientation === 'w' ? visCol : 7 - visCol;
    return coordsToSquare(row, col);
  };

  const handlePointerDown = (
    e: React.PointerEvent<HTMLButtonElement>,
    sq: string,
    piece: string | null,
  ) => {
    if (!e.isPrimary) return;
    if (e.button !== 0 && e.pointerType === 'mouse') return;

    const canDragTurn = Boolean(canInteractWithTurn && piece && piece[0] === turn);
    const canDragPremove = Boolean(
      canPremove && premoveColor && piece && piece[0] === premoveColor,
    );
    if (!piece || (!canDragTurn && !canDragPremove)) return;

    const sqRect = e.currentTarget.getBoundingClientRect();
    const squareSize = Math.max(32, Math.round(sqRect.width));
    const offsetX = e.clientX - (sqRect.left + sqRect.width / 2);
    const offsetY = e.clientY - (sqRect.top + sqRect.height / 2);

    setDrag({
      pointerId: e.pointerId,
      pointerType: e.pointerType,
      from: sq,
      piece,
      startX: e.clientX,
      startY: e.clientY,
      x: e.clientX,
      y: e.clientY,
      offsetX,
      offsetY,
      squareSize,
      moved: false,
      hoverSquare: sq,
    });

    try {
      e.currentTarget.setPointerCapture(e.pointerId);
    } catch {
      // Ignore synthetic events where pointer capture is unavailable.
    }
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!drag || !e.isPrimary || e.pointerId !== drag.pointerId) return;

    const dist = Math.hypot(e.clientX - drag.startX, e.clientY - drag.startY);
    const hasMoved = drag.moved || dist > DRAG_THRESHOLD_PX;
    if (hasMoved && selectedSquare !== drag.from) {
      setSelectedSquare(drag.from);
    }

    const pieceCenterX = e.clientX - drag.offsetX;
    const pieceCenterY = e.clientY - drag.offsetY;
    const hoverSquare = hasMoved
      ? squareFromClientPoint(pieceCenterX, pieceCenterY)
      : drag.from;

    setDrag((prev) =>
      prev
        ? {
            ...prev,
            x: e.clientX,
            y: e.clientY,
            moved: hasMoved,
            hoverSquare,
          }
        : null,
    );
  };

  const handlePointerUp = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!drag || !e.isPrimary || e.pointerId !== drag.pointerId) return;

    const pieceCenterX = e.clientX - drag.offsetX;
    const pieceCenterY = e.clientY - drag.offsetY;
    const targetSq = squareFromClientPoint(pieceCenterX, pieceCenterY);
    const wasDragged = drag.moved;
    const fromSq = drag.from;
    setDrag(null);

    if (wasDragged) {
      suppressClickRef.current = true;
      suppressClickUntilRef.current = e.timeStamp + SYNTHETIC_CLICK_GUARD_MS;
      if (canInteractWithTurn) {
        if (targetSq && targetSq !== fromSq) {
          attemptMove(fromSq, targetSq);
        }
      } else if (canPremove) {
        if (targetSq && targetSq !== fromSq) {
          if (!attemptPremove(fromSq, targetSq)) {
            setSelectedSquare(null);
            clearQueuedPremove();
          }
        } else {
          setSelectedSquare(null);
          clearQueuedPremove();
        }
      }
    }
  };

  const handleContextMenu = (e: React.MouseEvent<HTMLDivElement>) => {
    if (premove || (canPremove && selectedSquare)) {
      e.preventDefault();
      setSelectedSquare(null);
      clearQueuedPremove();
    }
  };

  const handleSquareKeyDown = (
    e: React.KeyboardEvent<HTMLButtonElement>,
    row: number,
    col: number,
  ) => {
    if (pendingPromo) return;

    if (e.key === 'Escape') {
      if (selectedSquare || premove) {
        e.preventDefault();
        setSelectedSquare(null);
        if (premove) {
          clearQueuedPremove();
        } else {
          setActionAnnouncement(es ? 'Selección cancelada.' : 'Selection cleared.');
        }
      }
      return;
    }

    const visRow = orientation === 'w' ? row : 7 - row;
    const visCol = orientation === 'w' ? col : 7 - col;
    let nextVisRow = visRow;
    let nextVisCol = visCol;

    switch (e.key) {
      case 'ArrowUp':
        nextVisRow = Math.max(0, visRow - 1);
        break;
      case 'ArrowDown':
        nextVisRow = Math.min(7, visRow + 1);
        break;
      case 'ArrowLeft':
        nextVisCol = Math.max(0, visCol - 1);
        break;
      case 'ArrowRight':
        nextVisCol = Math.min(7, visCol + 1);
        break;
      case 'Home':
        nextVisCol = 0;
        if (e.ctrlKey) nextVisRow = 0;
        break;
      case 'End':
        nextVisCol = 7;
        if (e.ctrlKey) nextVisRow = 7;
        break;
      default:
        return;
    }

    e.preventDefault();
    const nextRow = orientation === 'w' ? nextVisRow : 7 - nextVisRow;
    const nextCol = orientation === 'w' ? nextVisCol : 7 - nextVisCol;
    const nextSq = coordsToSquare(nextRow, nextCol);
    setFocusedSquare(nextSq);
    squareRefs.current[nextSq]?.focus();
  };

  // Visual row/col ordering respecting orientation
  const visualRows =
    orientation === 'w' ? [0, 1, 2, 3, 4, 5, 6, 7] : [7, 6, 5, 4, 3, 2, 1, 0];
  const visualCols =
    orientation === 'w' ? [0, 1, 2, 3, 4, 5, 6, 7] : [7, 6, 5, 4, 3, 2, 1, 0];

  const arrowCoords = (sq: string) => {
    const { row, col } = squareToCoords(sq);
    const visRow = orientation === 'w' ? row : 7 - row;
    const visCol = orientation === 'w' ? col : 7 - col;
    return { x: visCol * 100 + 50, y: visRow * 100 + 50 };
  };

  const ghostLeft = drag ? drag.x - drag.offsetX : 0;
  const ghostTop = drag ? drag.y - drag.offsetY : 0;
  const isBoardBlindfold = Boolean(
    drag && boardRef.current?.closest('.eq-board--blindfold'),
  );

  return (
    <div
      ref={boardRef}
      className={`eq-board-frame board-theme-${boardTheme}`}
      onPointerMove={handlePointerMove}
      onPointerUp={handlePointerUp}
      onPointerCancel={() => setDrag(null)}
      onContextMenu={handleContextMenu}
    >
      <div
        className="eq-board-grid"
        role="grid"
        aria-label={es ? 'Tablero de ajedrez interactivo' : 'Interactive chessboard'}
      >
        {visualRows.map((row, vRowIdx) =>
          visualCols.map((col, vColIdx) => {
            const sq = coordsToSquare(row, col);
            const isLight = (row + col) % 2 === 0;
            const piece = matrix[row][col];
            const isLast =
              lastMove && (lastMove.from === sq || lastMove.to === sq);
            const isSelected = selectedSquare === sq;
            const isPremoveSq = Boolean(
              premove && (premove.from === sq || premove.to === sq),
            );
            const isHint = hintSquare === sq;
            const isCheck = kingInCheckSq === sq;
            const legalMove = legalTargetsMap.get(sq);
            const isPremoveTarget = !legalMove && premoveTargetsSet.has(sq);
            const isDraggingFromHere = drag?.moved && drag.from === sq;
            const isDragHover =
              Boolean(drag?.moved) && drag?.hoverSquare === sq && drag?.from !== sq;
            const isFogged = Boolean(fogVisibleSquares && !fogVisibleSquares.has(sq));

            const classes = [
              'eq-sq',
              isLight ? 'eq-sq--light' : 'eq-sq--dark',
              isLast ? 'eq-sq--last' : '',
              isSelected ? 'eq-sq--selected' : '',
              isPremoveSq ? 'eq-square--premove' : '',
              isHint ? 'eq-sq--hint' : '',
              isDragHover ? 'eq-sq--drag-over' : '',
              isCheck ? 'eq-sq--check' : '',
              isFogged ? 'eq-square--fog' : '',
            ]
              .filter(Boolean)
              .join(' ');

            const labelParts: string[] = [
              sq,
              isFogged
                ? t(locale, 'fogHiddenSquare')
                : piece
                  ? describePiece(piece, locale)
                  : es
                    ? 'vacía'
                    : 'empty',
            ];
            if (isSelected) {
              labelParts.push(es ? 'seleccionada' : 'selected');
            }
            if (isPremoveSq) {
              labelParts.push(es ? 'pre-jugada en cola' : 'queued premove');
            }
            if (legalMove) {
              labelParts.push(
                piece || legalMove.isEnPassant
                  ? es
                    ? 'captura legal'
                    : 'legal capture target'
                  : es
                    ? 'jugada legal'
                    : 'legal move target',
              );
            } else if (isPremoveTarget) {
              labelParts.push(es ? 'destino de pre-jugada' : 'premove target');
            }
            if (isCheck) {
              labelParts.push(es ? 'en jaque' : 'in check');
            }

            return (
              <button
                key={sq}
                ref={(el) => {
                  squareRefs.current[sq] = el;
                }}
                type="button"
                role="gridcell"
                tabIndex={focusedSquare === sq ? 0 : -1}
                data-square={sq}
                className={classes}
                style={
                  isPremoveSq
                    ? {
                        boxShadow:
                          'inset 0 0 0 3px var(--accent-coral), inset 0 0 0 999px var(--bg-coral-subtle)',
                      }
                    : undefined
                }
                aria-label={labelParts.join(', ')}
                aria-pressed={isSelected || undefined}
                onFocus={() => setFocusedSquare(sq)}
                onKeyDown={(e) => handleSquareKeyDown(e, row, col)}
                onClick={(e) => handleSquareClick(e, sq)}
                onPointerDown={(e) => handlePointerDown(e, sq, piece)}
              >
                {showCoordinates && vColIdx === 0 && (
                  <span className="eq-sq-coord-rank" aria-hidden="true">
                    {8 - row}
                  </span>
                )}
                {showCoordinates && vRowIdx === 7 && (
                  <span className="eq-sq-coord-file" aria-hidden="true">
                    {'abcdefgh'[col]}
                  </span>
                )}

                {piece && PIECE_SVGS[piece] && !isDraggingFromHere && (
                  <span
                    aria-hidden="true"
                    style={{
                      width: '100%',
                      height: '100%',
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'center',
                      pointerEvents: 'none',
                    }}
                    dangerouslySetInnerHTML={{ __html: PIECE_SVGS[piece] }}
                  />
                )}

                {legalMove &&
                  (piece || legalMove.isEnPassant ? (
                    <div className="eq-capture-ring" aria-hidden="true" />
                  ) : (
                    <div className="eq-move-dot" aria-hidden="true" />
                  ))}

                {isPremoveTarget &&
                  (piece && premoveColor && piece[0] !== premoveColor ? (
                    <div className="eq-capture-ring" aria-hidden="true" />
                  ) : (
                    <div className="eq-move-dot" aria-hidden="true" />
                  ))}

                {badge && badge.square === sq && (
                  <div
                    className="eq-move-badge eq-animate-pop"
                    style={{ backgroundColor: badge.color }}
                    aria-hidden="true"
                  >
                    {badge.symbol}
                  </div>
                )}
              </button>
            );
          }),
        )}
      </div>

      {/* Screen-reader live region for board actions */}
      <div className="eq-sr-only" role="status" aria-live="polite" aria-atomic="true">
        {liveAnnouncement}
      </div>

      {/* SVG Arrow Overlay */}
      {arrows.length > 0 && (
        <svg viewBox="0 0 800 800" className="eq-board-svg-overlay" aria-hidden="true">
          <defs>
            {arrows.map((arr, idx) => (
              <marker
                key={`head-${idx}`}
                id={`eq-arrow-head-${boardId}-${idx}`}
                markerWidth="4"
                markerHeight="4"
                refX="2.2"
                refY="2"
                orient="auto"
              >
                <polygon
                  points="0 0, 4 2, 0 4"
                  fill={arr.color || '#2f855a'}
                />
              </marker>
            ))}
          </defs>
          {arrows.map((arr, idx) => {
            const p1 = arrowCoords(arr.from);
            const p2 = arrowCoords(arr.to);
            const dx = p2.x - p1.x;
            const dy = p2.y - p1.y;
            const len = Math.hypot(dx, dy);
            const trim = 22;
            const tx = len > trim ? p2.x - (dx / len) * trim : p2.x;
            const ty = len > trim ? p2.y - (dy / len) * trim : p2.y;
            return (
              <line
                key={`line-${idx}`}
                x1={p1.x}
                y1={p1.y}
                x2={tx}
                y2={ty}
                stroke={arr.color || '#2f855a'}
                strokeWidth="15"
                strokeLinecap="round"
                opacity="0.82"
                markerEnd={`url(#eq-arrow-head-${boardId}-${idx})`}
              />
            );
          })}
        </svg>
      )}

      {/* Dragging Ghost Piece (portaled to body so ancestor transforms never offset position:fixed) */}
      {drag && drag.moved && PIECE_SVGS[drag.piece] && (() => {
        const ghostNode = (
          <div
            className={`eq-drag-ghost ${drag.pointerType === 'touch' ? 'eq-drag-ghost--touch' : ''} ${isBoardBlindfold ? 'eq-drag-ghost--blindfold' : ''}`}
            style={{
              left: ghostLeft,
              top: ghostTop,
              width: drag.squareSize,
              height: drag.squareSize,
            }}
            aria-hidden="true"
            dangerouslySetInnerHTML={{ __html: PIECE_SVGS[drag.piece] }}
          />
        );
        return typeof document !== 'undefined'
          ? createPortal(ghostNode, document.body)
          : ghostNode;
      })()}

      {/* Accessible Pawn Promotion Picker Overlay */}
      {pendingPromo && (
        <div
          style={{
            position: 'absolute',
            inset: 0,
            background: 'rgba(22, 41, 33, 0.72)',
            backdropFilter: 'blur(4px)',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            zIndex: 30,
            padding: 16,
          }}
          onClick={() => setPendingPromo(null)}
        >
          <div
            role="dialog"
            aria-modal="true"
            aria-labelledby={promoTitleId}
            className="eq-card eq-animate-pop"
            style={{ padding: 16, maxWidth: 300, width: '100%' }}
            onClick={(e) => e.stopPropagation()}
          >
            <div
              id={promoTitleId}
              className="eq-display-kicker"
              style={{ textAlign: 'center', marginBottom: 12 }}
            >
              {es ? 'Coronar peón' : 'Promote pawn'}
            </div>
            <div
              style={{
                display: 'grid',
                gridTemplateColumns: 'repeat(4, 1fr)',
                gap: 8,
              }}
            >
              {(['q', 'r', 'b', 'n'] as PromotionPiece[]).map((p) => {
                const upper = p.toUpperCase();
                const key = `${pendingPromo.color}${upper}`;
                const fullName = PIECE_NAMES[locale][upper] || upper;
                return (
                  <button
                    key={p}
                    ref={p === 'q' ? promoQueenRef : undefined}
                    type="button"
                    aria-label={
                      es ? `Coronar a ${fullName}` : `Promote to ${fullName}`
                    }
                    className="eq-card eq-card--interactive"
                    style={{
                      padding: 6,
                      aspectRatio: '1 / 1',
                      minHeight: 48,
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'center',
                    }}
                    onClick={() => {
                      const promo = pendingPromo;
                      setPendingPromo(null);
                      setFocusedSquare(promo.to);
                      setActionAnnouncement(
                        es
                          ? `Peón coronado a ${fullName} en ${promo.to}.`
                          : `Promoted pawn to ${fullName} on ${promo.to}.`,
                      );
                      onMove(promo.from, promo.to, p);
                    }}
                    dangerouslySetInnerHTML={{ __html: PIECE_SVGS[key] }}
                  />
                );
              })}
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
