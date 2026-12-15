-- Audit of 0.9.6 (15 Dec 2026): boards that read every game, writes that rewrote every index, and two caps.
--
-- All time, Endless and Meme only boards: each wallet's row is kept in week_points under the keys 'all',
--   'endless-all' and 'meme-all' (points is the sum for 'all', the best run or best game for the other two).
--   Worked out from the games, a board read every game ever played three times on each opening: 3,400 rows
--   with 960 games, and more with every game played. The rows are filled here by the same conditions the
--   boards used, so nobody's place moves.
-- Four triggers keep them true: a game that finishes (the last answer, a run that ends, a stale duel being
--   closed) adds to its rows; a finished game inserted does the same; a finished game deleted or changed by
--   hand has its wallet's rows worked out again from that wallet's games.
-- Indexes: every answer and every "next" rewrote each index that names a column the statement sets, changed
--   or not, so a Daily Duel wrote 98 rows and D1's free plan allows 100,000 a day. leaderboard_period,
--   leaderboard_points and daily_points served the boards now read from week_points; daily_board served the
--   cron, which now reads the unfinished games (open_games); endless_board served the two Endless boards, of
--   which only the week's, asked for by apps before 0.9.2, still reads the games: endless_runs holds finished
--   runs only, so it is written once a run. The worker also stopped setting "finished" before a game ends.
-- daily_limits: counters by UTC day (share pictures stored, name look-ups on Solana by one wallet).
-- game_shares_owner: "has this wallet shared anything" read the whole table for every player without the badge.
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
