import { ApiError, dayOf, daysBetween, weekStart, nextOffset, transaction } from './util.mjs';
import { makePairs, memePool, nextPair, openingPair, seededRandom, snapshotKey, unavailable } from './markets.mjs';

const notFound = () => new ApiError(404, 'not_found', 'Not found.');

// Each question allows 10 seconds; the server adds 2 seconds for the network.
export const TIME_LIMIT_MS = 10000, GRACE_MS = 2000;
export const MODES = ['free','daily'];
// Classic deals five duels; Meme only deals them from meme tokens; Endless runs until the first miss.
export const KINDS = ['classic','meme','endless'];
export const ENDLESS_MAX = 100;
// Daily Duels score combos from this UTC day on, so a day already under way stays fair.
export const COMBO_DAILY_FROM = '2026-12-11';
export const LONG_TAIL_RANK = 100;
// No rank (null) counts as outside the top 100; a bare null <= 100 would be true in JavaScript.
const inTopHundred = coin => Number.isInteger(coin?.rank) && coin.rank <= LONG_TAIL_RANK;

/** Combo: the third and fourth right answer in a row score x1.5, the fifth x2. */
export const comboMultiplier = run => run >= 5 ? 2 : run >= 3 ? 1.5 : 1;
export const comboOn = game => (game.rules ?? 1) >= 2 && (game.kind ?? 'classic') !== 'endless';
export const gameRules = (mode, now) => mode === 'daily' && dayOf(now) < COMBO_DAILY_FROM ? 1 : 2;
export const finishesGame = (game, index, correct) =>
  (game.kind ?? 'classic') === 'endless' ? !correct || index >= ENDLESS_MAX : index === 5;

// A Daily Duel can be finished until an hour past the end of its UTC day. After that it is closed where it
// stopped, the rounds not answered counting as missed. Until then another player's answers to it stay locked
// for anyone who has not finished that day's duel themselves: everyone gets the same five pairs, and before
// this a player could wait past midnight, read yesterday's reviews and finish with the answers in hand.
export const DAILY_GRACE_MS = 3_600_000;
export const dailyDeadline = day => new Date(Date.parse(day.slice(0,10) + 'T00:00:00.000Z') + 86_400_000 + DAILY_GRACE_MS).toISOString();
/** A Daily Duel whose day can still be finished by someone. */
export const dailyOpen = (game, now) => game.mode === 'daily' && now < dailyDeadline(game.day);
// The deadline came with the server of 14 Dec 2026 and holds for the Daily Duels dealt from the next UTC day
// on. A duel begun before that can be finished whenever, as it could on the day it was started.
export const DAILY_DEADLINE_FROM = '2026-12-15';
export const staleDaily = (game, now) => game.mode === 'daily' && !game.finished && game.day >= DAILY_DEADLINE_FROM &&
  now >= dailyDeadline(game.day);
/** The first UTC day whose Daily Duel is still open; every day before it is closed. Compares with games.day. */
export const openDaysFrom = now => dayOf(new Date(Date.parse(now) - DAILY_GRACE_MS).toISOString());
// Closes a stale Daily Duel: nulls for the rounds left, no run to carry, finished at its deadline.
// It closes the game as it was read: when an answer was written in between (one sent at 00:59:59.9 against a
// close at 01:00:00.0) the statement changes nothing and the close is worked out again from the new row.
// Without that guard the score counted an answer the closed game no longer listed.
export const closeDailySql = `UPDATE games SET phase='result', position=5, answers=?, timings=?, finished=?, run=0
  WHERE id=? AND finished IS NULL AND json_array_length(answers)=?`;
export function closedDaily(game) {
  const pad = list => [...list, null, null, null, null, null].slice(0, 5);
  const answers = JSON.parse(game.answers);
  return [JSON.stringify(pad(answers)), JSON.stringify(pad(JSON.parse(game.timings ?? '[]'))), dailyDeadline(game.day), game.id, answers.length];
}
/** The unfinished Daily Duels past their deadline at `now`: what the cron closes (hosted closeStaleDailies). */
// The index is named because the planner otherwise takes daily_board by the range of days, which holds every
// game of those days in every mode: 965 rows read for five days of play against 11 (audit, 15 Dec).
export const staleDailiesSql = "SELECT * FROM games INDEXED BY open_games WHERE phase<>'result' AND mode='daily' AND day>=? AND day<?";
// A Daily Duel closed at its deadline without one round answered is not a game played (Dima, 15 Dec): it keeps
// no streak alive and counts towards no badge or profile figure. The player still sees it in their history as
// five missed duels, and it stands on the day's board with no points like any other closed duel. closedDaily
// pads the answer times with nulls, and an answered round always has its time (asked is set for every round),
// so five nulls mean nobody answered. Badges are never taken away, so this had to hold before the first close.
export const UNPLAYED_TIMINGS = '[null,null,null,null,null]';
const playedSql = `(mode<>'daily' OR timings IS NOT '${UNPLAYED_TIMINGS}')`;
export const staleDailiesArgs = now => [DAILY_DEADLINE_FROM, openDaysFrom(now)];
export const finishedDailySql = "SELECT 1 FROM games WHERE address=? AND mode='daily' AND day=? AND finished IS NOT NULL";
export const dailyLocked = (game, now) => new ApiError(403, 'review_locked', game.day === snapshotKey(now)
  ? 'Play today’s Daily Duel to unlock this review.' : 'This review opens at 01:00 UTC.');
export const freeLocked = () => new ApiError(403, 'review_locked', 'Finish a game today to unlock this review.');
/**
 * Whether a finished game in someone's history can be opened by the viewer. A Daily Duel whose day is still
 * open needs the viewer's own finished duel of that day (dailyDone holds those days); any other game of today
 * needs a game the viewer finished today (unlocked), as before.
 */
export const canReview = (game, own, unlocked, dailyDone, now) => !!game.finished && (own ||
  (game.mode === 'daily' ? !dailyOpen(game, now) || dailyDone.has(game.day) : unlocked || dayOf(game.finished) < dayOf(now)));

// A correct answer is worth 100 points plus up to 50 for answering quickly.
export function answerPoints(correct, elapsedMs) {
  if (!correct) return 0;
  if (elapsedMs === null || elapsedMs === undefined) return 100;
  return 100 + Math.round(50 * Math.max(0, 1 - elapsedMs / TIME_LIMIT_MS));
}

