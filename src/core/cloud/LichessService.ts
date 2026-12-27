import { Chess } from 'chess.js';
import { idbGetCached, idbSetCached } from '../storage/IndexedDbStore';

/**
 * Strictly user-initiated public Lichess CORS API & Syzygy 7-piece tablebase client.
 *
 * Privacy & fairness invariants:
 * - Zero passive/background requests: every function runs only on explicit user action.
 * - Zero PII sent: uses public Lichess read-only endpoints without cookies or credentials.
 * - Serialized 1-at-a-time request queue respecting Lichess API rate limits with 60s 429 backoff.
 * - IndexedDB `apiCache` TTL caching so repeated lookups work offline immediately.
 */

export type StudyGameSource =
  | 'classic'
  | 'lichess-user'
  | 'lichess-broadcast'
  | 'lichess-study'
  | 'pgn-import';

export type GameResultString = '1-0' | '0-1' | '1/2-1/2' | '*';

export interface StudyGameRecord {
  id: string;
  source: StudyGameSource;
  white: string;
  black: string;
  whiteElo?: number;
  blackElo?: number;
  result: GameResultString;
  date: string;
  event: string;
  eco?: string;
  openingName?: string;
  pgn: string;
  movesSan: string[];
  url?: string;
  year?: number;
  noteEn?: string;
  noteEs?: string;
}

export interface NotableLichessPlayer {
  username: string;
  label: string;
  title?: string;
  taglineEn: string;
  taglineEs: string;
}

export interface LichessPlayerSuggestion {
  id: string;
  name: string;
  title?: string;
  patron?: boolean;
  online?: boolean;
}

export interface LichessBroadcastRound {
  id: string;
  name: string;
  slug?: string;
  ongoing?: boolean;
  finished?: boolean;
  startsAt?: number;
  url?: string;
}

export interface LichessBroadcastSummary {
  id: string;
  name: string;
  slug?: string;
  description?: string;
  tier?: number;
  url?: string;
  rounds: LichessBroadcastRound[];
}

export interface TablebaseMove {
  uci: string;
  san: string;
  category: string;
  dtm: number | null;
  dtz: number | null;
  zeroing?: boolean;
  checkmate: boolean;
  stalemate: boolean;
  insufficientMaterial?: boolean;
}

export interface SyzygyTablebaseResult {
  fen: string;
  category: string;
  dtm: number | null;
  dtz: number | null;
  checkmate: boolean;
  stalemate: boolean;
  insufficientMaterial?: boolean;
  moves: TablebaseMove[];
}

export interface FetchLichessGamesOptions {
  max?: number;
  perfType?: string;
  signal?: AbortSignal;
}

export class LichessRateLimitError extends Error {
  readonly retryAfterMs: number;

  constructor(retryAfterMs: number) {
    const secs = Math.max(1, Math.ceil(retryAfterMs / 1000));
    super(`Lichess API rate limit active. Retry in ${secs}s.`);
    this.name = 'LichessRateLimitError';
    this.retryAfterMs = retryAfterMs;
  }
}

export const CURATED_NOTABLE_PLAYERS: readonly NotableLichessPlayer[] = [
  {
    username: 'DrNykterstein',
    label: 'Magnus Carlsen',
    title: 'GM',
    taglineEn: 'World Champion blitz and bullet games',
    taglineEs: 'Partidas blitz y bala del Campeón Mundial',
  },
  {
    username: 'Alireza2003',
    label: 'Alireza Firouzja',
    title: 'GM',
    taglineEn: 'Sharp attacking speed chess',
    taglineEs: 'Ajedrez rápido de ataque agudo',
  },
  {
    username: 'penguingim1',
    label: 'Andrew Tang',
    title: 'GM',
    taglineEn: 'Hyperbullet and rapid tactical intuition',
    taglineEs: 'Intuición táctica en hiperbala y rápidas',
  },
  {
    username: 'DanielNaroditsky',
    label: 'Daniel Naroditsky',
    title: 'GM',
    taglineEn: 'Instructive speedruns and endgame technique',
    taglineEs: 'Técnica instructiva de finales y aperturas',
  },
  {
    username: 'EricRosen',
    label: 'Eric Rosen',
    title: 'IM',
    taglineEn: 'Stafford Gambit traps and creative play',
    taglineEs: 'Trampas del Gambito Stafford y juego creativo',
  },
  {
    username: 'GMWSO',
    label: 'Wesley So',
    title: 'GM',
    taglineEn: 'Classical precision and rock-solid structure',
    taglineEs: 'Precisión clásica y solidez posicional',
  },
  {
    username: 'Fins',
    label: 'John Bartholomew',
    title: 'IM',
    taglineEn: 'Scandinavian Defense and fundamentals',
    taglineEs: 'Defensa Escandinava y fundamentos sólidos',
  },
  {
    username: 'lichess',
    label: 'Lichess Official',
    taglineEn: 'Featured public showcase games',
    taglineEs: 'Partidas públicas destacadas',
  },
] as const;

