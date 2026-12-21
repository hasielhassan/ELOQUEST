import React, { useMemo, useRef, useState } from 'react';
import {
  ChessRules,
  coordsToSquare,
  squareToCoords,
  type LegalMoveInfo,
} from '../core/chess/ChessRules';
import { PIECE_SVGS } from '../core/chess/pieces';
import type {
  BoardArrow,
  BoardThemeId,
  PieceColor,
  PromotionPiece,
  SquareBadge,
} from '../core/storage/types';

interface ChessBoardProps {
  fen: string;
  orientation?: PieceColor;
  interactive?: boolean;
  allowedColor?: PieceColor | 'both';
  boardTheme?: BoardThemeId;
  showCoordinates?: boolean;
  lastMove?: { from: string; to: string } | null;
  arrows?: BoardArrow[];
  badge?: SquareBadge | null;
  hintSquare?: string | null;
  onMove: (from: string, to: string, promotion?: PromotionPiece) => void;
}

interface PendingPromotion {
  from: string;
  to: string;
  color: PieceColor;
}

interface DragState {
  from: string;
  piece: string;
  x: number;
  y: number;
  moved: boolean;
}

/**
 * Pro Interactive Chessboard:
 * - Click-to-move AND silky pointer Drag-and-Drop (mouse + touch)
 * - Full Pawn Promotion Picker (Q/R/B/N)
 * - Orientation flipping (White or Black on bottom)
 * - SVG Coach/Stockfish arrows & move quality badges (!!, !, ?, ??)
 */
