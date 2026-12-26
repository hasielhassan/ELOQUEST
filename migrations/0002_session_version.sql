-- Add server-side session revocation version counter to players.
-- Incrementing session_version on logout immediately invalidates previously issued session cookies.

ALTER TABLE players ADD COLUMN session_version INTEGER NOT NULL DEFAULT 1;
