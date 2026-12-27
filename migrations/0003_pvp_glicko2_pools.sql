-- Upgrade players table for Glicko-2 PvP volatility, color balance, and speed-pool ratings.
-- Zero PII: stores only anonymous chess rating and pairing balance metrics.

ALTER TABLE players ADD COLUMN pvp_vol REAL NOT NULL DEFAULT 0.06;
ALTER TABLE players ADD COLUMN color_balance INTEGER NOT NULL DEFAULT 0;
ALTER TABLE players ADD COLUMN bullet_elo INTEGER NOT NULL DEFAULT 1200;
ALTER TABLE players ADD COLUMN blitz_elo INTEGER NOT NULL DEFAULT 1200;
ALTER TABLE players ADD COLUMN rapid_elo INTEGER NOT NULL DEFAULT 1200;