// A late or missing choice is stored as null and never scores. A right answer
// extends the run of right answers that drives the combo; a miss resets it.
export function judge(game, coins, tokenId, now) {
  const pair = JSON.parse(game.pairs)[game.position-1];
  if (tokenId !== null && !pair.includes(tokenId)) throw new ApiError(400,'invalid_choice','Choose one of the displayed tokens.');
  const elapsed = game.asked ? Math.max(0, Date.parse(now) - Date.parse(game.asked)) : null;
  const choice = elapsed !== null && elapsed > TIME_LIMIT_MS + GRACE_MS ? null : tokenId;
  const opponent = pair.find(id => id !== choice);
  const correct = choice !== null && coins.get(choice).cap > coins.get(opponent).cap;
  const run = correct ? (game.run ?? 0) + 1 : 0;
  const multiplier = comboOn(game) ? comboMultiplier(run) : 1;
  const memeHit = correct && pair.every(id => coins.get(id)?.tag === 'Meme') ? 1 : 0;
  const quick = correct && elapsed !== null && elapsed < 2000 ? 1 : 0;
  // Long tail (0.9.5): a right answer where neither token is in CoinGecko's top 100.
  const tailHit = correct && pair.every(id => !inTopHundred(coins.get(id))) ? 1 : 0;
  return {choice, elapsed, correct, run, multiplier, memeHit, quick, tailHit,
    points:Math.round(answerPoints(correct, elapsed) * multiplier)};
}

const rankedSql = (filter, score = 'SUM(points)', group = 'address') => `WITH totals AS (
  SELECT address, ${score} AS points, SUM(score) AS correct, COUNT(*) AS games FROM games
  WHERE ${filter} GROUP BY ${group}
), ranks AS (
  SELECT totals.*, RANK() OVER(ORDER BY points DESC) AS rank FROM totals
)`;
// D1's free plan counts every row a query reads, temporary sort rows included (5 million a day for the whole
// account), so names and the Genesis mark are joined only for the rows a query returns, and one wallet's
// standing is its own games plus a single pass over the period that counts the wallets ahead of it.
const nameJoinSql = 'LEFT JOIN player_names n ON n.address=r.address AND (n.valid_until IS NULL OR n.valid_until>?)';
const namedRows = rows => ` SELECT r.*, n.label AS displayName, coalesce(p.genesis,0) AS genesis FROM (${rows}) r
  ${nameJoinSql} LEFT JOIN profiles p ON p.address=r.address`;
// The rank is one more than the wallets with more points, the same as RANK() over the whole board.
// single: a period where a wallet has at most one game (a day's Daily Duel, by the unique index one_daily),
// so the wallets ahead are simply the games with more points and the index daily_rank counts only those.
const standingOf = (filter, score = 'SUM(points)', group = 'address', single = false) => `SELECT r.address, r.points, r.correct, r.games,
  1 + (${single ? `SELECT COUNT(*) FROM games WHERE ${filter} AND points > r.points`
    : `SELECT COUNT(*) FROM (SELECT 1 FROM games WHERE ${filter} GROUP BY ${group} HAVING ${score} > r.points)`}) AS rank,
  n.label AS displayName, coalesce(p.genesis,0) AS genesis
  FROM (SELECT address, ${score} AS points, SUM(score) AS correct, COUNT(*) AS games FROM games WHERE ${filter} AND address=?) r
  ${nameJoinSql} LEFT JOIN profiles p ON p.address=r.address WHERE r.games > 0`;
/** A page of a board. Binds after the period's start: limit, offset, then the time in ms. */
export const boardSql = sql => sql + namedRows('SELECT * FROM ranks ORDER BY points DESC, address LIMIT ? OFFSET ?') +
  ' ORDER BY r.points DESC, r.address';
// Endless runs rank on a board of their own (best run), so they never inflate the points boards.
// Meme only games rank on an all-time board of their own by each wallet's best game, so one strong
// game can reach the top; until DAILY_BOARDS_FROM they also counted on the points boards. The app shows only the all-time Endless board since 0.9.2;
// 'endless-week' stays for older apps.
// From this UTC day (a Monday, so the week of the 0.9.2 release is Daily-only from its start) the
// Week and All time boards count only Daily Duels: everyone plays the same
// five pairs once a day, so the boards reward coming back and playing well rather than volume.
// Points from every game finished before it stay on the boards, so no one already ranked drops.
export const DAILY_BOARDS_FROM = '2026-12-14';
const pointsGames = `kind<>'endless' AND (mode='daily' OR finished < '${DAILY_BOARDS_FROM}')`;
// One finished Daily Duel a wallet on the day's board; written the same everywhere so the index daily_rank applies.
const dailyOf = "mode='daily' AND day=? AND finished IS NOT NULL";
const periodFilters = {
  // Only for a week before DAILY_BOARDS_FROM: from then on the Week board is read from week_points (keptTotals).
  week: ["finished >= ? AND " + pointsGames, weekStart],
  // 'all', 'endless-all' and 'meme-all' are read from week_points too (KEPT_BOARDS). Their filters stay here as
  // the definition of what those rows hold: the tests work the boards out from the games and compare.
  all: ["finished >= ? AND " + pointsGames, () => ''],
  day: [dailyOf, snapshotKey, undefined, undefined, true],
  yesterday: [dailyOf, now => yesterdayKey(now), undefined, undefined, true],
  'endless-week': ["finished >= ? AND kind='endless'", weekStart, 'MAX(score)'],
  'endless-all': ["finished >= ? AND kind='endless'", () => '', 'MAX(score)'],
  'meme-all': ["finished >= ? AND kind='meme'", () => '', 'MAX(points)'],
};
// "+address" keeps this a check on each row of the board. Without the plus the planner started from the holders
// and read every game each of them ever played (the week's Endless board: 2,600 rows for nine players).
const genesisOnlySql = ' AND +address IN (SELECT address FROM profiles WHERE genesis=1)';
// The Week board from DAILY_BOARDS_FROM on: each wallet's Daily Duel points of the week are kept in week_points
// (see 0012_week_totals.sql), so a wallet's rank reads the rows ahead of it and a page reads the week's wallets,
// not every Daily Duel of the week. Same columns and binds as the boards worked out from the games.
// The All time, Endless and Meme only boards are kept the same way since the audit of 0.9.6, under their own
// names in place of a week (see 0016_board_totals.sql): they read every game ever played, three times a board.
// 'all' sums the points of the games pointsGames lets through; the other two hold each wallet's best.
const KEPT_BOARDS = new Set(['all', 'endless-all', 'meme-all']);
function keptTotals(key, genesisOnly) {
  const only = genesisOnly ? genesisOnlySql : '';
  return {start:key,
    sql:`WITH ranks AS (
  SELECT address, points, correct, games, RANK() OVER(ORDER BY points DESC) AS rank FROM week_points WHERE week=?${only}
)`,
    standing:`SELECT r.address, r.points, r.correct, r.games,
  1 + (SELECT COUNT(*) FROM week_points WHERE week=? AND points > r.points${only}) AS rank,
  n.label AS displayName, coalesce(p.genesis,0) AS genesis
  FROM (SELECT address, points, correct, games FROM week_points WHERE week=?${only} AND address=?) r
  ${nameJoinSql} LEFT JOIN profiles p ON p.address=r.address`,
    count:`SELECT COUNT(*) AS n FROM week_points WHERE week=?${only}`};
}
// Returns the ranking CTE (sql), one wallet's row on the board (standing), the number of wallets on it (count)
// and the value they start from. genesisOnly keeps the Seeker Genesis Token holders and ranks them among themselves.
// Binds: sql and count take start; standing takes start twice, the address, then the time in ms.
// fromGames: work a kept board out from the games themselves, as before the totals (the tests compare the two).
export function period(name, now, genesisOnly = false, fromGames = false) {
  // hasOwn: "constructor" and "__proto__" are not periods (they answered 500).
  const entry = typeof name === 'string' && Object.hasOwn(periodFilters, name) ? periodFilters[name] : null;
  if (!entry) throw new ApiError(400,'invalid_period','Unknown leaderboard period.');
  if (name === 'week' && weekStart(now) >= DAILY_BOARDS_FROM) return keptTotals(weekStart(now).slice(0,10), genesisOnly);
  if (KEPT_BOARDS.has(name) && !fromGames) return keptTotals(name, genesisOnly);
  const filter = entry[0] + (genesisOnly ? genesisOnlySql : '');
  // A day's board without the Genesis filter has its player count kept in daily_counts.
  const count = entry[4] && !genesisOnly ? dailyPlayersSql : 'SELECT COUNT(DISTINCT address) AS n FROM games WHERE ' + filter;
  return {sql:rankedSql(filter, entry[2], entry[3]), standing:standingOf(filter, entry[2], entry[3], entry[4]), count, start:entry[1](now)};
}
export const emptyStanding = (address, displayName) => ({address,displayName,genesis:0,rank:null,points:0,correct:0,games:0});