const LICHESS_BASE = 'https://lichess.org';
const SYZYGY_BASE = 'https://tablebase.lichess.ovh';

const RATE_LIMIT_BACKOFF_MS = 60_000;
const TTL_AUTOCOMPLETE_MS = 10 * 60 * 1000; // 10 min
const TTL_USER_GAMES_MS = 15 * 60 * 1000; // 15 min
const TTL_BROADCASTS_MS = 5 * 60 * 1000; // 5 min
const TTL_BROADCAST_ROUND_MS = 10 * 60 * 1000; // 10 min
const TTL_STUDY_MS = 30 * 60 * 1000; // 30 min
const TTL_SYZYGY_MS = 30 * 24 * 60 * 60 * 1000; // 30 days (mathematical endgame truth)

const USERNAME_RE = /^[A-Za-z0-9_-]{2,30}$/;
const ROUND_ID_RE = /^[A-Za-z0-9]{6,16}$/;
const STUDY_ID_RE = /^[A-Za-z0-9]{8}$/;

let rateLimitedUntilMs = 0;
let queueTail: Promise<void> = Promise.resolve();

export function getLichessRateLimitRemainingMs(): number {
  return Math.max(0, rateLimitedUntilMs - Date.now());
}

/**
 * Resets internal rate-limit state. Intended for unit tests.
 */
export function resetLichessRateLimitForTests(): void {
  rateLimitedUntilMs = 0;
}

/**
 * Serializes all public Lichess HTTP requests one at a time and enforces 60s 429 backoff.
 */
function enqueueLichessRequest<T>(task: () => Promise<T>): Promise<T> {
  const result = queueTail.then(async () => {
    const remaining = getLichessRateLimitRemainingMs();
    if (remaining > 0) {
      throw new LichessRateLimitError(remaining);
    }
    return task();
  });

  // Keep queue chain alive even if a single request fails
  queueTail = result.then(
    () => undefined,
    () => undefined,
  );

  return result;
}

async function fetchLichessSerialized(
  url: string,
  accept: string,
  signal?: AbortSignal,
): Promise<Response> {
  return enqueueLichessRequest(async () => {
    const response = await fetch(url, {
      method: 'GET',
      headers: { Accept: accept },
      credentials: 'omit',
      signal,
    });

    if (response.status === 429) {
      const retryAfterHeader = response.headers.get('Retry-After');
      const parsedSec = retryAfterHeader ? Number.parseInt(retryAfterHeader, 10) : Number.NaN;
      const waitMs =
        Number.isFinite(parsedSec) && parsedSec > 0
          ? Math.max(RATE_LIMIT_BACKOFF_MS, parsedSec * 1000)
          : RATE_LIMIT_BACKOFF_MS;
      rateLimitedUntilMs = Date.now() + waitMs;
      throw new LichessRateLimitError(waitMs);
    }

    if (!response.ok) {
      throw new Error(`Lichess API error: HTTP ${response.status}`);
    }

    return response;
  });
}

function normalizeResult(raw?: string): GameResultString {
  if (raw === '1-0' || raw === '0-1' || raw === '1/2-1/2' || raw === '*') {
    return raw;
  }
  return '*';
}

function parseOptionalInt(raw?: string | number): number | undefined {
  if (typeof raw === 'number' && Number.isFinite(raw)) return Math.round(raw);
  if (typeof raw === 'string') {
    const n = Number.parseInt(raw, 10);
    if (Number.isFinite(n) && n > 0) return n;
  }
  return undefined;
}

function extractYearFromDate(dateStr?: string): number | undefined {
  if (!dateStr) return undefined;
  const match = /^(\d{4})/.exec(dateStr.trim());
  if (!match) return undefined;
  const year = Number.parseInt(match[1], 10);
  return Number.isFinite(year) ? year : undefined;
}

