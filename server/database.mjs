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

// Same steps as hosted/drizzle/0003_stage_two.sql: combos, Meme only and Endless, challenges, badges.
export const stageTwoSql = `
  ALTER TABLE games ADD COLUMN kind TEXT NOT NULL DEFAULT 'classic' CHECK (kind IN ('classic','meme','endless'));
  ALTER TABLE games ADD COLUMN rules INTEGER NOT NULL DEFAULT 1;
  ALTER TABLE games ADD COLUMN challenge TEXT;
  ALTER TABLE games ADD COLUMN run INTEGER NOT NULL DEFAULT 0;
  ALTER TABLE games ADD COLUMN best_run INTEGER NOT NULL DEFAULT 0;
  ALTER TABLE games ADD COLUMN meme_hits INTEGER NOT NULL DEFAULT 0;
  ALTER TABLE games ADD COLUMN quick INTEGER NOT NULL DEFAULT 0;
  CREATE TABLE duel_challenges (code TEXT PRIMARY KEY, game_id TEXT NOT NULL UNIQUE REFERENCES games(id), address TEXT NOT NULL, created TEXT NOT NULL, expires TEXT NOT NULL);
  CREATE INDEX duel_challenge_owner ON duel_challenges(address, created);
  CREATE UNIQUE INDEX one_challenge_play ON games(address, challenge) WHERE challenge IS NOT NULL;
  CREATE INDEX challenge_plays ON games(challenge) WHERE challenge IS NOT NULL;
  CREATE INDEX endless_board ON games(kind, finished, address, score);
`;

// Same steps as hosted/drizzle/0004_skr_invites.sql: challenges sent to a friend by name.
export const invitesSql = `
  CREATE TABLE challenge_invites (code TEXT NOT NULL REFERENCES duel_challenges(code), from_address TEXT NOT NULL, to_address TEXT NOT NULL, created TEXT NOT NULL, PRIMARY KEY (code, to_address));
  CREATE INDEX invite_inbox ON challenge_invites(to_address, created);
  CREATE INDEX invite_sender ON challenge_invites(from_address, created);
`;

// Same step as hosted/drizzle/0005_badges.sql: the badges last worked out for a player, for the leaderboard.
export const badgesSql = 'ALTER TABLE profiles ADD COLUMN badges TEXT;';

// Same steps as hosted/drizzle/0006_seeker_id.sql: the verified .skr, kept while a nickname is shown.
export const seekerIdSql = `
  ALTER TABLE profiles ADD COLUMN seeker_id TEXT;
  UPDATE profiles SET seeker_id = (SELECT label FROM player_names n WHERE n.address = profiles.address AND n.label LIKE '%.skr');
`;

// Same steps as hosted/drizzle/0007_shares.sql: share codes for Daily Duels and Endless runs, and preview pictures.
export const sharesSql = `
  CREATE TABLE game_shares (code TEXT PRIMARY KEY, game_id TEXT NOT NULL UNIQUE REFERENCES games(id), address TEXT NOT NULL, created TEXT NOT NULL);
  CREATE TABLE share_cards (game_id TEXT PRIMARY KEY REFERENCES games(id), address TEXT NOT NULL, image BLOB NOT NULL, created TEXT NOT NULL);
`;

// Same step as hosted/drizzle/0008_invite_declined.sql: "Decline" on a challenge sent by name (0.9.4).
export const declinedSql = 'ALTER TABLE challenge_invites ADD COLUMN declined TEXT;';

// Same steps as hosted/drizzle/0009_badges_avatars.sql (0.9.5): Long tail answers and the chosen coin avatar.
export const avatarSql = `
  ALTER TABLE games ADD COLUMN tail_hits INTEGER NOT NULL DEFAULT 0;
  ALTER TABLE profiles ADD COLUMN avatar TEXT;
`;

// Same step as hosted/drizzle/0010_read_budget.sql: the week's Daily Duels, enough to rank a wallet without reading every game.
export const readBudgetSql = "CREATE INDEX daily_points ON games(finished, address, points, score) WHERE mode='daily';";

// Same step as hosted/drizzle/0011_daily_rank.sql: a day's Daily Duel board in board order, for ranks and the day's winner.
export const dailyRankSql = "CREATE INDEX daily_rank ON games(day, points DESC, address, score) WHERE mode='daily' AND finished IS NOT NULL;";