export function weekly(db, address, now, name='week', genesisOnly=false) {
  const {standing,start} = period(name,now,genesisOnly);
  return db.prepare(standing).get(start,start,address,Date.parse(now)) ??
    emptyStanding(address,publicName(db,address,now));
}

export function leaderboard(db, address, name, now, {offset,limit}, genesisOnly=false) {
  const {sql,count,start} = period(name,now,genesisOnly);
  const rows = db.prepare(boardSql(sql)).all(start,limit,offset,Date.parse(now))
    .map(row => ({...row, badges:profile(db,row.address,now).badges}));
  const total = db.prepare(count).get(start).n;
  return {rows, own:weekly(db,address,now,name,genesisOnly), total, nextOffset:nextOffset(offset,limit,total)};
}

function publicName(db,address,now) {
  return db.prepare('SELECT label FROM player_names WHERE address=? AND (valid_until IS NULL OR valid_until>?)')
    .get(address,Date.parse(now))?.label ?? null;
}

// Five-round games make the profile stats; Endless runs only add the best run.
export const statsSql = `SELECT COUNT(*) FILTER(WHERE kind<>'endless') AS games,
  coalesce(SUM(score) FILTER(WHERE kind<>'endless'),0) AS correct, coalesce(SUM(points) FILTER(WHERE kind<>'endless'),0) AS points,
  COUNT(*) FILTER(WHERE score=5 AND kind<>'endless') AS perfectGames, MAX(score) FILTER(WHERE kind='endless') AS bestEndless,
  coalesce(MAX(best_run) FILTER(WHERE rules>=2 AND kind<>'endless'),0) AS bestCombo,
  coalesce(SUM(meme_hits),0) AS memeHits, coalesce(SUM(quick),0) AS quick,
  coalesce(MAX(best_run),0) AS bestRun, COUNT(*) FILTER(WHERE kind='meme') AS memeGames,
  coalesce(MAX(score) FILTER(WHERE kind<>'endless'),0) AS bestScore,
  COUNT(*) FILTER(WHERE kind<>'endless' AND run>0) AS photoFinishes, coalesce(SUM(tail_hits),0) AS tailHits,
  MAX(points) FILTER(WHERE mode='free' AND kind='classic') AS bestClassic, MAX(points) FILTER(WHERE mode='free' AND kind='meme') AS bestMeme
  FROM games WHERE address=? AND finished IS NOT NULL AND ${playedSql}`;

// Badges are worked out from the games each time, so there is nothing to keep in sync.
// 0.9.5 adds thirteen easier ones after the first eleven, so a saved list keeps its order.
export const BADGES = ['first','perfect','on_fire','streak_3','streak_7','podium','meme_lord','quick_draw','endless_10','rival','genesis',
  'regular','veteran','club_1k','club_10k','hat_trick','on_target','photo_finish','long_tail','top_ten','meme_fan','show_off','challenger','game_on'];
// A player's finished Daily Duels by day, and with them (void=1) the days on which no Daily Duel could be dealt
// because the market had no snapshot: those days do not break a streak. One query, so a profile costs no more.
export const dailyDaysSql = `SELECT day, 0 AS void FROM games WHERE address=? AND mode='daily' AND finished IS NOT NULL AND ${playedSql}
  UNION ALL SELECT day, 1 FROM void_days ORDER BY 1`;