/**
 * Counts total pieces (both colors, including kings) on the board portion of a FEN string.
 */
export function countPiecesInFen(fen: string): number {
  if (typeof fen !== 'string' || fen.trim().length === 0) return 0;
  const placement = fen.trim().split(/\s+/)[0] ?? '';
  let count = 0;
  for (let i = 0; i < placement.length; i++) {
    const ch = placement[i];
    if (
      ch === 'p' ||
      ch === 'n' ||
      ch === 'b' ||
      ch === 'r' ||
      ch === 'q' ||
      ch === 'k' ||
      ch === 'P' ||
      ch === 'N' ||
      ch === 'B' ||
      ch === 'R' ||
      ch === 'Q' ||
      ch === 'K'
    ) {
      count++;
    }
  }
  return count;
}

/**
 * Normalizes a FEN to its first 4 fields (placement, side to move, castling, en passant)
 * for deterministic tablebase cache keys.
 */
export function normalizeTablebaseFen(fen: string): string {
  const parts = fen.trim().split(/\s+/);
  return parts.slice(0, 4).join(' ');
}

/**
 * Extracts an 8-character Lichess Study ID from a raw ID or a Lichess study URL.
 */
export function extractLichessStudyId(studyIdOrUrl: string): string | null {
  const trimmed = studyIdOrUrl.trim();
  if (!trimmed) return null;

  if (STUDY_ID_RE.test(trimmed)) {
    return trimmed;
  }

  const urlMatch = /lichess\.org\/study\/([A-Za-z0-9]{8})(?:[/?#]|$)/i.exec(trimmed);
  if (urlMatch && STUDY_ID_RE.test(urlMatch[1])) {
    return urlMatch[1];
  }

  return null;
}

/**
 * Queries the public Lichess player autocomplete endpoint.
 */
export async function searchLichessPlayers(
  term: string,
  signal?: AbortSignal,
): Promise<LichessPlayerSuggestion[]> {
  const cleanTerm = term.trim();
  if (cleanTerm.length < 2) return [];

  const cacheKey = `lichess:autocomplete:${cleanTerm.toLowerCase()}`;
  const cached = await idbGetCached<LichessPlayerSuggestion[]>(cacheKey, TTL_AUTOCOMPLETE_MS);
  if (cached) return cached;

  const url = `${LICHESS_BASE}/api/player/autocomplete?term=${encodeURIComponent(cleanTerm)}&object=true`;
  const response = await fetchLichessSerialized(url, 'application/json', signal);
  const data = (await response.json()) as unknown;

  const rawList: unknown[] = Array.isArray(data)
    ? data
    : data && typeof data === 'object' && Array.isArray((data as { result?: unknown[] }).result)
      ? (data as { result: unknown[] }).result
      : [];

  const suggestions: LichessPlayerSuggestion[] = [];
  for (const item of rawList) {
    if (typeof item === 'string' && item.trim().length > 0) {
      suggestions.push({ id: item.toLowerCase(), name: item });
    } else if (item && typeof item === 'object') {
      const obj = item as Record<string, unknown>;
      const name = typeof obj.name === 'string' ? obj.name : typeof obj.id === 'string' ? obj.id : '';
      if (!name) continue;
      suggestions.push({
        id: typeof obj.id === 'string' ? obj.id : name.toLowerCase(),
        name,
        title: typeof obj.title === 'string' ? obj.title : undefined,
        patron: typeof obj.patron === 'boolean' ? obj.patron : undefined,
        online: typeof obj.online === 'boolean' ? obj.online : undefined,
      });
    }
  }

  await idbSetCached(cacheKey, suggestions);
  return suggestions;
}

interface RawLichessNdjsonGame {
  id?: string;
  speed?: string;
  perf?: string;
  createdAt?: number;
  status?: string;
  winner?: 'white' | 'black';
  players?: {
    white?: { user?: { name?: string; title?: string }; rating?: number; aiLevel?: number };
    black?: { user?: { name?: string; title?: string }; rating?: number; aiLevel?: number };
  };
  opening?: { eco?: string; name?: string };
  moves?: string;
  pgn?: string;
}

function formatIsoDateFromEpoch(ms?: number): string {
  if (typeof ms !== 'number' || !Number.isFinite(ms)) return '????.??.??';
  const d = new Date(ms);
  const yyyy = d.getUTCFullYear();
  const mm = String(d.getUTCMonth() + 1).padStart(2, '0');
  const dd = String(d.getUTCDate()).padStart(2, '0');
  return `${yyyy}.${mm}.${dd}`;
}

function parseNdjsonGameLine(raw: RawLichessNdjsonGame, idx: number): StudyGameRecord | null {
  const id = typeof raw.id === 'string' && raw.id.length > 0 ? raw.id : `lichess_${idx}`;
  const whiteName =
    raw.players?.white?.user?.name ??
    (raw.players?.white?.aiLevel ? `Stockfish Lv.${raw.players.white.aiLevel}` : 'Anonymous');
  const blackName =
    raw.players?.black?.user?.name ??
    (raw.players?.black?.aiLevel ? `Stockfish Lv.${raw.players.black.aiLevel}` : 'Anonymous');

  let result: GameResultString = '*';
  if (raw.winner === 'white') {
    result = '1-0';
  } else if (raw.winner === 'black') {
    result = '0-1';
  } else if (
    raw.status === 'draw' ||
    raw.status === 'stalemate' ||
    raw.status === 'insufficientMaterial' ||
    raw.status === 'fiftyMove' ||
    raw.status === 'threefold'
  ) {
    result = '1/2-1/2';
  }

  let movesSan: string[] = [];
  if (typeof raw.moves === 'string' && raw.moves.trim().length > 0) {
    const chess = new Chess();
    for (const token of raw.moves.trim().split(/\s+/)) {
      try {
        const moved = chess.move(token);
        if (moved) movesSan.push(moved.san);
      } catch {
        break;
      }
    }
  } else if (typeof raw.pgn === 'string' && raw.pgn.trim().length > 0) {
    const parsed = parseMultiPgn(raw.pgn, 'lichess-user');
    if (parsed.length > 0) {
      movesSan = parsed[0].movesSan;
    }
  }

  const date = formatIsoDateFromEpoch(raw.createdAt);
  const perfLabel = raw.perf ? `${raw.perf.charAt(0).toUpperCase()}${raw.perf.slice(1)}` : 'Standard';
  const event = `Lichess ${perfLabel}`;

  const pgn =
    typeof raw.pgn === 'string' && raw.pgn.trim().length > 0
      ? raw.pgn.trim()
      : buildFallbackPgn({
          event,
          date,
          white: whiteName,
          black: blackName,
          result,
          eco: raw.opening?.eco,
          openingName: raw.opening?.name,
          movesSan,
        });

  return {
    id,
    source: 'lichess-user',
    white: whiteName,
    black: blackName,
    whiteElo: parseOptionalInt(raw.players?.white?.rating),
    blackElo: parseOptionalInt(raw.players?.black?.rating),
    result,
    date,
    year: extractYearFromDate(date),
    event,
    eco: raw.opening?.eco,
    openingName: raw.opening?.name,
    pgn,
    movesSan,
    url: `https://lichess.org/${id}`,
  };
}

/**
 * Fetches recent public games for a Lichess username in NDJSON format.
 */
export async function fetchLichessUserGames(
  username: string,
  opts: FetchLichessGamesOptions = {},
): Promise<StudyGameRecord[]> {
  const cleanUser = username.trim();
  if (!USERNAME_RE.test(cleanUser)) {
    throw new Error('Invalid Lichess username format.');
  }

  const max = Math.max(1, Math.min(50, Math.round(opts.max ?? 25)));
  const perfType = opts.perfType?.trim() || '';
  const cacheKey = `lichess:user-games:${cleanUser.toLowerCase()}:${max}:${perfType}`;
  const cached = await idbGetCached<StudyGameRecord[]>(cacheKey, TTL_USER_GAMES_MS);
  if (cached) return cached;

  const params = new URLSearchParams({
    max: String(max),
    opening: 'true',
    evals: 'true',
    clocks: 'true',
    pgnInJson: 'true',
  });
  if (perfType) {
    params.set('perfType', perfType);
  }

  const url = `${LICHESS_BASE}/api/games/user/${encodeURIComponent(cleanUser)}?${params.toString()}`;
  const response = await fetchLichessSerialized(url, 'application/x-ndjson', opts.signal);
  const text = await response.text();

  const records: StudyGameRecord[] = [];
  const lines = text.split('\n');
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i].trim();
    if (!line) continue;
    try {
      const parsed = JSON.parse(line) as RawLichessNdjsonGame;
      const record = parseNdjsonGameLine(parsed, i);
      if (record && record.movesSan.length > 0) {
        records.push(record);
      }
    } catch {
      // Skip malformed NDJSON lines safely
    }
  }

  await idbSetCached(cacheKey, records);
  return records;
}

