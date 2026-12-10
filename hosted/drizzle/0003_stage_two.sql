ALTER TABLE games ADD COLUMN kind TEXT NOT NULL DEFAULT 'classic' CHECK (kind IN ('classic','meme','endless'));
--> statement-breakpoint
ALTER TABLE games ADD COLUMN rules INTEGER NOT NULL DEFAULT 1;
--> statement-breakpoint
ALTER TABLE games ADD COLUMN challenge TEXT;
--> statement-breakpoint
ALTER TABLE games ADD COLUMN run INTEGER NOT NULL DEFAULT 0;
--> statement-breakpoint
ALTER TABLE games ADD COLUMN best_run INTEGER NOT NULL DEFAULT 0;
--> statement-breakpoint
ALTER TABLE games ADD COLUMN meme_hits INTEGER NOT NULL DEFAULT 0;
--> statement-breakpoint
ALTER TABLE games ADD COLUMN quick INTEGER NOT NULL DEFAULT 0;
--> statement-breakpoint
CREATE TABLE duel_challenges (code TEXT PRIMARY KEY, game_id TEXT NOT NULL UNIQUE REFERENCES games(id), address TEXT NOT NULL, created TEXT NOT NULL, expires TEXT NOT NULL);
--> statement-breakpoint
CREATE INDEX duel_challenge_owner ON duel_challenges(address, created);
--> statement-breakpoint
CREATE UNIQUE INDEX one_challenge_play ON games(address, challenge) WHERE challenge IS NOT NULL;
--> statement-breakpoint
CREATE INDEX challenge_plays ON games(challenge) WHERE challenge IS NOT NULL;
--> statement-breakpoint
CREATE INDEX endless_board ON games(kind, finished, address, score);