/** Splits dailyDaysSql rows into {dailyDays, voidDays}. */
export const dailyDaysFrom = rows => ({dailyDays:rows.filter(r => !r.void).map(r => r.day), voidDays:rows.filter(r => r.void).map(r => r.day)});
// Day b follows day a in a streak when a Daily Duel could not be played on any day between them.
function follows(a, b, voids) {
  const gap = daysBetween(a, b);
  if (gap < 1 || gap - 1 > voids.size) return false;
  for (let i = 1; i < gap; i++) if (!voids.has(new Date(Date.parse(a) + i * 86_400_000).toISOString().slice(0,10))) return false;
  return true;
}
// A place among a day's best counts once the day is closed (binds: the wallet, then openDaysFrom), with at least
// `size` players and one right answer. Until the final round of 2026 it was judged the moment a game finished,
// so the first three to play held a podium whatever they scored, and the badge stays for good.
// Each count stops at `size` rows of the index daily_rank, so a busy day costs no more than a quiet one.
// Only the wallet's three latest closed Daily Duels are judged. A place is kept once it is seen (badgesFrom), and
// every finished game works the profile out and saves it, so a day is judged within the next duel or two and
// never needs judging again. Judging all of them cost a player outside the top ten about 28 rows for every
// Daily Duel they had ever played, on every opening of the app: 1,070 rows after a month (audit, 15 Dec).
const PLACED_DUELS = 3;
const placedSql = size => `SELECT 1 FROM (SELECT day, points, score FROM games WHERE address=?1 AND mode='daily' AND finished IS NOT NULL AND day<?2
      ORDER BY day DESC LIMIT ${PLACED_DUELS}) g WHERE g.score>0
    AND (SELECT COUNT(*) FROM (SELECT 1 FROM games o WHERE o.mode='daily' AND o.day=g.day AND o.finished IS NOT NULL LIMIT ${size})) >= ${size}
    AND (SELECT COUNT(*) FROM (SELECT 1 FROM games o WHERE o.mode='daily' AND o.day=g.day AND o.finished IS NOT NULL AND o.points>g.points LIMIT ${size})) < ${size}`;
// A Daily Duel podium: three or more players that day.
export const podiumSql = placedSql(3) + ' LIMIT 1';
// The 0.9.5 badges that need other tables: a Daily Duel top ten (ten or more players), anything shared,
// a challenge sent by name, and a challenge from someone else played.
const factParts = {
  topTen:`EXISTS(${placedSql(10)})`,
  shared:'(EXISTS(SELECT 1 FROM game_shares WHERE address=?1) OR EXISTS(SELECT 1 FROM duel_challenges WHERE address=?1))',
  challenged:'EXISTS(SELECT 1 FROM challenge_invites WHERE from_address=?1)',
  tookChallenge:`EXISTS(SELECT 1 FROM games g JOIN duel_challenges c ON c.code=g.challenge
    WHERE g.address=?1 AND g.finished IS NOT NULL AND c.address<>?1)`};
// A badge once held is kept whatever happens later (see badgesFrom), so nothing is looked up for it again:
// the home screen works the profile out on every open, and these look-ups were a good part of what it read.
/** The badge look-ups a profile still needs. */
export function badgeChecks(user) {
  const held = savedBadges(user);
  return {podium:!held.has('podium'), rival:!held.has('rival'), topTen:!held.has('top_ten'), shared:!held.has('show_off'),
    challenged:!held.has('challenger'), tookChallenge:!held.has('game_on')};
}
/** One query for the facts still needed, as [sql, ...values to bind]; null when a player holds all four badges. */
export function badgeFactsFor(checks, address, now) {
  const need = Object.keys(factParts).filter(key => checks[key]);
  if (!need.length) return null;
  return ['SELECT ' + need.map(key => `${factParts[key]} AS ${key}`).join(', '), address, ...(checks.topTen ? [openDaysFrom(now)] : [])];
}
// Won a challenge: beat the friend who sent it, or a friend who took yours.
// Each half starts from the player's own rows (the challenges they played, the challenges they made:
// a challenge is always made from its owner's game), so it never walks the whole games table.
export const rivalSql = `SELECT 1 WHERE EXISTS(SELECT 1 FROM games f JOIN duel_challenges c ON c.code=f.challenge JOIN games o ON o.id=c.game_id
    WHERE f.address=?1 AND f.challenge IS NOT NULL AND f.finished IS NOT NULL AND f.points>o.points)
  OR EXISTS(SELECT 1 FROM duel_challenges c JOIN games o ON o.id=c.game_id JOIN games f ON f.challenge=c.code
    WHERE c.address=?2 AND o.address=?2 AND f.challenge IS NOT NULL AND f.finished IS NOT NULL AND o.points>f.points)`;

// Once earned, a badge stays (0.9.5): a Daily Duel podium or top ten can be overtaken later that day, and
// nobody loses what the app already showed them. Seeker Genesis alone follows the wallet's current token.
function savedBadges(user) {
  try { return new Set(JSON.parse(user.badges ?? '[]')); } catch { return new Set(); }
}

export function longestDailyRun(days, voidDays = []) {
  const voids = new Set(voidDays);
  let best = 0, run = 0, last = null;
  for (const day of days.map(d => d.slice(0,10))) {
    run = last && follows(last, day, voids) ? run + 1 : 1;
    best = Math.max(best, run);
    last = day;
  }
  return best;
}

function earnedBadges(user, stats, {dailyDays = [], voidDays = [], podium = false, rival = false, facts = {}} = {}) {
  const streak = longestDailyRun(dailyDays, voidDays);
  return {first:stats.games > 0 || stats.bestEndless !== null, perfect:stats.perfectGames > 0,
    on_fire:stats.bestCombo >= 5, streak_3:streak >= 3, streak_7:streak >= 7, podium:!!podium,
    meme_lord:stats.memeHits >= 20, quick_draw:stats.quick > 0, endless_10:(stats.bestEndless ?? 0) >= 10,
    rival:!!rival, genesis:user.genesis === 1,
    regular:stats.games >= 5, veteran:stats.games >= 25, club_1k:stats.points >= 1000, club_10k:stats.points >= 10000,
    hat_trick:(stats.bestRun ?? 0) >= 3, on_target:(stats.bestScore ?? 0) >= 4, photo_finish:(stats.photoFinishes ?? 0) > 0,
    long_tail:(stats.tailHits ?? 0) > 0, top_ten:!!facts.topTen, meme_fan:(stats.memeGames ?? 0) > 0,
    show_off:!!facts.shared, challenger:!!facts.challenged, game_on:!!facts.tookChallenge};
}

// Once earned, a badge stays (0.9.5): a Daily Duel podium or top ten can be overtaken later that day, and
// nobody loses what the app already showed them. Seeker Genesis alone follows the wallet's current token.
export function badgesFrom(user, stats, extra = {}) {
  const earned = earnedBadges(user, stats, extra);
  const kept = savedBadges(user);
  return BADGES.filter(id => earned[id] || (id !== 'genesis' && kept.has(id)));
}