interface RawBroadcastEntry {
  tour?: {
    id?: string;
    name?: string;
    slug?: string;
    description?: string;
    tier?: number;
    url?: string;
  };
  rounds?: Array<{
    id?: string;
    name?: string;
    slug?: string;
    ongoing?: boolean;
    finished?: boolean;
    startsAt?: number;
    url?: string;
  }>;
  round?: {
    id?: string;
    name?: string;
    slug?: string;
    ongoing?: boolean;
    finished?: boolean;
    startsAt?: number;
    url?: string;
  };
}

function mapBroadcastEntry(entry: RawBroadcastEntry): LichessBroadcastSummary | null {
  const tour = entry.tour;
  if (!tour?.id || !tour.name) return null;

  const rawRounds = Array.isArray(entry.rounds)
    ? entry.rounds
    : entry.round
      ? [entry.round]
      : [];

  const rounds: LichessBroadcastRound[] = rawRounds
    .filter((r): r is NonNullable<typeof r> & { id: string; name: string } =>
      Boolean(r && typeof r.id === 'string' && typeof r.name === 'string'),
    )
    .map((r) => ({
      id: r.id,
      name: r.name,
      slug: r.slug,
      ongoing: r.ongoing,
      finished: r.finished,
      startsAt: r.startsAt,
      url: r.url,
    }));

  return {
    id: tour.id,
    name: tour.name,
    slug: tour.slug,
    description: tour.description,
    tier: tour.tier,
    url: tour.url ?? `${LICHESS_BASE}/broadcast/${tour.slug ?? 'tournament'}/${tour.id}`,
    rounds,
  };
}

