CREATE TABLE profiles (
  address TEXT PRIMARY KEY,
  last_day TEXT NOT NULL,
  streak INTEGER NOT NULL,
  best_streak INTEGER NOT NULL
);
--> statement-breakpoint
CREATE TABLE player_names (
  address TEXT PRIMARY KEY REFERENCES profiles(address),
  label TEXT NOT NULL COLLATE NOCASE UNIQUE,
  valid_until INTEGER,
  next_check INTEGER
);
--> statement-breakpoint
CREATE INDEX name_refresh ON player_names(next_check) WHERE next_check IS NOT NULL;
--> statement-breakpoint
CREATE TABLE challenges (
  id TEXT PRIMARY KEY,
  address TEXT,
  input TEXT NOT NULL,
  expires TEXT NOT NULL
);
--> statement-breakpoint
CREATE INDEX challenge_expiry ON challenges(expires);
--> statement-breakpoint
CREATE TABLE sessions (
  digest TEXT PRIMARY KEY,
  address TEXT NOT NULL REFERENCES profiles(address),
  expires TEXT NOT NULL
);
--> statement-breakpoint
CREATE INDEX session_expiry ON sessions(expires);
--> statement-breakpoint
CREATE TABLE snapshots (
  day TEXT PRIMARY KEY,
  taken TEXT NOT NULL,
  coins TEXT NOT NULL
);
--> statement-breakpoint
CREATE TABLE games (
  id TEXT PRIMARY KEY,
  address TEXT NOT NULL REFERENCES profiles(address),
  day TEXT NOT NULL REFERENCES snapshots(day),
  started TEXT NOT NULL,
  finished TEXT,
  position INTEGER NOT NULL,
  phase TEXT NOT NULL CHECK (phase IN ('question','reveal','result')),
  pairs TEXT NOT NULL,
  answers TEXT NOT NULL,
  score INTEGER NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX one_open ON games(address) WHERE finished IS NULL;
--> statement-breakpoint
CREATE INDEX wallet_history ON games(address, started DESC);
--> statement-breakpoint
CREATE INDEX leaderboard_period ON games(finished, address, score);
--> statement-breakpoint
CREATE TABLE game_requests (
  address TEXT NOT NULL,
  request_key TEXT NOT NULL,
  game_id TEXT NOT NULL REFERENCES games(id),
  PRIMARY KEY (address, request_key)
);
--> statement-breakpoint
CREATE TABLE cutover_state (id TEXT PRIMARY KEY);
