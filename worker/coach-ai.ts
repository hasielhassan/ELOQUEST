/**
 * Strictly Capped Opt-In Cloudflare Workers AI Post-Game Coach Summary Endpoint.
 *
 * - Authenticated cloud players ONLY.
 * - Enforces per-user daily cap (`3/day`) AND global daily cap (`250/day`) in D1 (`ai_daily_usage`)
 *   to stay safely inside Cloudflare Workers AI Free Tier (10,000 neurons/day).
 * - Accepts ONLY structured post-game summary facts (never raw FENs, raw PGNs, or user PII).
 * - Degrades gracefully when `env.AI` is unbound (self-hosted or offline local `wrangler dev`).
 */

import type { Locale } from '../src/core/storage/types';

export const MAX_AI_SUMMARIES_PER_USER_PER_DAY = 3;
export const MAX_GLOBAL_AI_SUMMARIES_PER_DAY = 250;
export const WORKERS_AI_MODEL = '@cf/meta/llama-3.2-3b-instruct';

const MAX_COACH_JSON_BYTES = 8_192;
const textDecoder = new TextDecoder();

export interface CoachSummaryAuthPlayer {
  id: string;
}

export interface CoachTurningPointInput {
  moveNumber?: number;
  san?: string;
  swingCp?: number;
  note?: string;
}

export interface ValidatedCoachSummaryFacts {
  openingName: string;
  whiteAccuracy: number;
  blackAccuracy: number;
  blunders: number;
  mistakes: number;
  brilliants: number;
  turningPoints: string[];
  result: string;
  locale: Locale;
}

export function getUtcDayKey(nowMs: number = Date.now()): string {
  return new Date(nowMs).toISOString().slice(0, 10);
}

function noStoreJson(data: unknown, status = 200): Response {
  return new Response(JSON.stringify(data), {
    status,
    headers: {
      'Content-Type': 'application/json; charset=utf-8',
      'Cache-Control': 'no-store',
    },
  });
}