/**
 * Fetches featured/top public tournament broadcasts from Lichess.
 */
export async function fetchLichessBroadcasts(
  signal?: AbortSignal,
): Promise<LichessBroadcastSummary[]> {
  const cacheKey = 'lichess:broadcasts:top';
  const cached = await idbGetCached<LichessBroadcastSummary[]>(cacheKey, TTL_BROADCASTS_MS);
  if (cached) return cached;

  const url = `${LICHESS_BASE}/api/broadcast/top`;
  const response = await fetchLichessSerialized(url, 'application/json', signal);
  const data = (await response.json()) as {
    active?: RawBroadcastEntry[];
    upcoming?: RawBroadcastEntry[];
    past?: { currentPageResults?: RawBroadcastEntry[] } | RawBroadcastEntry[];
  };

  const combined: RawBroadcastEntry[] = [
    ...(Array.isArray(data.active) ? data.active : []),
    ...(Array.isArray(data.upcoming) ? data.upcoming : []),
    ...(Array.isArray(data.past)
      ? data.past
      : Array.isArray(data.past?.currentPageResults)
        ? data.past.currentPageResults
        : []),
  ];

  const seen = new Set<string>();
  const broadcasts: LichessBroadcastSummary[] = [];
  for (const item of combined) {
    const mapped = mapBroadcastEntry(item);
    if (mapped && !seen.has(mapped.id)) {
      seen.add(mapped.id);
      broadcasts.push(mapped);
    }
  }

  await idbSetCached(cacheKey, broadcasts);
  return broadcasts;
}

/**
 * Fetches and parses all games in a public Lichess Broadcast round PGN.
 */
export async function fetchBroadcastRoundPgn(
  roundId: string,
  signal?: AbortSignal,
): Promise<StudyGameRecord[]> {
  const cleanId = roundId.trim();
  if (!ROUND_ID_RE.test(cleanId)) {
    throw new Error('Invalid Lichess broadcast round ID.');
  }

  const cacheKey = `lichess:broadcast-round:${cleanId}`;
  const cached = await idbGetCached<StudyGameRecord[]>(cacheKey, TTL_BROADCAST_ROUND_MS);
  if (cached) return cached;

  const url = `${LICHESS_BASE}/api/broadcast/round/${encodeURIComponent(cleanId)}.pgn`;
  const response = await fetchLichessSerialized(url, 'application/x-chess-pgn', signal);
  const pgnText = await response.text();
  const games = parseMultiPgn(pgnText, 'lichess-broadcast');

  await idbSetCached(cacheKey, games);
  return games;
}

