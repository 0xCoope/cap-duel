import { DatabaseSync } from 'node:sqlite';
import { dirname } from 'node:path';
import { mkdirSync } from 'node:fs';

export function openDB(path) {
  if (path !== ':memory:') mkdirSync(dirname(path), { recursive: true, mode: 0o700 });
  const db = new DatabaseSync(path);
  db.exec(`
    PRAGMA journal_mode=WAL;
    PRAGMA foreign_keys=ON;
    PRAGMA busy_timeout=5000;
    CREATE TABLE IF NOT EXISTS profiles (
      address TEXT PRIMARY KEY,
      last_day TEXT NOT NULL,
      streak INTEGER NOT NULL,
      best_streak INTEGER NOT NULL
    );
    CREATE TABLE IF NOT EXISTS player_names (
      address TEXT PRIMARY KEY REFERENCES profiles(address),
      label TEXT NOT NULL COLLATE NOCASE UNIQUE,
      valid_until INTEGER,
      next_check INTEGER
    );
    CREATE INDEX IF NOT EXISTS name_refresh ON player_names(next_check) WHERE next_check IS NOT NULL;
    CREATE TABLE IF NOT EXISTS challenges (
      id TEXT PRIMARY KEY,
      address TEXT,
      input TEXT NOT NULL,
      expires TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS challenge_expiry ON challenges(expires);
    CREATE TABLE IF NOT EXISTS sessions (
      digest TEXT PRIMARY KEY,
      address TEXT NOT NULL REFERENCES profiles(address),
      expires TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS session_expiry ON sessions(expires);
    CREATE TABLE IF NOT EXISTS snapshots (
      day TEXT PRIMARY KEY,
      taken TEXT NOT NULL,
      coins TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS games (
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
    CREATE UNIQUE INDEX IF NOT EXISTS one_open ON games(address) WHERE finished IS NULL;
    CREATE INDEX IF NOT EXISTS wallet_history ON games(address, started DESC);
    CREATE INDEX IF NOT EXISTS leaderboard_period ON games(finished, address, score);
    CREATE TABLE IF NOT EXISTS game_requests (
      address TEXT NOT NULL,
      request_key TEXT NOT NULL,
      game_id TEXT NOT NULL REFERENCES games(id),
      PRIMARY KEY (address, request_key)
    );
  `);
  migrate(db);
  return db;
}

// Same steps as hosted/drizzle/0002_daily_timer.sql for databases created earlier.
export const upgradeSql = `
  ALTER TABLE games ADD COLUMN mode TEXT NOT NULL DEFAULT 'free' CHECK (mode IN ('free','daily'));
  ALTER TABLE games ADD COLUMN points INTEGER NOT NULL DEFAULT 0;
  ALTER TABLE games ADD COLUMN asked TEXT;
  ALTER TABLE games ADD COLUMN timings TEXT NOT NULL DEFAULT '[]';
  UPDATE games SET points=score*100;
  ALTER TABLE profiles ADD COLUMN genesis INTEGER;
  ALTER TABLE profiles ADD COLUMN genesis_checked INTEGER;
  CREATE UNIQUE INDEX one_daily ON games(address, day) WHERE mode='daily';
  CREATE INDEX daily_board ON games(day, mode, finished);
  CREATE INDEX leaderboard_points ON games(finished, address, points);
  CREATE TABLE daily_duels (day TEXT PRIMARY KEY, pairs TEXT NOT NULL);
`;

function migrate(db) {
  const columns = new Set(db.prepare('PRAGMA table_info(games)').all().map(column => column.name));
  if (columns.has('mode')) return;
  db.exec('BEGIN');
  try { db.exec(upgradeSql); db.exec('COMMIT'); }
  catch (error) { db.exec('ROLLBACK'); throw error; }
}
