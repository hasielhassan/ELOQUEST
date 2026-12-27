-- ELOQUEST Daily (Correspondence) Chess & Strictly Capped Workers AI Usage Quota
-- Strictly Zero-PII: stores NO email addresses, NO real names, NO IP addresses, and NO notification subscriptions.

CREATE TABLE IF NOT EXISTS daily_games (
  id              TEXT PRIMARY KEY,
  white_player_id TEXT,
  black_player_id TEXT,
  white_name      TEXT NOT NULL,
  black_name      TEXT NOT NULL,
  variant         TEXT NOT NULL DEFAULT 'standard',
  initial_fen     TEXT NOT NULL,
  fen             TEXT NOT NULL,
  pgn             TEXT NOT NULL DEFAULT '',
  turn            TEXT NOT NULL DEFAULT 'w',
  status          TEXT NOT NULL DEFAULT 'waiting',
  result          TEXT,
  end_reason      TEXT,
  days_per_move   INTEGER NOT NULL DEFAULT 3,
  deadline_at     INTEGER,
  move_count      INTEGER NOT NULL DEFAULT 0,
  created_at      INTEGER NOT NULL,
  updated_at      INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS daily_moves (
  game_id         TEXT NOT NULL REFERENCES daily_games(id) ON DELETE CASCADE,
  ply             INTEGER NOT NULL,
  uci             TEXT NOT NULL,
  san             TEXT NOT NULL,
  fen_after       TEXT NOT NULL,
  played_by       TEXT NOT NULL,
  played_at       INTEGER NOT NULL,
  PRIMARY KEY (game_id, ply)
);

CREATE TABLE IF NOT EXISTS daily_conditionals (
  game_id         TEXT NOT NULL REFERENCES daily_games(id) ON DELETE CASCADE,
  player_id       TEXT NOT NULL,
  fen_key         TEXT NOT NULL,
  reply_uci       TEXT NOT NULL,
  created_at      INTEGER NOT NULL,
  PRIMARY KEY (game_id, player_id, fen_key)
);

CREATE TABLE IF NOT EXISTS ai_daily_usage (
  player_id       TEXT NOT NULL,
  day_utc         TEXT NOT NULL,
  summary_count   INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY (player_id, day_utc)
);

-- Indexes to minimize D1 rows_read across correspondence queries and hourly deadline sweeps
CREATE INDEX IF NOT EXISTS idx_daily_games_white
  ON daily_games (white_player_id, updated_at DESC);

CREATE INDEX IF NOT EXISTS idx_daily_games_black
  ON daily_games (black_player_id, updated_at DESC);

CREATE INDEX IF NOT EXISTS idx_daily_games_status_deadline
  ON daily_games (status, deadline_at);

CREATE INDEX IF NOT EXISTS idx_ai_daily_usage_day
  ON ai_daily_usage (day_utc);
