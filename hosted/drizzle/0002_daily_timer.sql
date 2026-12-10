ALTER TABLE games ADD COLUMN mode TEXT NOT NULL DEFAULT 'free' CHECK (mode IN ('free','daily'));
--> statement-breakpoint
ALTER TABLE games ADD COLUMN points INTEGER NOT NULL DEFAULT 0;
--> statement-breakpoint
ALTER TABLE games ADD COLUMN asked TEXT;
--> statement-breakpoint
ALTER TABLE games ADD COLUMN timings TEXT NOT NULL DEFAULT '[]';
--> statement-breakpoint
UPDATE games SET points=score*100;
--> statement-breakpoint
ALTER TABLE profiles ADD COLUMN genesis INTEGER;
--> statement-breakpoint
ALTER TABLE profiles ADD COLUMN genesis_checked INTEGER;
--> statement-breakpoint
CREATE UNIQUE INDEX one_daily ON games(address, day) WHERE mode='daily';
--> statement-breakpoint
CREATE INDEX daily_board ON games(day, mode, finished);
--> statement-breakpoint
CREATE INDEX leaderboard_points ON games(finished, address, points);
--> statement-breakpoint
CREATE TABLE daily_duels (day TEXT PRIMARY KEY, pairs TEXT NOT NULL);
