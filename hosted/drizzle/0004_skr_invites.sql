CREATE TABLE challenge_invites (code TEXT NOT NULL REFERENCES duel_challenges(code), from_address TEXT NOT NULL, to_address TEXT NOT NULL, created TEXT NOT NULL, PRIMARY KEY (code, to_address));
--> statement-breakpoint
CREATE INDEX invite_inbox ON challenge_invites(to_address, created);
--> statement-breakpoint
CREATE INDEX invite_sender ON challenge_invites(from_address, created);
