-- Read budget, step 3 (final round): what the home screen needs about the week and the day, kept as totals.
--
-- week_points: each wallet's Daily Duel points in a week (the Week board from 14 Dec 2026 on). A wallet's rank
--   is the rows ahead of it in the index week_board, not a pass over every Daily Duel of the week.
-- daily_counts: how many players finished a day's Daily Duel (the home screen asks on every open).
-- Four triggers keep both true whatever changes a game: a duel that starts to count (the last answer, or a
--   stale duel being closed), a finished duel inserted, deleted, or changed by hand. The two UPDATE triggers
--   never fire together: one is for a row that did not count before, the other for a row that did.
-- A duel belongs to the week of its own day. Duels finished before 15 Dec 2026 stay in the week they were
--   finished in, which is where the board has counted them so far: one Sunday duel finished after midnight
--   is on this week's board, and nobody already ranked moves.
-- open_games: the unfinished game of a wallet, found without walking its whole history.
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
