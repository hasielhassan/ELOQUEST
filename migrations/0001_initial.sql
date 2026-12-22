-- ELOQUEST Zero-PII Cloud Registry, Hybrid Leaderboards & Verified PvP Match Log
-- Intentionally stores NO email addresses, NO real names, NO passwords, NO avatar URLs, and NO IP addresses.

CREATE TABLE IF NOT EXISTS players (
  id                  TEXT PRIMARY KEY,              -- Internal opaque UUID v4
  display_name        TEXT NOT NULL,                 -- User-chosen public nickname (2-24 chars)
  display_name_lower  TEXT NOT NULL,                 -- Lowercase index for duplicate-name detection
  tag                 TEXT NOT NULL UNIQUE,          -- Unique 4-digit discriminator badge (e.g. '4829' -> #4829)
  training_elo        INTEGER NOT NULL DEFAULT 800,  -- Synced Stockfish/Academy Elo (capped & validated on check-in)
  training_rd         INTEGER NOT NULL DEFAULT 240,
  pvp_elo             INTEGER NOT NULL DEFAULT 1000, -- Server-verified Online PvP Elo (updated ONLY by MatchRoom DO)
  pvp_rd              INTEGER NOT NULL DEFAULT 240,
  xp                  INTEGER NOT NULL DEFAULT 50,
  weekly_xp           INTEGER NOT NULL DEFAULT 0,
  week_key            TEXT NOT NULL,                 -- ISO week key e.g. '2026-W52'
  games_played        INTEGER NOT NULL DEFAULT 0,
  wins                INTEGER NOT NULL DEFAULT 0,
  draws               INTEGER NOT NULL DEFAULT 0,
  losses              INTEGER NOT NULL DEFAULT 0,
  pvp_games           INTEGER NOT NULL DEFAULT 0,
  pvp_wins            INTEGER NOT NULL DEFAULT 0,
  pvp_draws           INTEGER NOT NULL DEFAULT 0,
  pvp_losses          INTEGER NOT NULL DEFAULT 0,
  last_checkin_at     INTEGER NOT NULL DEFAULT 0,
  created_at          INTEGER NOT NULL,
  last_active_at      INTEGER NOT NULL               -- Used by weekly Cron Trigger to auto-prune inactive accounts
);

CREATE TABLE IF NOT EXISTS auth_identities (
  provider            TEXT NOT NULL,                 -- 'google' (extensible to 'github', 'discord', 'lichess')
  subject_hash        TEXT NOT NULL,                 -- HMAC-SHA256(IDENTITY_PEPPER, provider || ':' || sub)
  player_id           TEXT NOT NULL REFERENCES players(id) ON DELETE CASCADE,
  created_at          INTEGER NOT NULL,
  PRIMARY KEY (provider, subject_hash)
);

CREATE TABLE IF NOT EXISTS pvp_matches (
  id                  TEXT PRIMARY KEY,
  room_code           TEXT NOT NULL,
  white_player_id     TEXT REFERENCES players(id) ON DELETE SET NULL,
  black_player_id     TEXT REFERENCES players(id) ON DELETE SET NULL,
  result              TEXT NOT NULL,                 -- 'white' | 'black' | 'draw'
  termination         TEXT NOT NULL,                 -- 'checkmate' | 'timeout' | 'resign' | 'stalemate' | 'draw' | etc.
  time_control        TEXT NOT NULL,
  rated               INTEGER NOT NULL DEFAULT 0,
  white_elo_before    INTEGER,
  white_elo_after     INTEGER,
  black_elo_before    INTEGER,
  black_elo_after     INTEGER,
  moves_count         INTEGER NOT NULL DEFAULT 0,
  played_at           INTEGER NOT NULL
);

-- Indexes to guarantee low D1 rows_read counts on every query (stays safely inside Free Tier)
CREATE INDEX IF NOT EXISTS idx_players_weekly_rank
  ON players (week_key, weekly_xp DESC, training_elo DESC);

CREATE INDEX IF NOT EXISTS idx_players_pvp_rank
  ON players (pvp_games, pvp_elo DESC);

CREATE INDEX IF NOT EXISTS idx_players_display_name_lower
  ON players (display_name_lower);

CREATE INDEX IF NOT EXISTS idx_players_last_active
  ON players (last_active_at);

CREATE INDEX IF NOT EXISTS idx_auth_identities_player
  ON auth_identities (player_id);

CREATE INDEX IF NOT EXISTS idx_pvp_matches_played_at
  ON pvp_matches (played_at DESC);