/**
 * Fetches and parses all chapters of a public Lichess Study PGN.
 */
export async function fetchLichessStudyPgn(
  studyIdOrUrl: string,
  signal?: AbortSignal,
): Promise<StudyGameRecord[]> {
  const studyId = extractLichessStudyId(studyIdOrUrl);
  if (!studyId) {
    throw new Error('Invalid Lichess study ID or URL.');
  }

  const cacheKey = `lichess:study:${studyId}`;
  const cached = await idbGetCached<StudyGameRecord[]>(cacheKey, TTL_STUDY_MS);
  if (cached) return cached;

  const url = `${LICHESS_BASE}/api/study/${encodeURIComponent(studyId)}.pgn`;
  const response = await fetchLichessSerialized(url, 'application/x-chess-pgn', signal);
  const pgnText = await response.text();
  const games = parseMultiPgn(pgnText, 'lichess-study').map((g) => ({
    ...g,
    url: g.url ?? `${LICHESS_BASE}/study/${studyId}`,
  }));

  await idbSetCached(cacheKey, games);
  return games;
}

interface RawSyzygyResponse {
  category?: string;
  dtm?: number | null;
  dtz?: number | null;
  checkmate?: boolean;
  stalemate?: boolean;
  insufficient_material?: boolean;
  moves?: Array<{
    uci?: string;
    san?: string;
    category?: string;
    dtm?: number | null;
    dtz?: number | null;
    zeroing?: boolean;
    checkmate?: boolean;
    stalemate?: boolean;
    insufficient_material?: boolean;
  }>;
}

/**
 * Queries the public Lichess Syzygy 7-piece endgame tablebase.
 *
 * Strictly gated to positions with <= 7 pieces (returns `null` immediately without
 * any network call when pieceCount > 7 or < 2). Fails gracefully offline by returning `null`.
 */
export async function querySyzygyTablebase(
  fen: string,
  signal?: AbortSignal,
): Promise<SyzygyTablebaseResult | null> {
  const pieceCount = countPiecesInFen(fen);
  if (pieceCount > 7 || pieceCount < 2) {
    return null;
  }

  const normalized = normalizeTablebaseFen(fen);
  const cacheKey = `syzygy:std:${normalized}`;
  const cached = await idbGetCached<SyzygyTablebaseResult>(cacheKey, TTL_SYZYGY_MS);
  if (cached) {
    return cached;
  }

  try {
    const url = `${SYZYGY_BASE}/standard?fen=${encodeURIComponent(fen.trim())}`;
    const response = await fetchLichessSerialized(url, 'application/json', signal);
    const raw = (await response.json()) as RawSyzygyResponse;
    if (!raw || typeof raw.category !== 'string') {
      return null;
    }

    const moves: TablebaseMove[] = Array.isArray(raw.moves)
      ? raw.moves
          .filter((m): m is NonNullable<typeof m> & { uci: string; san: string } =>
            Boolean(m && typeof m.uci === 'string' && typeof m.san === 'string'),
          )
          .map((m) => ({
            uci: m.uci,
            san: m.san,
            category: typeof m.category === 'string' ? m.category : 'unknown',
            dtm: typeof m.dtm === 'number' ? m.dtm : null,
            dtz: typeof m.dtz === 'number' ? m.dtz : null,
            zeroing: typeof m.zeroing === 'boolean' ? m.zeroing : undefined,
            checkmate: Boolean(m.checkmate),
            stalemate: Boolean(m.stalemate),
            insufficientMaterial:
              typeof m.insufficient_material === 'boolean' ? m.insufficient_material : undefined,
          }))
      : [];

    const result: SyzygyTablebaseResult = {
      fen: normalized,
      category: raw.category,
      dtm: typeof raw.dtm === 'number' ? raw.dtm : null,
      dtz: typeof raw.dtz === 'number' ? raw.dtz : null,
      checkmate: Boolean(raw.checkmate),
      stalemate: Boolean(raw.stalemate),
      insufficientMaterial:
        typeof raw.insufficient_material === 'boolean' ? raw.insufficient_material : undefined,
      moves,
    };

    await idbSetCached(cacheKey, result);
    return result;
  } catch {
    // Graceful offline / rate-limit / network failure fallback
    return null;
  }
}

// ============================================================================
// Pure-TS Multi-Game PGN Parser (comments, NAGs, nested variations, chess.js validation)
// ============================================================================