// Same steps as hosted/drizzle/0012_week_totals.sql: the week's points per wallet and the day's player count, kept by triggers.
export const weekTotalsSql = `
CREATE TABLE week_points (week TEXT NOT NULL, address TEXT NOT NULL, points INTEGER NOT NULL, correct INTEGER NOT NULL,
  games INTEGER NOT NULL, PRIMARY KEY (week, address)) WITHOUT ROWID;
CREATE INDEX week_board ON week_points(week, points DESC, address, correct, games);
CREATE TABLE daily_counts (day TEXT PRIMARY KEY, players INTEGER NOT NULL) WITHOUT ROWID;
INSERT INTO week_points(week,address,points,correct,games)
  SELECT date(substr(CASE WHEN finished < '2026-12-15' THEN finished ELSE day END, 1, 10), 'weekday 0', '-6 days') AS week, address, SUM(points), SUM(score), COUNT(*) FROM games
  WHERE mode='daily' AND finished IS NOT NULL GROUP BY week, address;
INSERT INTO daily_counts(day,players) SELECT day, COUNT(*) FROM games WHERE mode='daily' AND finished IS NOT NULL GROUP BY day;
CREATE INDEX open_games ON games(address, started) WHERE phase<>'result';
CREATE TRIGGER daily_finished AFTER UPDATE OF finished, mode ON games
WHEN NOT (OLD.mode='daily' AND OLD.finished IS NOT NULL) AND NEW.mode='daily' AND NEW.finished IS NOT NULL
BEGIN
  INSERT INTO week_points(week,address,points,correct,games) VALUES(date(substr(CASE WHEN NEW.finished < '2026-12-15' THEN NEW.finished ELSE NEW.day END, 1, 10), 'weekday 0', '-6 days'), NEW.address, NEW.points, NEW.score, 1)
    ON CONFLICT(week,address) DO UPDATE SET points=points+excluded.points, correct=correct+excluded.correct, games=games+1;
  INSERT INTO daily_counts(day,players) VALUES(NEW.day,1)
    ON CONFLICT(day) DO UPDATE SET players=players+1;
END;
CREATE TRIGGER daily_inserted AFTER INSERT ON games
WHEN NEW.mode='daily' AND NEW.finished IS NOT NULL
BEGIN
  INSERT INTO week_points(week,address,points,correct,games) VALUES(date(substr(CASE WHEN NEW.finished < '2026-12-15' THEN NEW.finished ELSE NEW.day END, 1, 10), 'weekday 0', '-6 days'), NEW.address, NEW.points, NEW.score, 1)
    ON CONFLICT(week,address) DO UPDATE SET points=points+excluded.points, correct=correct+excluded.correct, games=games+1;
  INSERT INTO daily_counts(day,players) VALUES(NEW.day,1)
    ON CONFLICT(day) DO UPDATE SET players=players+1;
END;
CREATE TRIGGER daily_deleted AFTER DELETE ON games
WHEN OLD.mode='daily' AND OLD.finished IS NOT NULL
BEGIN
  UPDATE week_points SET points=points-OLD.points, correct=correct-OLD.score, games=games-1
    WHERE week=date(substr(CASE WHEN OLD.finished < '2026-12-15' THEN OLD.finished ELSE OLD.day END, 1, 10), 'weekday 0', '-6 days') AND address=OLD.address;
  DELETE FROM week_points WHERE week=date(substr(CASE WHEN OLD.finished < '2026-12-15' THEN OLD.finished ELSE OLD.day END, 1, 10), 'weekday 0', '-6 days') AND address=OLD.address AND games<=0;
  UPDATE daily_counts SET players=players-1 WHERE day=OLD.day;
  DELETE FROM daily_counts WHERE day=OLD.day AND players<=0;
END;
CREATE TRIGGER daily_changed AFTER UPDATE OF points, score, address, day, finished, mode ON games
WHEN OLD.mode='daily' AND OLD.finished IS NOT NULL AND (NEW.points<>OLD.points OR NEW.score<>OLD.score OR NEW.address<>OLD.address
  OR NEW.day<>OLD.day OR NEW.finished IS NOT OLD.finished OR NEW.mode<>OLD.mode)
BEGIN
  UPDATE week_points SET points=points-OLD.points, correct=correct-OLD.score, games=games-1
    WHERE week=date(substr(CASE WHEN OLD.finished < '2026-12-15' THEN OLD.finished ELSE OLD.day END, 1, 10), 'weekday 0', '-6 days') AND address=OLD.address;
  DELETE FROM week_points WHERE week=date(substr(CASE WHEN OLD.finished < '2026-12-15' THEN OLD.finished ELSE OLD.day END, 1, 10), 'weekday 0', '-6 days') AND address=OLD.address AND games<=0;
  UPDATE daily_counts SET players=players-1 WHERE day=OLD.day;
  DELETE FROM daily_counts WHERE day=OLD.day AND players<=0;
  INSERT INTO week_points(week,address,points,correct,games) SELECT date(substr(CASE WHEN NEW.finished < '2026-12-15' THEN NEW.finished ELSE NEW.day END, 1, 10), 'weekday 0', '-6 days'), NEW.address, NEW.points, NEW.score, 1 WHERE NEW.mode='daily' AND NEW.finished IS NOT NULL
    ON CONFLICT(week,address) DO UPDATE SET points=points+excluded.points, correct=correct+excluded.correct, games=games+1;
  INSERT INTO daily_counts(day,players) SELECT NEW.day,1 WHERE NEW.mode='daily' AND NEW.finished IS NOT NULL
    ON CONFLICT(day) DO UPDATE SET players=players+1;
END;
`;