/** How far a player is towards each counted badge they don't hold yet: {id: [have, need]}. */
export function badgeProgress(held, stats, currentStreak) {
  const progress = {};
  const add = (id, have, need) => { if (!held.includes(id)) progress[id] = [Math.max(0, Math.min(have ?? 0, need)), need]; };
  add('regular', stats.games, 5); add('veteran', stats.games, 25);
  add('club_1k', stats.points, 1000); add('club_10k', stats.points, 10000);
  add('hat_trick', stats.bestRun, 3); add('on_fire', stats.bestCombo, 5);
  add('streak_3', currentStreak, 3); add('streak_7', currentStreak, 7);
  add('meme_lord', stats.memeHits, 20); add('endless_10', stats.bestEndless, 10);
  return progress;
}

/** Days in a row with a finished Daily Duel, ending today or yesterday; 0 once a day is missed. A day without a market (voidDays) is not a miss. */
export function currentDailyRun(days, today, voidDays = []) {
  const voids = new Set(voidDays);
  const list = [...new Set(days.map(d => d.slice(0,10)))].sort();
  if (!list.length || (list.at(-1) !== today && !follows(list.at(-1), today, voids))) return 0;
  let run = 1;
  for (let i = list.length - 1; i > 0 && follows(list[i-1], list[i], voids); i--) run++;
  return run;
}

// The streak counts Daily Duels played, not app opens. Until 0.9.2 it counted sign-ins; that
// best_streak is kept, so no player's best goes down.
export function profileResponse(address, displayName, user, stats, now, extra = {}) {
  const days = extra.dailyDays ?? [], voids = extra.voidDays ?? [];
  const currentStreak = currentDailyRun(days, dayOf(now), voids);
  const badges = badgesFrom(user, stats, extra);
  // The last seven UTC days, oldest first: whether a Daily Duel was finished that day (the profile's streak dots).
  const played = new Set(days.map(d => d.slice(0,10)));
  const week = Array.from({length:7}, (_, i) => played.has(new Date(Date.parse(dayOf(now)) - (6 - i) * 86400000).toISOString().slice(0,10)));
  return {address, displayName, currentStreak,
    bestStreak:Math.max(user.best_streak ?? 0, longestDailyRun(days, voids)), genesis:user.genesis===1, games:stats.games, points:stats.points,
    accuracy:stats.games ? stats.correct * 20 / stats.games : null, perfectGames:stats.perfectGames,
    bestEndless:stats.bestEndless ?? null, badges, progress:badgeProgress(badges, stats, currentStreak), week,
    // 0.9.6: the most points in one Free play and one Meme only game, for the result card of those modes.
    bestPoints:{classic:stats.bestClassic ?? null, meme:stats.bestMeme ?? null}};
}

// A finished Free play or Meme only game prints the player's best in that mode and their accuracy: neither counts
// for the week, so the week's rank and points said nothing there (and read "0" right after a good game).
export const recordFor = (game, player) => game.mode==='free' && game.kind!=='endless'
  ? {best:player.bestPoints[game.kind ?? 'classic'] ?? null, accuracy:player.accuracy} : null;

export function profile(db, address, now) {
  const user = db.prepare('SELECT * FROM profiles WHERE address=?').get(address);
  if (!user) throw notFound();
  const checks = badgeChecks(user), facts = badgeFactsFor(checks,address,now);
  const extra = {...dailyDaysFrom(db.prepare(dailyDaysSql).all(address)),
    podium:checks.podium && !!db.prepare(podiumSql).get(address,openDaysFrom(now)),
    rival:checks.rival && !!db.prepare(rivalSql).get(address,address),
    facts:facts ? db.prepare(facts[0]).get(...facts.slice(1)) : {}};
  return profileResponse(address,publicName(db,address,now),user,db.prepare(statsSql).get(address),now,extra);
}

function visibleToken(coin) {
  const {cap, price, change24h, rank, volume, sol, ...publicFields} = coin;
  return publicFields;
}
const statsOf = coin => ({price:coin.price ?? null, change24h:coin.change24h ?? null, rank:coin.rank ?? null});

// The trial duel (0.9.6): one matchup anyone can open before signing in, answered on the phone, so it comes
// with its market caps. It is dealt from the latest pool without the tokens of that day's Daily Duel: those
// five answers are the same for every player and must stay unseen until played. One matchup a day.
// The latest snapshot is the one with the last day: day is the primary key, so this reads one row. Ordered by
// the time it was taken, it read and sorted every snapshot ever saved, on every opening of the app.
export const latestSnapshotSql = 'SELECT * FROM snapshots ORDER BY day DESC LIMIT 1';
export const dailyPairsSql = 'SELECT pairs FROM daily_duels WHERE day=?';
export const dailyTokens = (coins, day) => (makePairs(coins,seededRandom(day)) ?? []).flat();
export function demoDuel(snapshot, dealt) {
  if (!snapshot) return null;
  const coins = JSON.parse(snapshot.coins);
  const secret = new Set([...(dealt ? JSON.parse(dealt.pairs).flat() : []), ...dailyTokens(coins,snapshot.day)]);
  const pair = openingPair(coins.filter(c => !secret.has(c.id)), seededRandom(snapshot.day + '/trial'));
  if (!pair) return null;
  const [left,right] = pair.map(id => coins.find(c => c.id===id));
  return {snapshotAt:snapshot.taken, left:visibleToken(left), right:visibleToken(right), leftCap:left.cap, rightCap:right.cap,
    leftStats:statsOf(left), rightStats:statsOf(right), winnerId:left.cap > right.cap ? left.id : right.id,
    differencePct:Math.abs(left.cap-right.cap)/Math.min(left.cap,right.cap)*100};
}
export function demo(db) {
  const snapshot = db.prepare(latestSnapshotSql).get();
  const duel = demoDuel(snapshot, snapshot && db.prepare(dailyPairsSql).get(snapshot.day));
  if (!duel) throw unavailable();
  return duel;
}

// The home screen's fanned hand: a fixed line-up first (Solana, Seeker, then the majors
// and a meme), topped up with the largest Solana tokens if any of them is missing that day.
export const showcaseIds = ['solana','seeker','ethereum','bitcoin','pepe'];
export function showcaseFrom(row) {
  if (!row) return [];
  const coins = JSON.parse(row.coins);
  const first = showcaseIds;
  return [...coins.filter(c => first.includes(c.id)).sort((a,b) => first.indexOf(a.id) - first.indexOf(b.id)),
    ...coins.filter(c => c.sol && c.image && !first.includes(c.id)).sort((a,b) => b.cap - a.cap)]
    .slice(0,10).map(visibleToken);
}
export const showcaseSql = 'SELECT coins FROM snapshots ORDER BY day DESC LIMIT 1';