const HEADER_TAG_RE = /^\[([A-Za-z0-9_]+)\s+"((?:\\.|[^"\\])*)"\]\s*$/;
const MOVE_NUMBER_RE = /^\d+\.(\.\.)?$|^\.\.\.$/;
const NAG_RE = /^\$\d+$/;
const RESULT_TOKENS = new Set<string>(['1-0', '0-1', '1/2-1/2', '*']);

function unescapePgnHeaderValue(raw: string): string {
  return raw.replace(/\\"/g, '"').replace(/\\\\/g, '\\').trim();
}

/**
 * Strips `{...}` brace comments, `;...` line comments, and arbitrarily nested `(...)`
 * Recursive Annotation Variations (RAV) from PGN movetext cleanly.
 */
function stripPgnAnnotations(movetext: string): string {
  const out: string[] = [];
  let braceDepth = 0;
  let parenDepth = 0;
  let inLineComment = false;

  for (let i = 0; i < movetext.length; i++) {
    const ch = movetext[i];

    if (inLineComment) {
      if (ch === '\n') {
        inLineComment = false;
        out.push(' ');
      }
      continue;
    }

    if (braceDepth > 0) {
      if (ch === '}') {
        braceDepth--;
        if (braceDepth === 0) out.push(' ');
      }
      continue;
    }

    if (ch === '{') {
      braceDepth++;
      out.push(' ');
      continue;
    }

    if (ch === ';') {
      inLineComment = true;
      out.push(' ');
      continue;
    }

    if (ch === '(') {
      parenDepth++;
      out.push(' ');
      continue;
    }

    if (ch === ')') {
      if (parenDepth > 0) parenDepth--;
      out.push(' ');
      continue;
    }

    if (parenDepth === 0) {
      out.push(ch);
    }
  }

  return out.join('');
}

/**
 * Splits a multi-game PGN text into raw game chunks while respecting `{...}` comments.
 */
function splitPgnIntoBlocks(pgnText: string): string[] {
  const normalized = pgnText.replace(/\r\n?/g, '\n');
  const lines = normalized.split('\n');
  const blocks: string[] = [];
  let current: string[] = [];
  let hasMovetext = false;
  let braceDepth = 0;

  for (const line of lines) {
    const trimmed = line.trim();
    const isHeaderLine = braceDepth === 0 && HEADER_TAG_RE.test(trimmed);

    if (isHeaderLine && hasMovetext && current.length > 0) {
      blocks.push(current.join('\n').trim());
      current = [];
      hasMovetext = false;
    }

    current.push(line);

    if (!isHeaderLine && trimmed.length > 0) {
      hasMovetext = true;
    }

    // Track brace depth so `[Tag "Val"]` inside a multi-line comment does not split games
    for (let i = 0; i < line.length; i++) {
      const ch = line[i];
      if (ch === '{') braceDepth++;
      else if (ch === '}' && braceDepth > 0) braceDepth--;
    }
  }

  const tail = current.join('\n').trim();
  if (tail.length > 0) {
    blocks.push(tail);
  }

  return blocks;
}

function buildFallbackPgn(meta: {
  event: string;
  date: string;
  white: string;
  black: string;
  result: GameResultString;
  eco?: string;
  openingName?: string;
  fen?: string;
  movesSan: string[];
}): string {
  const headers = [
    `[Event "${meta.event.replace(/"/g, '\\"')}"]`,
    `[Date "${meta.date}"]`,
    `[White "${meta.white.replace(/"/g, '\\"')}"]`,
    `[Black "${meta.black.replace(/"/g, '\\"')}"]`,
    `[Result "${meta.result}"]`,
  ];
  if (meta.eco) headers.push(`[ECO "${meta.eco}"]`);
  if (meta.openingName) headers.push(`[Opening "${meta.openingName.replace(/"/g, '\\"')}"]`);
  if (meta.fen) {
    headers.push('[SetUp "1"]');
    headers.push(`[FEN "${meta.fen}"]`);
  }

  const moveParts: string[] = [];
  for (let i = 0; i < meta.movesSan.length; i++) {
    if (i % 2 === 0) {
      moveParts.push(`${Math.floor(i / 2) + 1}. ${meta.movesSan[i]}`);
    } else {
      moveParts.push(meta.movesSan[i]);
    }
  }
  moveParts.push(meta.result);
  return `${headers.join('\n')}\n\n${moveParts.join(' ')}`;
}

function cleanSanToken(rawToken: string): string {
  let token = rawToken.trim();
  // Strip leading move number prefix stuck directly to a move (e.g., "1.e4" or "12...Nf6")
  token = token.replace(/^\d+\.(?:\.\.)?/, '').replace(/^\.\.\./, '');
  // Strip trailing PGN annotation glyphs (!, ?, !!, ??, !?, ?!)
  token = token.replace(/[!?]+$/g, '');
  // Normalize zero-castling notation to standard letter O
  if (token === '0-0-0' || token === '0-0-0+' || token === '0-0-0#') {
    token = token.replace('0-0-0', 'O-O-O');
  } else if (token === '0-0' || token === '0-0+' || token === '0-0#') {
    token = token.replace('0-0', 'O-O');
  }
  return token;
}

/**
 * Robust pure-TypeScript multi-game PGN parser supporting file drops, comments `{...}`,
 * NAGs (`$1`), nested variations `(...)`, custom `[FEN]`, and strict `chess.js` validation.
 */
export function parseMultiPgn(
  pgnText: string,
  source: StudyGameSource = 'pgn-import',
): StudyGameRecord[] {
  if (typeof pgnText !== 'string' || pgnText.trim().length === 0) {
    return [];
  }

  const blocks = splitPgnIntoBlocks(pgnText);
  const records: StudyGameRecord[] = [];

  for (let blockIdx = 0; blockIdx < blocks.length; blockIdx++) {
    const block = blocks[blockIdx];
    const lines = block.split('\n');
    const headers: Record<string, string> = {};
    const movetextLines: string[] = [];
    let parsingHeaders = true;

    for (const line of lines) {
      const trimmed = line.trim();
      if (parsingHeaders) {
        const match = HEADER_TAG_RE.exec(trimmed);
        if (match) {
          headers[match[1]] = unescapePgnHeaderValue(match[2]);
          continue;
        }
        if (trimmed.length === 0) {
          continue;
        }
        parsingHeaders = false;
      }
      movetextLines.push(line);
    }

    const customFen = headers.FEN;
    let chess: Chess;
    try {
      chess = customFen ? new Chess(customFen) : new Chess();
    } catch {
      continue;
    }

    const cleanedMovetext = stripPgnAnnotations(movetextLines.join('\n'));
    const rawTokens = cleanedMovetext.split(/\s+/).filter(Boolean);
    const movesSan: string[] = [];
    let detectedResult: GameResultString | undefined;

    for (const rawToken of rawTokens) {
      if (RESULT_TOKENS.has(rawToken)) {
        detectedResult = normalizeResult(rawToken);
        break;
      }
      if (MOVE_NUMBER_RE.test(rawToken) || NAG_RE.test(rawToken)) {
        continue;
      }

      const san = cleanSanToken(rawToken);
      if (!san || RESULT_TOKENS.has(san)) {
        if (RESULT_TOKENS.has(san)) detectedResult = normalizeResult(san);
        continue;
      }

      try {
        const moved = chess.move(san);
        if (moved) {
          movesSan.push(moved.san);
        } else {
          break;
        }
      } catch {
        break;
      }
    }

    if (movesSan.length === 0 && !customFen) {
      continue;
    }

    const white = headers.White || 'White';
    const black = headers.Black || 'Black';
    const event = headers.Event || 'Imported Game';
    const date = headers.Date || headers.UTCDate || '????.??.??';
    const result = normalizeResult(headers.Result ?? detectedResult);
    const eco = headers.ECO || undefined;
    const openingName = headers.Opening || headers.Variation || undefined;
    const siteUrl =
      headers.Site && /^https?:\/\//i.test(headers.Site)
        ? headers.Site
        : headers.Link && /^https?:\/\//i.test(headers.Link)
          ? headers.Link
          : undefined;

    const idBase = headers.Site?.match(/lichess\.org\/([A-Za-z0-9]{8})/)?.[1];
    const id = idBase ?? `${source}_${blockIdx + 1}`;

    records.push({
      id,
      source,
      white,
      black,
      whiteElo: parseOptionalInt(headers.WhiteElo),
      blackElo: parseOptionalInt(headers.BlackElo),
      result,
      date,
      year: extractYearFromDate(date),
      event,
      eco,
      openingName,
      pgn: block.trim(),
      movesSan,
      url: siteUrl,
    });
  }

  return records;
}