function sanitizeShortText(value: unknown, maxLen: number): string {
  if (typeof value !== 'string') return '';
  return value
    .replace(/[\r\n\t]+/g, ' ')
    .replace(/[^\p{L}\p{N}\s.,:;!?+\-/#()'"]/gu, '')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, maxLen);
}

function looksLikeFen(text: string): boolean {
  return /(?:[prnbqkPRNBQK1-8]{1,8}\/){7}[prnbqkPRNBQK1-8]{1,8}/.test(text);
}

function clampNumber(value: unknown, min: number, max: number, fallback: number): number {
  const num = Number(value);
  if (!Number.isFinite(num)) return fallback;
  return Math.max(min, Math.min(max, num));
}

function validateCoachFacts(
  body: Record<string, unknown>,
): { ok: true; facts: ValidatedCoachSummaryFacts } | { ok: false; error: string } {
  // Explicitly reject raw board positions or PII keys
  const forbiddenKeys = ['fen', 'pgn', 'email', 'realName', 'displayName', 'userName', 'ip'];
  for (const key of forbiddenKeys) {
    if (key in body && body[key] !== undefined) {
      return {
        ok: false,
        error: `Field "${key}" is not accepted. Send only structured post-game summary facts.`,
      };
    }
  }

  const openingName =
    sanitizeShortText(body.openingName, 80) || 'Standard Opening';
  if (looksLikeFen(openingName)) {
    return { ok: false, error: 'Raw FEN strings are not accepted.' };
  }

  const whiteAccuracy = Math.round(clampNumber(body.whiteAccuracy, 0, 100, 0) * 10) / 10;
  const blackAccuracy = Math.round(clampNumber(body.blackAccuracy, 0, 100, 0) * 10) / 10;
  const blunders = Math.round(clampNumber(body.blunders, 0, 200, 0));
  const mistakes = Math.round(clampNumber(body.mistakes, 0, 200, 0));
  const brilliants = Math.round(clampNumber(body.brilliants, 0, 50, 0));

  const rawResult = typeof body.result === 'string' ? body.result.trim().toLowerCase() : '';
  const allowedResults = new Set(['white', 'black', 'draw', '1-0', '0-1', '1/2-1/2', 'completed']);
  const result = allowedResults.has(rawResult) ? rawResult : 'completed';

  const locale: Locale = body.locale === 'es' ? 'es' : 'en';

  const turningPoints: string[] = [];
  if (Array.isArray(body.turningPoints)) {
    for (const item of body.turningPoints.slice(0, 8)) {
      if (typeof item === 'number' && Number.isFinite(item) && item >= 1 && item <= 600) {
        const ply = Math.round(item);
        const moveNum = Math.ceil(ply / 2);
        const side = ply % 2 === 1 ? 'White' : 'Black';
        turningPoints.push(`Move ${moveNum} (${side}, ply ${ply})`);
      } else if (typeof item === 'string') {
        const clean = sanitizeShortText(item, 90);
        if (clean && !looksLikeFen(clean)) {
          turningPoints.push(clean);
        }
      } else if (item && typeof item === 'object') {
        const tp = item as CoachTurningPointInput;
        const moveNum =
          typeof tp.moveNumber === 'number' && Number.isFinite(tp.moveNumber)
            ? Math.max(1, Math.min(300, Math.round(tp.moveNumber)))
            : null;
        const san = sanitizeShortText(tp.san, 12);
        const swingCp =
          typeof tp.swingCp === 'number' && Number.isFinite(tp.swingCp)
            ? Math.max(-2000, Math.min(2000, Math.round(tp.swingCp)))
            : null;
        const note = sanitizeShortText(tp.note, 64);
        if (looksLikeFen(note)) continue;

        const parts: string[] = [];
        if (moveNum !== null) parts.push(`Move ${moveNum}`);
        if (san) parts.push(san);
        if (swingCp !== null) parts.push(`${swingCp > 0 ? '+' : ''}${swingCp}cp`);
        if (note) parts.push(note);
        if (parts.length > 0) {
          turningPoints.push(parts.join(' '));
        }
      }
    }
  }

  return {
    ok: true,
    facts: {
      openingName,
      whiteAccuracy,
      blackAccuracy,
      blunders,
      mistakes,
      brilliants,
      turningPoints,
      result,
      locale,
    },
  };
}

async function readCoachJsonBody(
  request: Request,
): Promise<
  | { ok: true; data: Record<string, unknown> }
  | { ok: false; status: number; error: string }
> {
  const contentType = request.headers.get('Content-Type')?.toLowerCase() ?? '';
  if (!contentType.includes('application/json')) {
    return { ok: false, status: 415, error: 'Content-Type must be application/json.' };
  }

  const contentLengthHeader = request.headers.get('Content-Length');
  if (contentLengthHeader !== null) {
    const declaredBytes = Number(contentLengthHeader);
    if (Number.isFinite(declaredBytes) && declaredBytes > MAX_COACH_JSON_BYTES) {
      return { ok: false, status: 413, error: 'Request payload too large.' };
    }
  }

  if (!request.body) {
    return { ok: false, status: 400, error: 'Missing JSON body.' };
  }

  const reader = request.body.getReader();
  const chunks: Uint8Array[] = [];
  let totalBytes = 0;

  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      if (value) {
        totalBytes += value.byteLength;
        if (totalBytes > MAX_COACH_JSON_BYTES) {
          await reader.cancel().catch(() => {});
          return { ok: false, status: 413, error: 'Request payload too large.' };
        }
        chunks.push(value);
      }
    }
  } catch {
    return { ok: false, status: 400, error: 'Failed to read request body.' };
  }

  const combined = new Uint8Array(totalBytes);
  let offset = 0;
  for (const chunk of chunks) {
    combined.set(chunk, offset);
    offset += chunk.byteLength;
  }

  try {
    const parsed: unknown = JSON.parse(textDecoder.decode(combined));
    if (parsed === null || typeof parsed !== 'object' || Array.isArray(parsed)) {
      return { ok: false, status: 400, error: 'Invalid JSON body.' };
    }
    return { ok: true, data: parsed as Record<string, unknown> };
  } catch {
    return { ok: false, status: 400, error: 'Invalid JSON body.' };
  }
}

function extractAiText(rawOutput: unknown): string | null {
  if (typeof rawOutput === 'string') {
    const trimmed = rawOutput.trim();
    return trimmed.length > 0 ? trimmed : null;
  }
  if (rawOutput && typeof rawOutput === 'object') {
    const obj = rawOutput as {
      response?: unknown;
      choices?: Array<{ message?: { content?: unknown } }>;
    };
    if (typeof obj.response === 'string' && obj.response.trim().length > 0) {
      return obj.response.trim();
    }
    const choiceContent = obj.choices?.[0]?.message?.content;
    if (typeof choiceContent === 'string' && choiceContent.trim().length > 0) {
      return choiceContent.trim();
    }
  }
  return null;
}

/**
 * Handles `POST /api/coach/summary`.
 */