// Same steps as hosted/drizzle/0013_market_gaps.sql: days without a market, and card hints still missing a list.
export const marketGapsSql = `
CREATE TABLE void_days (day TEXT PRIMARY KEY) WITHOUT ROWID;
CREATE TABLE hint_refresh (day TEXT PRIMARY KEY, tries INTEGER NOT NULL, loaded INTEGER NOT NULL, retry_after INTEGER NOT NULL, lists TEXT) WITHOUT ROWID;
`;

// Same step as hosted/drizzle/0014_share_cards.sql: a wallet's share pictures in order.
export const shareCardsSql = `
CREATE INDEX share_cards_owner ON share_cards(address, created);
`;

// Same step as hosted/drizzle/0015_badge_rarity.sql: the count of who holds which badge, kept in one row.
export const badgeRaritySql = `
CREATE TABLE badge_rarity (id INTEGER PRIMARY KEY CHECK (id = 1), at INTEGER NOT NULL, value TEXT NOT NULL);
`;

// Same steps as hosted/drizzle/0016_board_totals.sql (audit of 0.9.6): the All time, Endless and Meme only boards kept
// as rows of week_points, the indexes that every answer rewrote dropped, and the table of daily counters.
export const boardTotalsSql = `
CREATE TABLE daily_limits (day TEXT NOT NULL, name TEXT NOT NULL, used INTEGER NOT NULL, PRIMARY KEY (day, name)) WITHOUT ROWID;
CREATE INDEX game_shares_owner ON game_shares(address);
INSERT INTO week_points(week,address,points,correct,games)
  SELECT 'all', address, SUM(points), SUM(score), COUNT(*) FROM games
  WHERE finished IS NOT NULL AND kind<>'endless' AND (mode='daily' OR finished < '2026-12-14') GROUP BY address;
INSERT INTO week_points(week,address,points,correct,games)
  SELECT 'endless-all', address, MAX(score), SUM(score), COUNT(*) FROM games WHERE finished IS NOT NULL AND kind='endless' GROUP BY address;
INSERT INTO week_points(week,address,points,correct,games)
  SELECT 'meme-all', address, MAX(points), SUM(score), COUNT(*) FROM games WHERE finished IS NOT NULL AND kind='meme' GROUP BY address;
CREATE TRIGGER boards_finished AFTER UPDATE OF finished ON games
WHEN OLD.finished IS NULL AND NEW.finished IS NOT NULL
BEGIN
  INSERT INTO week_points(week,address,points,correct,games)
    SELECT 'all', NEW.address, NEW.points, NEW.score, 1 WHERE NEW.kind<>'endless' AND (NEW.mode='daily' OR NEW.finished < '2026-12-14')
    ON CONFLICT(week,address) DO UPDATE SET points=points+excluded.points, correct=correct+excluded.correct, games=games+1;
  INSERT INTO week_points(week,address,points,correct,games)
    SELECT 'endless-all', NEW.address, NEW.score, NEW.score, 1 WHERE NEW.kind='endless'
    ON CONFLICT(week,address) DO UPDATE SET points=max(points,excluded.points), correct=correct+excluded.correct, games=games+1;
  INSERT INTO week_points(week,address,points,correct,games)
    SELECT 'meme-all', NEW.address, NEW.points, NEW.score, 1 WHERE NEW.kind='meme'
    ON CONFLICT(week,address) DO UPDATE SET points=max(points,excluded.points), correct=correct+excluded.correct, games=games+1;
END;
CREATE TRIGGER boards_inserted AFTER INSERT ON games
WHEN NEW.finished IS NOT NULL
BEGIN
  INSERT INTO week_points(week,address,points,correct,games)
    SELECT 'all', NEW.address, NEW.points, NEW.score, 1 WHERE NEW.kind<>'endless' AND (NEW.mode='daily' OR NEW.finished < '2026-12-14')
    ON CONFLICT(week,address) DO UPDATE SET points=points+excluded.points, correct=correct+excluded.correct, games=games+1;
  INSERT INTO week_points(week,address,points,correct,games)
    SELECT 'endless-all', NEW.address, NEW.score, NEW.score, 1 WHERE NEW.kind='endless'
    ON CONFLICT(week,address) DO UPDATE SET points=max(points,excluded.points), correct=correct+excluded.correct, games=games+1;
  INSERT INTO week_points(week,address,points,correct,games)
    SELECT 'meme-all', NEW.address, NEW.points, NEW.score, 1 WHERE NEW.kind='meme'
    ON CONFLICT(week,address) DO UPDATE SET points=max(points,excluded.points), correct=correct+excluded.correct, games=games+1;
END;
CREATE TRIGGER boards_deleted AFTER DELETE ON games
WHEN OLD.finished IS NOT NULL
BEGIN
  DELETE FROM week_points WHERE week IN ('all','endless-all','meme-all') AND address=OLD.address;
  INSERT INTO week_points(week,address,points,correct,games)
    SELECT 'all', address, SUM(points), SUM(score), COUNT(*) FROM games
    WHERE address=OLD.address AND finished IS NOT NULL AND kind<>'endless' AND (mode='daily' OR finished < '2026-12-14') GROUP BY address;
  INSERT INTO week_points(week,address,points,correct,games)
    SELECT 'endless-all', address, MAX(score), SUM(score), COUNT(*) FROM games
    WHERE address=OLD.address AND finished IS NOT NULL AND kind='endless' GROUP BY address;
  INSERT INTO week_points(week,address,points,correct,games)
    SELECT 'meme-all', address, MAX(points), SUM(score), COUNT(*) FROM games
    WHERE address=OLD.address AND finished IS NOT NULL AND kind='meme' GROUP BY address;
END;
CREATE TRIGGER boards_changed AFTER UPDATE OF points, score, address, finished, mode, kind ON games
WHEN OLD.finished IS NOT NULL AND (NEW.points<>OLD.points OR NEW.score<>OLD.score OR NEW.address<>OLD.address
  OR NEW.finished IS NOT OLD.finished OR NEW.mode<>OLD.mode OR NEW.kind<>OLD.kind)
BEGIN
  DELETE FROM week_points WHERE week IN ('all','endless-all','meme-all') AND address IN (OLD.address, NEW.address);
  INSERT INTO week_points(week,address,points,correct,games)
    SELECT 'all', address, SUM(points), SUM(score), COUNT(*) FROM games
    WHERE address IN (OLD.address, NEW.address) AND finished IS NOT NULL AND kind<>'endless' AND (mode='daily' OR finished < '2026-12-14') GROUP BY address;
  INSERT INTO week_points(week,address,points,correct,games)
    SELECT 'endless-all', address, MAX(score), SUM(score), COUNT(*) FROM games
    WHERE address IN (OLD.address, NEW.address) AND finished IS NOT NULL AND kind='endless' GROUP BY address;
  INSERT INTO week_points(week,address,points,correct,games)
    SELECT 'meme-all', address, MAX(points), SUM(score), COUNT(*) FROM games
    WHERE address IN (OLD.address, NEW.address) AND finished IS NOT NULL AND kind='meme' GROUP BY address;
END;
DROP INDEX IF EXISTS leaderboard_period;
DROP INDEX IF EXISTS leaderboard_points;
DROP INDEX IF EXISTS daily_points;
DROP INDEX IF EXISTS daily_board;
DROP INDEX IF EXISTS endless_board;
CREATE INDEX endless_runs ON games(finished, address, score) WHERE kind='endless' AND finished IS NOT NULL;
`;