export const ChessBoard: React.FC<ChessBoardProps> = ({
  fen,
  orientation = 'w',
  interactive = true,
  allowedColor = 'both',
  boardTheme = 'forest',
  showCoordinates = true,
  lastMove = null,
  arrows = [],
  badge = null,
  hintSquare = null,
  onMove,
}) => {
  const boardRef = useRef<HTMLDivElement | null>(null);
  const suppressNextClickRef = useRef<boolean>(false);
  const [selectedSquare, setSelectedSquare] = useState<string | null>(null);
  const [pendingPromo, setPendingPromo] = useState<PendingPromotion | null>(null);
  const [drag, setDrag] = useState<DragState | null>(null);

  const rules = useMemo(() => new ChessRules(fen), [fen]);
  const matrix = useMemo(() => rules.getBoardMatrix(), [rules]);
  const turn = rules.turn();
  const kingInCheckSq = useMemo(
    () => (rules.inCheck() ? rules.findKingSquare(turn) : null),
    [rules, turn],
  );

  const canInteractWithTurn =
    interactive && (allowedColor === 'both' || allowedColor === turn);

  const legalFromSelected = useMemo<LegalMoveInfo[]>(() => {
    if (!selectedSquare || !canInteractWithTurn) return [];
    return rules.getLegalMoves(selectedSquare);
  }, [selectedSquare, canInteractWithTurn, rules]);

  const legalTargetsMap = useMemo(() => {
    const map = new Map<string, LegalMoveInfo>();
    for (const m of legalFromSelected) {
      map.set(m.to, m);
    }
    return map;
  }, [legalFromSelected]);

  const attemptMove = (from: string, to: string): boolean => {
    if (!canInteractWithTurn) return false;
    const moves = rules.getLegalMoves(from);
    const matches = moves.filter((m) => m.to === to);
    if (matches.length === 0) return false;

    if (matches.some((m) => Boolean(m.promotion))) {
      setPendingPromo({ from, to, color: turn });
      setSelectedSquare(null);
      return true;
    }

    setSelectedSquare(null);
    onMove(from, to);
    return true;
  };

  const handleSquareClick = (sq: string) => {
    if (suppressNextClickRef.current) {
      suppressNextClickRef.current = false;
      return;
    }
    if (!canInteractWithTurn) return;

    if (selectedSquare) {
      if (selectedSquare === sq) {
        setSelectedSquare(null);
        return;
      }
      if (attemptMove(selectedSquare, sq)) {
        return;
      }
    }

    const piece = rules.getPieceAt(sq);
    if (piece && piece[0] === turn) {
      setSelectedSquare(sq);
    } else {
      setSelectedSquare(null);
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
    const visCol = Math.min(7, Math.max(0, Math.floor(((clientX - rect.left) / rect.width) * 8)));
    const visRow = Math.min(7, Math.max(0, Math.floor(((clientY - rect.top) / rect.height) * 8)));
    const row = orientation === 'w' ? visRow : 7 - visRow;
    const col = orientation === 'w' ? visCol : 7 - visCol;
    return coordsToSquare(row, col);
  };

  const handlePointerDown = (
    e: React.PointerEvent<HTMLDivElement>,
    sq: string,
    piece: string | null,
  ) => {
    if (!canInteractWithTurn || !piece || piece[0] !== turn) return;
    if (e.button !== 0 && e.pointerType === 'mouse') return;

    setDrag({
      from: sq,
      piece,
      x: e.clientX,
      y: e.clientY,
      moved: false,
    });
    (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!drag) return;
    const dx = Math.abs(e.clientX - drag.x);
    const dy = Math.abs(e.clientY - drag.y);
    const hasMoved = drag.moved || dx > 6 || dy > 6;
    if (hasMoved && selectedSquare !== drag.from) {
      setSelectedSquare(drag.from);
    }
    setDrag((prev) =>
      prev
        ? {
            ...prev,
            x: e.clientX,
            y: e.clientY,
            moved: hasMoved,
          }
        : null,
    );
  };

  const handlePointerUp = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!drag) return;
    const targetSq = squareFromClientPoint(e.clientX, e.clientY);
    const wasDragged = drag.moved;
    const fromSq = drag.from;
    setDrag(null);

    if (wasDragged) {
      suppressNextClickRef.current = true;
      setTimeout(() => {
        suppressNextClickRef.current = false;
      }, 60);
      if (targetSq && targetSq !== fromSq) {
        attemptMove(fromSq, targetSq);
      }
    }
  };

  // Visual row/col ordering respecting orientation
  const visualRows = orientation === 'w' ? [0, 1, 2, 3, 4, 5, 6, 7] : [7, 6, 5, 4, 3, 2, 1, 0];
  const visualCols = orientation === 'w' ? [0, 1, 2, 3, 4, 5, 6, 7] : [7, 6, 5, 4, 3, 2, 1, 0];

  const arrowCoords = (sq: string) => {
    const { row, col } = squareToCoords(sq);
    const visRow = orientation === 'w' ? row : 7 - row;
    const visCol = orientation === 'w' ? col : 7 - col;
    return { x: visCol * 100 + 50, y: visRow * 100 + 50 };
  };

  return (
    <div
      ref={boardRef}
      className={`eq-board-frame board-theme-${boardTheme}`}
      onPointerMove={handlePointerMove}
      onPointerUp={handlePointerUp}
      onPointerCancel={() => setDrag(null)}
      aria-label="Interactive chessboard"
    >
      <div className="eq-board-grid">
        {visualRows.map((row, vRowIdx) =>
          visualCols.map((col, vColIdx) => {
            const sq = coordsToSquare(row, col);
            const isLight = (row + col) % 2 === 0;
            const piece = matrix[row][col];
            const isLast =
              lastMove && (lastMove.from === sq || lastMove.to === sq);
            const isSelected = selectedSquare === sq;
            const isHint = hintSquare === sq;
            const isCheck = kingInCheckSq === sq;
            const legalMove = legalTargetsMap.get(sq);
            const isDraggingFromHere = drag?.moved && drag.from === sq;

            const classes = [
              'eq-sq',
              isLight ? 'eq-sq--light' : 'eq-sq--dark',
              isLast ? 'eq-sq--last' : '',
              isSelected ? 'eq-sq--selected' : '',
              isHint ? 'eq-sq--hint' : '',
              isCheck ? 'eq-sq--check' : '',
            ]
              .filter(Boolean)
              .join(' ');

            return (
              <div
                key={sq}
                data-square={sq}
                className={classes}
                onClick={() => handleSquareClick(sq)}
                onPointerDown={(e) => handlePointerDown(e, sq, piece)}
              >
                {showCoordinates && vColIdx === 0 && (
                  <span className="eq-sq-coord-rank">{8 - row}</span>
                )}
                {showCoordinates && vRowIdx === 7 && (
                  <span className="eq-sq-coord-file">{'abcdefgh'[col]}</span>
                )}

                {piece && PIECE_SVGS[piece] && !isDraggingFromHere && (
                  <span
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
                    <div className="eq-capture-ring" />
                  ) : (
                    <div className="eq-move-dot" />
                  ))}

                {badge && badge.square === sq && (
                  <div
                    className="eq-move-badge eq-animate-pop"
                    style={{ backgroundColor: badge.color }}
                  >
                    {badge.symbol}
                  </div>
                )}
              </div>
            );
          }),
        )}
      </div>

      {/* SVG Arrow Overlay */}
      {arrows.length > 0 && (
        <svg viewBox="0 0 800 800" className="eq-board-svg-overlay">
          <defs>
            {arrows.map((arr, idx) => (
              <marker
                key={`head-${idx}`}
                id={`eq-arrow-head-${idx}`}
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
                markerEnd={`url(#eq-arrow-head-${idx})`}
              />
            );
          })}
        </svg>
      )}

      {/* Dragging Ghost Piece */}
      {drag && drag.moved && PIECE_SVGS[drag.piece] && (
        <div
          className="eq-drag-ghost"
          style={{ left: drag.x, top: drag.y }}
          dangerouslySetInnerHTML={{ __html: PIECE_SVGS[drag.piece] }}
        />
      )}

      {/* Pawn Promotion Picker Overlay */}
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
            className="eq-card eq-animate-pop"
            style={{ padding: 16, maxWidth: 290, width: '100%' }}
            onClick={(e) => e.stopPropagation()}
          >
            <div
              className="eq-display-kicker"
              style={{ textAlign: 'center', marginBottom: 12 }}
            >
              Promote Pawn
            </div>
            <div
              style={{
                display: 'grid',
                gridTemplateColumns: 'repeat(4, 1fr)',
                gap: 8,
              }}
            >
              {(['q', 'r', 'b', 'n'] as PromotionPiece[]).map((p) => {
                const key = `${pendingPromo.color}${p.toUpperCase()}`;
                return (
                  <button
                    key={p}
                    type="button"
                    aria-label={`Promote to ${p.toUpperCase()}`}
                    className="eq-card eq-card--interactive"
                    style={{
                      padding: 6,
                      aspectRatio: '1 / 1',
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'center',
                    }}
                    onClick={() => {
                      const promo = pendingPromo;
                      setPendingPromo(null);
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