export async function handleCoachSummaryRequest(
  request: Request,
  env: Env,
  player: CoachSummaryAuthPlayer | null,
): Promise<Response> {
  if (!player) {
    return noStoreJson(
      { error: 'Authentication required for cloud coach summaries.' },
      401,
    );
  }

  const parsed = await readCoachJsonBody(request);
  if (!parsed.ok) {
    return noStoreJson({ error: parsed.error }, parsed.status);
  }

  const validation = validateCoachFacts(parsed.data);
  if (!validation.ok) {
    return noStoreJson({ error: validation.error }, 400);
  }

  // Degrade gracefully when Workers AI binding is not configured (local dev / self-hosted)
  if (!env.AI || typeof env.AI.run !== 'function') {
    return noStoreJson(
      {
        available: false,
        reason: 'ai_binding_not_configured',
        remainingToday: 0,
      },
      200,
    );
  }

  const dayUtc = getUtcDayKey();

  const [userUsageRow, globalUsageRow] = await Promise.all([
    env.DB.prepare(
      'SELECT summary_count FROM ai_daily_usage WHERE player_id = ? AND day_utc = ? LIMIT 1',
    )
      .bind(player.id, dayUtc)
      .first<{ summary_count: number }>(),
    env.DB.prepare(
      'SELECT COALESCE(SUM(summary_count), 0) AS total FROM ai_daily_usage WHERE day_utc = ?',
    )
      .bind(dayUtc)
      .first<{ total: number }>(),
  ]);

  const currentUserCount = userUsageRow?.summary_count ?? 0;
  const currentGlobalCount = globalUsageRow?.total ?? 0;

  if (currentUserCount >= MAX_AI_SUMMARIES_PER_USER_PER_DAY) {
    return noStoreJson(
      {
        available: false,
        reason: 'user_daily_limit_reached',
        remainingToday: 0,
        limitPerDay: MAX_AI_SUMMARIES_PER_USER_PER_DAY,
      },
      429,
    );
  }

  if (currentGlobalCount >= MAX_GLOBAL_AI_SUMMARIES_PER_DAY) {
    return noStoreJson(
      {
        available: false,
        reason: 'global_daily_limit_reached',
        remainingToday: 0,
      },
      429,
    );
  }

  // Reserve quota atomically before invoking inference to prevent race-condition bypasses
  const reserveRes = await env.DB.prepare(
    `INSERT INTO ai_daily_usage (player_id, day_utc, summary_count)
     VALUES (?, ?, 1)
     ON CONFLICT(player_id, day_utc) DO UPDATE SET
       summary_count = summary_count + 1
     WHERE summary_count < ?`,
  )
    .bind(player.id, dayUtc, MAX_AI_SUMMARIES_PER_USER_PER_DAY)
    .run();

  if ((reserveRes.meta.changes ?? 0) === 0) {
    return noStoreJson(
      {
        available: false,
        reason: 'user_daily_limit_reached',
        remainingToday: 0,
        limitPerDay: MAX_AI_SUMMARIES_PER_USER_PER_DAY,
      },
      429,
    );
  }

  const remainingToday = Math.max(
    0,
    MAX_AI_SUMMARIES_PER_USER_PER_DAY - (currentUserCount + 1),
  );
  const { facts } = validation;

  const systemPrompt =
    facts.locale === 'es'
      ? 'Eres un entrenador de ajedrez conciso y constructivo. Redacta un resumen posterior a la partida de 3 a 4 frases en español basado únicamente en los datos proporcionados: destaca una fortaleza, el punto de inflexión clave y un hábito práctico para la próxima partida. No inventes jugadas que no estén en los datos.'
      : 'You are a concise, encouraging chess coach. Write a 3 to 4 sentence post-game summary in English grounded strictly in the provided facts: highlight one strength, the key turning point, and one actionable habit for the next game. Do not invent moves not present in the facts.';

  const turningPointsText =
    facts.turningPoints.length > 0 ? facts.turningPoints.join('; ') : 'None recorded';

  const userPrompt = [
    `Opening: ${facts.openingName}`,
    `Result: ${facts.result}`,
    `White accuracy: ${facts.whiteAccuracy}% | Black accuracy: ${facts.blackAccuracy}%`,
    `Blunders: ${facts.blunders}, Mistakes: ${facts.mistakes}, Brilliant moves: ${facts.brilliants}`,
    `Key turning points: ${turningPointsText}`,
  ].join('\n');

  try {
    const rawOutput = await env.AI.run(WORKERS_AI_MODEL, {
      messages: [
        { role: 'system', content: systemPrompt },
        { role: 'user', content: userPrompt },
      ],
      max_tokens: 220,
      temperature: 0.4,
    });

    const summary = extractAiText(rawOutput);
    if (!summary) {
      return noStoreJson(
        {
          available: false,
          reason: 'empty_ai_response',
          remainingToday,
        },
        502,
      );
    }

    return noStoreJson({
      available: true,
      summary,
      model: WORKERS_AI_MODEL,
      remainingToday,
      limitPerDay: MAX_AI_SUMMARIES_PER_USER_PER_DAY,
    });
  } catch (err) {
    console.error(
      JSON.stringify({
        message: 'workers_ai_coach_summary_failed',
        error: err instanceof Error ? err.message : String(err),
      }),
    );
    return noStoreJson(
      {
        available: false,
        reason: 'ai_inference_failed',
        remainingToday,
      },
      503,
    );
  }
}