// Same step as hosted/drizzle/0017_genesis_queue.sql: whose Seeker Genesis Token the cron asks about next.
export const genesisQueueSql = `
CREATE INDEX genesis_queue ON profiles(last_day, genesis_checked);
`;

function migrate(db) {
  const columns = () => new Set([...db.prepare('PRAGMA table_info(games)').all(), ...db.prepare('PRAGMA table_info(profiles)').all(),
    ...db.prepare('PRAGMA table_info(challenge_invites)').all()].map(column => column.name));
  const tables = () => new Set(db.prepare("SELECT name FROM sqlite_master WHERE type IN ('table','index')").all().map(row => row.name));
  for (const [column, sql] of [['mode', upgradeSql], ['kind', stageTwoSql], ['challenge_invites', invitesSql], ['badges', badgesSql], ['seeker_id', seekerIdSql], ['game_shares', sharesSql], ['declined', declinedSql], ['avatar', avatarSql], ['daily_points', readBudgetSql], ['daily_rank', dailyRankSql], ['week_points', weekTotalsSql], ['void_days', marketGapsSql], ['share_cards_owner', shareCardsSql], ['badge_rarity', badgeRaritySql], ['daily_limits', boardTotalsSql], ['genesis_queue', genesisQueueSql]]) {
    if (columns().has(column) || tables().has(column)) continue;
    db.exec('BEGIN');
    try { db.exec(sql); db.exec('COMMIT'); }
    catch (error) { db.exec('ROLLBACK'); throw error; }
  }
}