function snapshotCoins(db, game) {
  const snapshot = db.prepare('SELECT * FROM snapshots WHERE day=?').get(game.day);
  return {date:snapshot.taken,coins:new Map(JSON.parse(snapshot.coins).map(c => [c.id,c]))};
}

export function detailedAnswers(game, coins) {
  const pairs = JSON.parse(game.pairs);
  const timings = JSON.parse(game.timings ?? '[]');
  let run = 0;
  return JSON.parse(game.answers).map((selectedId,i) => {
    const [left,right] = pairs[i].map(id => coins.get(id));
    const winnerId = left.cap > right.cap ? left.id : right.id;
    const differencePct = Math.abs(left.cap-right.cap)/Math.min(left.cap,right.cap)*100;
    const elapsedMs = timings[i] ?? null, correct = winnerId===selectedId;
    run = correct ? run + 1 : 0;
    const multiplier = comboOn(game) ? comboMultiplier(run) : 1;
    return {index:i+1,left:visibleToken(left),right:visibleToken(right),leftCap:left.cap,rightCap:right.cap,
      leftStats:statsOf(left),rightStats:statsOf(right),selectedId,winnerId,correct,differencePct,
      elapsedMs,timedOut:selectedId===null,multiplier,points:Math.round(answerPoints(correct,elapsedMs) * multiplier)};
  });
}

// Today's Daily Duel for one wallet: available, active or completed with its rank
// among the players who have finished it so far.
export function dailySummary(key, game, standing, players = null) {
  if (!game) return {day:key, status:'available', gameId:null, score:null, points:null, rank:null, players};
  return {day:key, status:game.finished ? 'completed' : 'active', gameId:game.id, score:game.score,
    points:game.points, rank:game.finished ? standing?.rank ?? null : null, players};
}
export const dailyGameSql = "SELECT * FROM games WHERE address=? AND mode='daily' AND day=?";
/** Yesterday's Daily Duel (UTC), for the "Yesterday" line on the home screen. */
export const yesterdayKey = now => snapshotKey(new Date(Date.parse(now) - 86_400_000).toISOString());
/** The winner of a day's board (first by points, then address, like the board), with the field size. */
// A wallet plays a day's Daily Duel once, so the board needs no totals: the index daily_rank is already in
// board order, and the winner is its first row.
export const dailyLeaderSql = (key, now) => [`SELECT g.address, n.label AS displayName, g.score AS correct,
    (SELECT players FROM daily_counts WHERE day=?1) AS players
  FROM (SELECT address, score FROM games WHERE mode='daily' AND day=?1 AND finished IS NOT NULL ORDER BY points DESC, address LIMIT 1) g
  LEFT JOIN player_names n ON n.address=g.address AND (n.valid_until IS NULL OR n.valid_until>?2)`, key, Date.parse(now)];
/** Null when nobody finished yesterday's duel; rank and score are null when this player skipped it. */
export function yesterdaySummary(key, standing, leader) {
  if (!leader?.players) return null;
  const played = standing?.rank != null;
  return {day:key, players:leader.players, best:leader.correct, bestName:leader.displayName ?? null, bestAddress:leader.address,
    rank:played ? standing.rank : null, score:played ? standing.correct : null};
}
// How many players have finished a day's Daily Duel: kept in daily_counts, one row a day.
export const dailyPlayersSql = "SELECT coalesce((SELECT players FROM daily_counts WHERE day=?),0) AS n";

/** Right (true) or wrong (false) for each answered round, judged on the game's own snapshot. */
export function answerMarks(game, coins) {
  const pairs = JSON.parse(game.pairs);
  return JSON.parse(game.answers).map((choice, i) => {
    if (choice === null) return false;
    const other = pairs[i].find(id => id !== choice);
    return (coins.get(choice)?.cap ?? 0) > (coins.get(other)?.cap ?? 0);
  });
}

function ownGame(db,id,address) {
  const game = db.prepare('SELECT * FROM games WHERE id=? AND address=?').get(id,address);
  if (!game) throw notFound();
  return game;
}

// A Daily Duel left unfinished past its deadline is closed the first time it is touched (on the hosted server
// the cron closes it within minutes of the deadline). Tried again while an answer keeps landing in between.
function settled(db,game,now) {
  for (let tries=0; game && staleDaily(game,now) && tries<6; tries++) {
    db.prepare(closeDailySql).run(...closedDaily(game));
    game=db.prepare('SELECT * FROM games WHERE id=?').get(game.id);
  }
  return game;
}
/** Closes every Daily Duel past its deadline; returns how many there were. */
export function closeStaleDailies(db,now) {
  const stale=db.prepare(staleDailiesSql).all(...staleDailiesArgs(now));
  for (const game of stale) settled(db,game,now);
  return stale.length;
}

function active(db,address,now) {
  const game=db.prepare("SELECT * FROM games WHERE address=? AND phase<>'result' ORDER BY started DESC, rowid DESC LIMIT 1").get(address);
  return game && staleDaily(game,now) ? (settled(db,game,now), null) : game;
}

// Same extras as the hosted API: the challenge rival, and on the result the game's challenge code and badges.
function extrasFor(db,game,now) {
  const extra = {};
  if (game.challenge) {
    const row = db.prepare(`SELECT g.address,g.score,g.points,n.label FROM duel_challenges c JOIN games g ON g.id=c.game_id
      LEFT JOIN player_names n ON n.address=g.address AND (n.valid_until IS NULL OR n.valid_until>?) WHERE c.code=?`).get(Date.parse(now),game.challenge);
    extra.challenge = row ? {code:game.challenge, rival:{address:row.address,displayName:row.label ?? null,score:row.score,points:row.points}} : null;
  }
  if (game.phase==='result') {
    extra.challengeCode = db.prepare('SELECT code FROM duel_challenges WHERE game_id=?').get(game.id)?.code ?? null;
    const player = profile(db,game.address,now);
    extra.badges = player.badges;
    extra.record = recordFor(game,player);
  }
  return extra;
}

