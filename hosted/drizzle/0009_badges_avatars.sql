-- 0.9.5: right answers where neither token is in the top 100 (Long tail badge), and the coin avatar a player picked.
ALTER TABLE games ADD COLUMN tail_hits INTEGER NOT NULL DEFAULT 0;
ALTER TABLE profiles ADD COLUMN avatar TEXT;
