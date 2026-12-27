/**
 * Framework-agnostic client for ELOQUEST optional Cloudflare Workers + D1 APIs.
 * Always degrades gracefully to offline/local mode if the Worker is unreachable or static-only.
 */

export type CloudRoomVariant = 'standard' | 'chess960' | 'fog_of_war';

export interface CloudConfig {
  cloudEnabled: boolean;
  googleAuthEnabled: boolean;
  googleClientId: string | null;
  multiplayerEnabled: boolean;
  dailyChessEnabled?: boolean;
  coachAiAvailable?: boolean;
  privacyUrl: string;
  termsUrl: string;
}

export interface CloudPlayerProfile {
  id: string;
  displayName: string;
  tag: string;
  duplicateNameCount: number;
  trainingElo: number;
  trainingRd: number;
  pvpElo: number;
  pvpRd: number;
  xp: number;
  weeklyXp: number;
  weekKey: string;
  gamesPlayed: number;
  wins: number;
  draws: number;
  losses: number;
  pvpGames: number;
  pvpWins: number;
  pvpDraws: number;
  pvpLosses: number;
  lastCheckinAt: number;
}

export interface CloudLeaderboardEntry {
  rank: number;
  id: string;
  displayName: string;
  tag: string;
  rating: number;
  ratingDeviation?: number;
  xp: number;
  totalXp?: number;
  games: number;
  wins?: number;
  draws?: number;
  losses?: number;
  isCurrentUser: boolean;
  verified: boolean;
}

export interface CloudLeaderboardResponse {
  board: 'weekly' | 'pvp';
  weekKey: string;
  entries: CloudLeaderboardEntry[];
}

export interface CheckinResponse {
  ok: boolean;
  throttled?: boolean;
  clamped?: boolean;
  note?: string;
  xpAwarded?: number;
  player?: CloudPlayerProfile;
  error?: string;
}

export interface CreatedRoomResponse {
  roomCode: string;
  inviteUrl: string;
  timeControlLabel: string;
  baseSeconds: number;
  incrementSeconds: number;
  variant?: CloudRoomVariant;
  initialFen?: string;
  ratedRequested: boolean;
  ratedActive: boolean;
}

export interface PublicRoomInfo {
  roomCode: string;
  status: 'waiting' | 'active' | 'finished';
  timeControlLabel: string;
  baseSeconds: number;
  incrementSeconds: number;
  variant?: CloudRoomVariant;
  initialFen?: string;
  ratedRequested: boolean;
  ratedActive: boolean;
  white: {
    authenticated: boolean;
    displayName: string;
    tag: string | null;
    pvpElo: number;
    connected: boolean;
  } | null;
  black: {
    authenticated: boolean;
    displayName: string;
    tag: string | null;
    pvpElo: number;
    connected: boolean;
  } | null;
  movesCount: number;
}

async function fetchJsonSafe<T>(
  input: string,
  init?: RequestInit,
): Promise<{ ok: boolean; status: number; data: T | null }> {
  try {
    const res = await fetch(input, {
      credentials: 'same-origin',
      ...init,
      headers: {
        Accept: 'application/json',
        ...(init?.body ? { 'Content-Type': 'application/json' } : {}),
        ...(init?.headers ?? {}),
      },
    });
    const contentType = res.headers.get('content-type') ?? '';
    if (!contentType.includes('application/json')) {
      return { ok: false, status: res.status, data: null };
    }
    const data = (await res.json()) as T;
    return { ok: res.ok, status: res.status, data };
  } catch {
    return { ok: false, status: 0, data: null };
  }
}

export const cloudService = {
  async getConfig(): Promise<CloudConfig | null> {
    const res = await fetchJsonSafe<CloudConfig>('/api/config');
    return res.ok && res.data ? res.data : null;
  },

  async verifyGoogleCredential(
    credential: string,
    localName: string,
  ): Promise<{
    ok: boolean;
    status?: 'welcome' | 'registered' | 'name-taken';
    player?: CloudPlayerProfile;
    error?: string;
  }> {
    const res = await fetchJsonSafe<{
      ok?: boolean;
      status?: 'welcome' | 'registered' | 'name-taken';
      player?: CloudPlayerProfile;
      error?: string;
    }>('/api/auth/google/verify', {
      method: 'POST',
      body: JSON.stringify({
        credential,
        localName: localName.trim() || 'Player',
      }),
    });
    return {
      ok: res.ok && Boolean(res.data?.ok && res.data?.player),
      status: res.data?.status,
      player: res.data?.player,
      error: res.data?.error,
    };
  },

  async getMe(): Promise<{ authenticated: boolean; player: CloudPlayerProfile | null } | null> {
    const res = await fetchJsonSafe<{
      authenticated: boolean;
      player: CloudPlayerProfile | null;
    }>('/api/me');
    return res.ok && res.data ? res.data : null;
  },

  async logout(): Promise<boolean> {
    const res = await fetchJsonSafe<{ ok: boolean }>('/api/auth/logout', {
      method: 'POST',
    });
    return res.ok;
  },

  async updateDisplayName(
    displayName: string,
  ): Promise<{ ok: boolean; player?: CloudPlayerProfile; error?: string }> {
    const res = await fetchJsonSafe<{
      ok?: boolean;
      player?: CloudPlayerProfile;
      error?: string;
    }>('/api/me/profile', {
      method: 'PATCH',
      body: JSON.stringify({ displayName }),
    });
    return {
      ok: res.ok && Boolean(res.data?.player),
      player: res.data?.player,
      error: res.data?.error,
    };
  },

  async checkinProgress(payload: {
    trainingElo: number;
    trainingRd: number;
    xp: number;
    gamesPlayed: number;
    wins: number;
    draws: number;
    losses: number;
  }): Promise<CheckinResponse | null> {
    const res = await fetchJsonSafe<CheckinResponse>('/api/me/checkin', {
      method: 'POST',
      body: JSON.stringify(payload),
    });
    return res.data;
  },

  async deleteAccount(): Promise<boolean> {
    const res = await fetchJsonSafe<{ ok: boolean }>('/api/account', {
      method: 'DELETE',
    });
    return res.ok;
  },

  async fetchLeaderboard(
    board: 'weekly' | 'pvp',
  ): Promise<CloudLeaderboardResponse | null> {
    const res = await fetchJsonSafe<CloudLeaderboardResponse>(
      `/api/leaderboard?board=${board}`,
    );
    return res.ok && res.data ? res.data : null;
  },

  async createOnlineRoom(params: {
    timeControlLabel: string;
    baseSeconds: number;
    incrementSeconds: number;
    hostColorPref: 'w' | 'b' | 'random';
    rated: boolean;
    guestName: string;
    variant?: CloudRoomVariant;
    initialFen?: string;
  }): Promise<CreatedRoomResponse | null> {
    const res = await fetchJsonSafe<CreatedRoomResponse>('/api/rooms', {
      method: 'POST',
      body: JSON.stringify(params),
    });
    return res.ok && res.data ? res.data : null;
  },

  async getRoomInfo(roomCode: string): Promise<PublicRoomInfo | null> {
    const clean = roomCode.trim().toUpperCase();
    if (!clean) return null;
    const res = await fetchJsonSafe<PublicRoomInfo>(
      `/api/rooms/${encodeURIComponent(clean)}/info`,
    );
    return res.ok && res.data ? res.data : null;
  },
};