// The weekly standing comes only with a finished game (the last answer and the result): a game counts once
// it is finished, and while it is on the app keeps the standing it got with the home screen (every release
// reads "weekly" on a game as optional). Working it out on each of a game's eleven responses was most of
// the database's daily read budget.
export const standingDue = game => !!game.finished || game.phase==='result';
export function viewGame(db,game,now) {
  const {date,coins}=snapshotCoins(db,game);
  return gameResponse(game, date, coins, standingDue(game) ? weekly(db,game.address,now) : undefined, now, extrasFor(db,game,now));
}

// extra carries the challenge rival, the game's own challenge code and, on the result, the badges.
export function gameResponse(game, date, coins, standing, now, extra = {}) {
  const [left,right]=JSON.parse(game.pairs)[game.position-1].map(id=>visibleToken(coins.get(id)));
  const remainingMs=game.phase==='question' && game.asked ?
    Math.max(0,TIME_LIMIT_MS-(Date.parse(now)-Date.parse(game.asked))) : null;
  const kind=game.kind ?? 'classic';
  return {...extra,id:game.id,address:game.address,mode:game.mode,kind,rounds:kind==='endless'?null:5,combo:comboOn(game),run:game.run ?? 0,
    status:game.finished?'completed':'active',phase:game.phase,index:game.position,
    score:game.score,points:game.points,startedAt:game.started,finishedAt:game.finished,snapshotAt:date,
    question:{left,right,timeLimitMs:game.asked?TIME_LIMIT_MS:null,remainingMs},
    answers:detailedAnswers(game,coins),weekly:standing};
}

export const getGame = (db,id,address,now) => viewGame(db,settled(db,ownGame(db,id,address),now),now);

export function home(db,address,now) {
  const current=active(db,address,now);
  const key=snapshotKey(now);
  const daily=db.prepare(dailyGameSql).get(address,key);
  const own=profile(db,address,now);
  const seekerId=db.prepare('SELECT seeker_id FROM profiles WHERE address=?').get(address)?.seeker_id;
  // Same as the hosted ownProfile: whether the player hides their Seeker ID behind another name.
  // The game in progress carries the standing worked out for the home screen, like the hosted home.
  const standing=weekly(db,address,now);
  return {profile:{...own,skrHidden:!!seekerId && own.displayName!==seekerId},weekly:standing,activeGame:current?{...viewGame(db,current,now),weekly:standing}:null,
    daily:dailySummary(key,daily,daily?.finished ? weekly(db,address,now,'day') : null,db.prepare(dailyPlayersSql).get(key).n),
    yesterday:(() => { const [sql,...args] = dailyLeaderSql(yesterdayKey(now),now);
      return yesterdaySummary(yesterdayKey(now),weekly(db,address,now,'yesterday'),db.prepare(sql).get(...args)); })(),
    // Challenges by name live only on the hosted server; the LAN gateway has none to show.
    showcase:showcaseFrom(db.prepare(showcaseSql).get()),incoming:[]};
}

export function validMode(mode) {
  if (mode===undefined || mode===null) return 'free';
  if (!MODES.includes(mode)) throw new ApiError(400,'invalid_mode','Unknown game mode.');
  return mode;
}
// The Daily Duel is always Classic.
export function validKind(kind, mode) {
  if (kind===undefined || kind===null) return 'classic';
  if (!KINDS.includes(kind) || (mode==='daily' && kind!=='classic')) throw new ApiError(400,'invalid_kind','Unknown game kind.');
  return kind;
}
/** The day's pairs for a new free game of this kind, or null when the pool is too small. */
export function dealFor(kind, coins) {
  return makePairs(kind==='meme' ? memePool(coins) : coins, Math.random, kind);
}

// A request for the Daily Duel that is tied to a finished duel of an earlier day: the reply to that start was
// lost, the phone kept the request, and the day turned before it asked again. It gets today's duel, not
// yesterday's result (with the cron closing duels at 01:00 this is what a retry after a night finds).
export const pastDaily = (game, mode, now) => mode==='daily' && game.mode==='daily' && !!game.finished && game.day!==snapshotKey(now);

export async function startGame(db,markets,address,requestId,clock,requestedMode,requestedKind) {
  if (typeof requestId !== 'string' || requestId.length < 1 || requestId.length>128) {
    throw new ApiError(400,'invalid_request_id','A stable request ID is required.');
  }
  const mode=validMode(requestedMode);
  const kind=validKind(requestedKind,mode);
  const priorRequest=()=>db.prepare('SELECT game_id FROM game_requests WHERE address=? AND request_key=?').get(address,requestId);
  // A request replays its game; an unfinished game resumes; today's Daily Duel is played once.
  function existing() {
    const earlier=priorRequest();
    if (earlier) {
      const game=ownGame(db,earlier.game_id,address);
      if (!staleDaily(game,clock()) && !pastDaily(game,mode,clock())) return game;
      // The request's game is a Daily Duel past its deadline: close it, free this request and go on to a new game.
      settled(db,game,clock());
      db.prepare('DELETE FROM game_requests WHERE address=? AND request_key=?').run(address,requestId);
    }
    const open=active(db,address,clock()) ?? (mode==='daily' ? db.prepare(dailyGameSql).get(address,snapshotKey(clock())) : null);
    if (open) {
      db.prepare('INSERT INTO game_requests VALUES(?,?,?)').run(address,requestId,open.id);
      return open;
    }
  }
  const initial=transaction(db,existing);
  if (initial) return viewGame(db,initial,clock());
  // The Daily Duel needs today's market; the other modes play on the latest snapshot when today's cannot be read.
  const snapshot=await (mode!=='daily' && markets.playable ? markets.playable(kind) : markets.ensure());
  return transaction(db,()=>{
    const already=existing();
    const now=clock();
    if (already) return viewGame(db,already,now);
    if (mode==='daily' && dayOf(snapshot.taken) !== dayOf(now)) throw unavailable();
    const coins=JSON.parse(snapshot.coins);
    let pairs;
    if (mode==='daily') {
      const created=makePairs(coins,seededRandom(snapshot.day));
      if (!created) throw unavailable();
      db.prepare('INSERT OR IGNORE INTO daily_duels(day,pairs) VALUES(?,?)').run(snapshot.day,JSON.stringify(created));
      pairs=JSON.parse(db.prepare('SELECT pairs FROM daily_duels WHERE day=?').get(snapshot.day).pairs);
    } else {
      pairs=dealFor(kind,coins);
      if (!pairs) throw unavailable();
      const prev=db.prepare('SELECT pairs FROM games WHERE address=? ORDER BY started DESC,rowid DESC LIMIT 1').get(address);
      const normalized=p=>JSON.stringify(p.slice(0,5).map(pair=>[...pair].sort()));
      for (let i=0; prev && i<8 && normalized(JSON.parse(prev.pairs))===normalized(pairs); i++) pairs=dealFor(kind,coins) ?? pairs;
    }
    const id=crypto.randomUUID();
    db.prepare(`INSERT INTO games (id,address,day,started,finished,position,phase,pairs,answers,score,mode,points,asked,timings,kind,rules)
      VALUES(?,?,?,?,NULL,1,'question',?,'[]',0,?,0,?,'[]',?,?)`).run(id,address,snapshot.day,now,JSON.stringify(pairs),mode,now,kind,gameRules(mode,now));
    db.prepare('INSERT INTO game_requests VALUES(?,?,?)').run(address,requestId,id);
    return getGame(db,id,address,now);
  });
}

export function validIndex(index) {
  if (!Number.isInteger(index) || index<1 || index>ENDLESS_MAX) throw new ApiError(400,'invalid_index','Invalid question index.');
}
export function validChoice(tokenId) {
  if (tokenId!==null && typeof tokenId!=='string') throw new ApiError(400,'invalid_choice','Choose one of the displayed tokens.');
  return tokenId;
}

export function answerGame(db,id,address,{index,tokenId},now) {
  validIndex(index);
  validChoice(tokenId);
  // Closing a Daily Duel past its deadline is kept even when the request itself is refused below.
  transaction(db,()=>settled(db,ownGame(db,id,address),now));
  return transaction(db,()=>{
    const game=ownGame(db,id,address);
    const answers=JSON.parse(game.answers);
    if (index<=answers.length) return viewGame(db,game,now);
    if (game.phase!=='question' || game.position!==index) throw new ApiError(409,'unexpected_question','Refresh the current question.');
    const {coins}=snapshotCoins(db,game);
    const verdict=judge(game,coins,tokenId,now);
    answers.push(verdict.choice);
    const timings=[...JSON.parse(game.timings),verdict.elapsed];
    db.prepare(`UPDATE games SET phase='reveal',answers=?,timings=?,score=score+?,points=points+?,run=?,best_run=max(best_run,?),
      meme_hits=meme_hits+?,quick=quick+?,tail_hits=tail_hits+?,finished=? WHERE id=?`)
      .run(JSON.stringify(answers),JSON.stringify(timings),verdict.correct?1:0,verdict.points,verdict.run,verdict.run,
        verdict.memeHit,verdict.quick,verdict.tailHit,finishesGame(game,index,verdict.correct)?now:null,id);
    return getGame(db,id,address,now);
  });
}

/** After a reveal: an Endless run deals one more matchup, or ends when the pool runs out. */
export function advance(game, coins, now) {
  let pairs = game.pairs, finished = game.finished;
  const list = JSON.parse(pairs);
  if (!finished && (game.kind ?? 'classic')==='endless' && list.length <= game.position) {
    const pair = nextPair(coins(), list);
    if (pair) pairs = JSON.stringify([...list, pair]); else finished = now;
  }
  return {pairs, finished};
}

export function nextQuestion(db,id,address,index,now) {
  validIndex(index);
  transaction(db,()=>settled(db,ownGame(db,id,address),now));
  return transaction(db,()=>{
    const game=ownGame(db,id,address);
    if (index<game.position || game.phase==='result') return viewGame(db,game,now);
    if (game.position!==index || game.phase!=='reveal') throw new ApiError(409,'unexpected_question','Answer the current question first.');
    const {pairs,finished}=advance(game,()=>[...snapshotCoins(db,game).coins.values()],now);
    db.prepare('UPDATE games SET position=?,phase=?,asked=?,pairs=?,finished=? WHERE id=?')
      .run(finished?index:index+1,finished?'result':'question',now,pairs,finished,id);
    return getGame(db,id,address,now);
  });
}

function canSeeToday(db,address,now) {
  return !!db.prepare('SELECT 1 FROM games WHERE address=? AND finished>=? LIMIT 1').get(address,dayOf(now)+'T00:00:00.000Z');
}

export function history(db,address,viewer,now,{offset,limit}) {
  if (!db.prepare('SELECT 1 FROM profiles WHERE address=?').get(address)) throw notFound();
  const own=address===viewer;
  const unlocked=own || canSeeToday(db,viewer,now);
  const dailyDone={has:day=>!!db.prepare(finishedDailySql).get(viewer,day)};
  const where=' WHERE g.address=?' + (own ? '' : ' AND g.finished IS NOT NULL');
  const total=db.prepare('SELECT COUNT(*) AS n FROM games g'+where).get(address).n;
  const snapshots=new Map();
  const coinsOf=day=>snapshots.get(day) ?? snapshots.set(day,snapshotCoins(db,{day}).coins).get(day);
  const games=db.prepare('SELECT g.*,s.taken FROM games g JOIN snapshots s ON g.day=s.day'+where+' ORDER BY g.started DESC,g.rowid DESC LIMIT ? OFFSET ?')
    .all(address,limit,offset).map(g=>({id:g.id,mode:g.mode,kind:g.kind,challenge:g.challenge,rounds:g.kind==='endless'?null:5,status:g.finished?'completed':'active',startedAt:g.started,finishedAt:g.finished,score:g.score,points:g.points,
      answered:JSON.parse(g.answers).length,marks:answerMarks(g,coinsOf(g.day)),snapshotAt:g.taken,canReview:canReview(g,own,unlocked,dailyDone,now)}));
  return {games,total,nextOffset:nextOffset(offset,limit,total)};
}

export function review(db,id,viewer,now) {
  const game=db.prepare('SELECT * FROM games WHERE id=? AND finished IS NOT NULL').get(id);
  if (!game) throw notFound();
  if (game.address!==viewer) {
    if (game.mode==='daily') { if (dailyOpen(game,now) && !db.prepare(finishedDailySql).get(viewer,game.day)) throw dailyLocked(game,now); }
    else if (dayOf(game.finished)===dayOf(now) && !canSeeToday(db,viewer,now)) throw freeLocked();
  }
  const {date,coins}=snapshotCoins(db,game);
  return {id:game.id,address:game.address,mode:game.mode,kind:game.kind ?? 'classic',score:game.score,points:game.points,startedAt:game.started,finishedAt:game.finished,snapshotAt:date,answers:detailedAnswers(game,coins)};
}
