import { dayOf, nextOffset, ApiError } from '../../server/util.mjs';
import { makePairs, seededRandom, snapshotKey, unavailable } from '../../server/markets.mjs';
import { advance, answerMarks, dailyDaysSql, dailyDaysFrom, dailyGameSql, dailyPlayersSql, dailyLeaderSql, dailySummary, yesterdayKey, yesterdaySummary, dealFor, detailedAnswers, emptyStanding,
  finishesGame, gameResponse, gameRules, judge, period, podiumSql, profileResponse, recordFor, rivalSql, badgeChecks, badgeFactsFor, showcaseFrom, showcaseSql, statsSql,
  standingDue, boardSql, validChoice, validIndex, validKind, validMode,
  canReview, closeDailySql, closedDaily, dailyLocked, dailyOpen, finishedDailySql, freeLocked, openDaysFrom, staleDaily,
  dailyPairsSql, demoDuel, latestSnapshotSql, pastDaily, staleDailiesArgs, staleDailiesSql } from '../../server/game.mjs';
import { challengeCode, incomingChallenges, rivalOf } from './challenges.mjs';

const notFound = () => new ApiError(404, 'not_found', 'Not found.');
const activeSql = "SELECT * FROM games WHERE address=? AND phase<>'result' ORDER BY started DESC, rowid DESC LIMIT 1";

export async function weekly(db, address, now, name='week', genesisOnly=false) {
  const {standing,start} = period(name,now,genesisOnly);
  const result = await db.prepare(standing).bind(start, start, address, Date.parse(now)).first();
  if (result) return result;
  const named = await db.prepare('SELECT label FROM player_names WHERE address=? AND (valid_until IS NULL OR valid_until>?)')
    .bind(address,Date.parse(now)).first();
  return emptyStanding(address,named?.label ?? null);
}

export async function leaderboard(db, address, name, now, {offset,limit}, genesisOnly=false) {
  const {sql,count:countSql,start} = period(name,now,genesisOnly);
  const [page, count, own] = await Promise.all([
    db.prepare(boardSql(sql)).bind(start,limit,offset,Date.parse(now)).all(),
    db.prepare(countSql).bind(start).first(),
    weekly(db,address,now,name,genesisOnly)
  ]);
  return {rows:await withBadges(db,page.results,now),own,total:count.n,nextOffset:nextOffset(offset,limit,count.n)};
}

// Rows show the badges saved with each profile (see profile()). Working them out takes six queries a player,
// too many for a whole page, so only a few players never saved yet are worked out here.
const BADGE_FILLS = 4;
async function withBadges(db, rows, now) {
  if (!rows.length) return rows;
  const saved = new Map((await db.prepare(`SELECT address,badges FROM profiles WHERE address IN (${rows.map(() => '?').join(',')})`)
    .bind(...rows.map(r => r.address)).all()).results.map(r => [r.address, r.badges]));
  const missing = rows.filter(r => saved.get(r.address) == null).slice(0, BADGE_FILLS);
  await Promise.all(missing.map(r => profile(db,r.address,now).then(p => saved.set(r.address, JSON.stringify(p.badges)))));
  return rows.map(r => ({...r, badges:JSON.parse(saved.get(r.address) ?? '[]')}));
}

export async function profile(db, address, now) {
  const [user, named, stats, days] = await Promise.all([
    db.prepare('SELECT * FROM profiles WHERE address=?').bind(address).first(),
    db.prepare('SELECT label FROM player_names WHERE address=? AND (valid_until IS NULL OR valid_until>?)').bind(address,Date.parse(now)).first(),
    db.prepare(statsSql).bind(address).first(),
    db.prepare(dailyDaysSql).bind(address).all(),
  ]);
  if (!user) throw notFound();
  // Only the badges the player does not hold yet are looked up (see badgeChecks).
  const checks = badgeChecks(user), factsSql = badgeFactsFor(checks,address,now);
  const [podium, rival, facts] = await Promise.all([
    checks.podium ? db.prepare(podiumSql).bind(address,openDaysFrom(now)).first() : null,
    checks.rival ? db.prepare(rivalSql).bind(address,address).first() : null,
    factsSql ? db.prepare(factsSql[0]).bind(...factsSql.slice(1)).first() : null,
  ]);
  const response = profileResponse(address,named?.label ?? null,user,stats,now,
    {...dailyDaysFrom(days.results), podium:!!podium, rival:!!rival, facts:facts ?? {}});
  const badges = JSON.stringify(response.badges);
  if (badges !== user.badges) await db.prepare('UPDATE profiles SET badges=? WHERE address=?').bind(badges,address).run();
  return response;
}

/** The caller's own profile, which also says whether they hide their Seeker ID behind another name. */
export async function ownProfile(db, address, now) {
  const [player, row] = await Promise.all([profile(db,address,now),
    db.prepare('SELECT seeker_id FROM profiles WHERE address=?').bind(address).first()]);
  return {...player, skrHidden: !!row?.seeker_id && player.displayName !== row.seeker_id};
}

async function ownGame(db,id,address) {
  const row = await db.prepare('SELECT * FROM games WHERE id=? AND address=?').bind(id,address).first();
  if (!row) throw notFound();
  return row;
}

// A Daily Duel left unfinished past its deadline (see dailyDeadline) is closed by the cron within minutes of
// it (closeStaleDailies), or before that the first time it is touched. The close takes the game as it was
// read (closeDailySql): when an answer landed in between it changes nothing and is tried again on the new row.
async function settled(db, game, now) {
  for (let tries = 0; game && staleDaily(game, now) && tries < 6; tries++) {
    await db.prepare(closeDailySql).bind(...closedDaily(game)).run();
    game = await db.prepare('SELECT * FROM games WHERE id=?').bind(game.id).first();
  }
  return game;
}
// The cron, in the hour after the deadline: every Daily Duel left unfinished is closed, so the day's board and
// the week's totals are final by 01:15 UTC. Left to the first touch, a duel abandoned on Sunday changed last
// week's board whenever its player next opened the app. Reads the unfinished games only: staleDailiesSql
// names the index open_games.
export async function closeStaleDailies(db, now) {
  const {results} = await db.prepare(staleDailiesSql).bind(...staleDailiesArgs(now)).all();
  for (const game of results) await settled(db, game, now);
  return results.length;
}

// The cron's daily tidy-up: a start request is kept so that a start sent twice gets one game, which matters
// for seconds; two days after its game finished nothing asks for it again, and the table grew by a row a game.
export const REQUESTS_KEPT_MS = 2 * 86_400_000;
export const tidyRequests = (db, now) => db.prepare(`DELETE FROM game_requests WHERE EXISTS
  (SELECT 1 FROM games g WHERE g.id=game_requests.game_id AND g.finished<?)`)
  .bind(new Date(Date.parse(now) - REQUESTS_KEPT_MS).toISOString()).run();

async function snapshot(db, game) {
  const row = await db.prepare('SELECT taken, coins FROM snapshots WHERE day=?').bind(game.day).first();
  return {taken:row.taken,coins:new Map(JSON.parse(row.coins).map(coin=>[coin.id,coin]))};
}

// A challenge game shows the rival's score; the result also brings the game's own
// challenge code (if one was sent) and the player's badges, so the app can spot a new one.
async function extrasFor(db, game, now) {
  const extra = {};
  await Promise.all([
    game.challenge ? rivalOf(db,game.challenge,now).then(r => { extra.challenge = r; }) : null,
    game.phase==='result' ? db.prepare('SELECT code FROM duel_challenges WHERE game_id=?').bind(game.id).first()
      .then(r => { extra.challengeCode = r?.code ?? null; }) : null,
    game.phase==='result' ? profile(db,game.address,now).then(p => { extra.badges = p.badges; extra.record = recordFor(game,p); }) : null,
  ]);
  return extra;
}

// The weekly standing comes only with a finished game (see viewGame in server/game.mjs): it reads the week's
// games, and on every response of every game it was most of the database's daily read budget.
export async function viewGame(db, game, now) {
  const [snap,standing,extra] = await Promise.all([snapshot(db,game),
    standingDue(game) ? weekly(db,game.address,now) : undefined, extrasFor(db,game,now)]);
  return gameResponse(game,snap.taken,snap.coins,standing,now,extra);
}

// The trial duel before sign-in (see demoDuel): two rows read, no session.
export async function demo(db) {
  const snapshot = await db.prepare(latestSnapshotSql).first();
  const duel = demoDuel(snapshot, snapshot && await db.prepare(dailyPairsSql).bind(snapshot.day).first());
  if (!duel) throw unavailable();
  return duel;
}

export async function getGame(db,id,address,now) {
  return viewGame(db,await settled(db,await ownGame(db,id,address),now),now);
}

export async function home(db,address,now) {
  const key = snapshotKey(now);
  const [player,standing,active,daily,latest,incoming] = await Promise.all([
    ownProfile(db,address,now),weekly(db,address,now),db.prepare(activeSql).bind(address).first(),
    db.prepare(dailyGameSql).bind(address,key).first(),db.prepare(showcaseSql).first(),incomingChallenges(db,address,now)
  ]);
  // A stale Daily Duel changes the streak and the boards once it is closed, so the home screen is read again.
  if (active && staleDaily(active,now)) {
    await settled(db,active,now);
    return home(db,address,now);
  }
  let activeGame = null;
  if (active) {
    const {taken,coins} = await snapshot(db,active);
    activeGame = gameResponse(active,taken,coins,standing,now);
  }
  const yesterday = yesterdayKey(now);
  const [leaderSql, ...leaderArgs] = dailyLeaderSql(yesterday, now);
  const [dailyStanding, players, lastStanding, leader] = await Promise.all([daily?.finished ? weekly(db,address,now,'day') : null,
    db.prepare(dailyPlayersSql).bind(key).first(), weekly(db,address,now,'yesterday'), db.prepare(leaderSql).bind(...leaderArgs).first()]);
  return {profile:player,weekly:standing,activeGame,daily:dailySummary(key,daily,dailyStanding,players.n),
    yesterday:yesterdaySummary(yesterday,lastStanding,leader),showcase:showcaseFrom(latest),incoming};
}

export async function startGame(db,markets,address,requestId,clock,requestedMode,requestedKind,requestedChallenge) {
  if (typeof requestId!=='string' || !requestId.length || requestId.length>128) {
    throw new ApiError(400,'invalid_request_id','A stable request ID is required.');
  }
  const mode = validMode(requestedMode);
  const kind = validKind(requestedKind,mode);
  const code = requestedChallenge === undefined || requestedChallenge === null ? null : challengeCode(requestedChallenge);
  if (code && mode!=='free') throw new ApiError(400,'invalid_mode','A challenge is played as a free game.');
  const key = snapshotKey(clock());
  // Bind the request to an unfinished game, or for the Daily Duel to today's
  // existing duel, before touching the market feed.
  // Two look-ups by index (open_games, one_daily). Written as one condition over the wallet's games it read
  // the wallet's whole history on every start: 600 rows for a player with 600 games (audit, 15 Dec).
  const link = db.prepare(`INSERT OR IGNORE INTO game_requests (address,request_key,game_id)
    SELECT address,?1,id FROM (
      SELECT * FROM (SELECT address,id,0 AS done,started FROM games WHERE address=?2 AND phase<>'result' ORDER BY started DESC LIMIT 1)
      UNION ALL SELECT address,id,1,started FROM games WHERE ?3='daily' AND address=?2 AND mode='daily' AND day=?4 AND phase='result')
    ORDER BY done, started DESC LIMIT 1`).bind(requestId,address,mode,key);
  const find = db.prepare(`SELECT g.* FROM game_requests r JOIN games g ON g.id=r.game_id
    WHERE r.address=? AND r.request_key=? AND g.address=r.address`).bind(address,requestId);
  const [, bound] = await db.batch([link,find]);
  if (bound.results.length && (staleDaily(bound.results[0],clock()) || pastDaily(bound.results[0],mode,clock()))) {
    // The unfinished game is a Daily Duel past its deadline: close it, free this request and start over.
    // The same for a request still tied to a finished Daily Duel of an earlier day (see pastDaily).
    await settled(db,bound.results[0],clock());
    await db.prepare('DELETE FROM game_requests WHERE address=? AND request_key=?').bind(address,requestId).run();
    return startGame(db,markets,address,requestId,clock,requestedMode,requestedKind,requestedChallenge);
  }
  if (bound.results.length) return viewGame(db,bound.results[0],clock());
  if (code) return startChallenge(db,address,requestId,code,clock(),link,find);

  // The Daily Duel needs today's market; the other modes play on the latest snapshot when today's cannot be read.
  const market = await (mode!=='daily' && markets.playable ? markets.playable(kind) : markets.ensure());
  const now = clock();
  if (mode==='daily' && dayOf(market.taken)!==dayOf(now)) throw unavailable();
  const coins = JSON.parse(market.coins);
  let pairs;
  if (mode==='daily') {
    const created = makePairs(coins,seededRandom(market.day));
    if (!created) throw unavailable();
    const [, stored] = await db.batch([
      db.prepare('INSERT OR IGNORE INTO daily_duels(day,pairs) VALUES(?,?)').bind(market.day,JSON.stringify(created)),
      db.prepare('SELECT pairs FROM daily_duels WHERE day=?').bind(market.day),
    ]);
    pairs = JSON.parse(stored.results[0].pairs);
  } else {
    pairs = dealFor(kind,coins);
    if (!pairs) throw unavailable();
    const previous = await db.prepare('SELECT pairs FROM games WHERE address=? ORDER BY started DESC,rowid DESC LIMIT 1')
      .bind(address).first();
    const normalized = p=>JSON.stringify(p.slice(0,5).map(pair=>[...pair].sort()));
    if (previous) {
      const last = normalized(JSON.parse(previous.pairs));
      for (let i=0; i<8 && normalized(pairs)===last; i++) pairs=dealFor(kind,coins) ?? pairs;
    }
  }
  // A D1 batch is atomic. A competing start may have won during the fetch;
  // check the natural keys again before inserting or binding a game.
  const create = db.prepare(`INSERT INTO games (id,address,day,started,finished,position,phase,pairs,answers,score,mode,points,asked,timings,kind,rules)
    SELECT ?,?,?,?,NULL,1,'question',?,'[]',0,?,0,?,'[]',?,?
    WHERE NOT EXISTS (SELECT 1 FROM games WHERE address=? AND phase<>'result')
      AND NOT EXISTS (SELECT 1 FROM games WHERE ?='daily' AND address=? AND mode='daily' AND day=?)
      AND NOT EXISTS (SELECT 1 FROM game_requests WHERE address=? AND request_key=?)`)
    .bind(crypto.randomUUID(),address,market.day,now,JSON.stringify(pairs),mode,now,kind,gameRules(mode,now),
      address,mode,address,market.day,address,requestId);
  const [,, mapped] = await db.batch([create,link,find]);
  return viewGame(db,mapped.results[0],now);
}

// A challenge replays the sender's five pairs on the sender's snapshot and scoring rules.
async function startChallenge(db,address,requestId,code,now,link,find) {
  const sent = await db.prepare(`SELECT c.expires,g.address,g.day,g.pairs,g.kind,g.rules FROM duel_challenges c
    JOIN games g ON g.id=c.game_id WHERE c.code=?`).bind(code).first();
  if (!sent) throw notFound();
  if (sent.address===address) throw new ApiError(409,'own_challenge','This is your own challenge. Send it to a friend.');
  if (sent.expires<=now) throw new ApiError(410,'challenge_expired','This challenge has expired.');
  const create = db.prepare(`INSERT INTO games (id,address,day,started,finished,position,phase,pairs,answers,score,mode,points,asked,timings,kind,rules,challenge)
    SELECT ?,?,?,?,NULL,1,'question',?,'[]',0,'free',0,?,'[]',?,?,?
    WHERE NOT EXISTS (SELECT 1 FROM games WHERE address=? AND phase<>'result')
      AND NOT EXISTS (SELECT 1 FROM games WHERE address=? AND challenge=?)
      AND NOT EXISTS (SELECT 1 FROM game_requests WHERE address=? AND request_key=?)`)
    .bind(crypto.randomUUID(),address,sent.day,now,sent.pairs,now,sent.kind,sent.rules,code,address,address,code,address,requestId);
  const bindPlayed = db.prepare(`INSERT OR IGNORE INTO game_requests (address,request_key,game_id)
    SELECT address,?,id FROM games WHERE address=? AND challenge=? AND phase<>'result'`).bind(requestId,address,code);
  const [,,, mapped] = await db.batch([create,link,bindPlayed,find]);
  if (!mapped.results.length) throw new ApiError(409,'challenge_played','You already took this challenge.');
  return viewGame(db,mapped.results[0],now);
}

export async function answerGame(db,id,address,{index,tokenId},now) {
  validIndex(index);
  validChoice(tokenId);
  const game = await settled(db,await ownGame(db,id,address),now);
  if (index<=JSON.parse(game.answers).length) return viewGame(db,game,now);
  if (game.phase!=='question' || game.position!==index) throw new ApiError(409,'unexpected_question','Refresh the current question.');
  const {coins} = await snapshot(db,game);
  const verdict = judge(game,coins,tokenId,now);
  // Only the first committed choice wins. A duplicate never increments score
  // or moves an already-advanced question back to its reveal.
  // "finished" is set only by the answer that ends the game. SQLite rewrites every index that names a column
  // in SET, changed or not, and the triggers that keep the boards run on it: set to NULL on each answer it
  // was most of the 98 rows a Daily Duel wrote, against a daily allowance of 100,000 (audit, 15 Dec).
  // A game still in a question is never finished, so leaving it out changes nothing.
  const ends = finishesGame(game,index,verdict.correct);
  await db.prepare(`UPDATE games SET phase='reveal',answers=json_insert(answers,'$[#]',?),timings=json_insert(timings,'$[#]',?),
      score=score+?,points=points+?,run=?,best_run=max(best_run,?),meme_hits=meme_hits+?,quick=quick+?,tail_hits=tail_hits+?${ends ? ',finished=?' : ''}
    WHERE id=? AND address=? AND phase='question' AND position=? AND json_array_length(answers)=?`)
    .bind(verdict.choice,verdict.elapsed,verdict.correct?1:0,verdict.points,verdict.run,verdict.run,verdict.memeHit,verdict.quick,verdict.tailHit,
      ...(ends ? [now] : []),id,address,index,index-1).run();
  return getGame(db,id,address,now);
}

export async function nextQuestion(db,id,address,index,now) {
  validIndex(index);
  const current = await settled(db,await ownGame(db,id,address),now);
  if (current.position===index && current.phase==='reveal') {
    // An Endless run deals its next matchup here; the guard keeps a duplicate request from dealing twice.
    const needsPair = !current.finished && current.kind==='endless' && JSON.parse(current.pairs).length <= index;
    const coins = needsPair ? [...(await snapshot(db,current)).coins.values()] : null;
    const {pairs,finished} = advance(current,() => coins,now);
    // Only an Endless run that has no matchup left ends here; any other game keeps the "finished" it has.
    const ends = finished !== current.finished;
    await db.prepare(`UPDATE games SET position=?,phase=?,asked=?,pairs=?${ends ? ',finished=?' : ''} WHERE id=? AND address=? AND position=? AND phase='reveal'`)
      .bind(finished?index:index+1,finished?'result':'question',now,pairs,...(ends ? [finished] : []),id,address,index).run();
  }
  const game = await ownGame(db,id,address);
  if (game.phase!=='result' && game.position<=index) {
    throw new ApiError(409,'unexpected_question','Answer the current question first.');
  }
  return viewGame(db,game,now);
}

async function canSeeToday(db,address,now) {
  return !!await db.prepare('SELECT 1 FROM games WHERE address=? AND finished>=? LIMIT 1')
    .bind(address,dayOf(now)+'T00:00:00.000Z').first();
}

export async function history(db,address,viewer,now,{offset,limit}) {
  const own = address===viewer;
  const where = ' WHERE g.address=?' + (own ? '' : ' AND g.finished IS NOT NULL');
  const [player,unlocked,count,page] = await Promise.all([
    db.prepare('SELECT 1 FROM profiles WHERE address=?').bind(address).first(),
    own || canSeeToday(db,viewer,now),
    db.prepare('SELECT COUNT(*) AS n FROM games g'+where).bind(address).first(),
    db.prepare('SELECT g.*,s.taken FROM games g JOIN snapshots s ON g.day=s.day'+where+
      ' ORDER BY g.started DESC,g.rowid DESC LIMIT ? OFFSET ?').bind(address,limit,offset).all()
  ]);
  if (!player) throw notFound();
  // Another player's Daily Duel of a day still open: the viewer needs their own finished duel of that day.
  const openDays = own ? [] : [...new Set(page.results.filter(g=>g.finished && dailyOpen(g,now)).map(g=>g.day))];
  const dailyDone = new Set(openDays.length ? (await db.prepare(`SELECT day FROM games WHERE address=? AND mode='daily' AND finished IS NOT NULL
    AND day IN (${openDays.map(()=>'?').join(',')})`).bind(viewer,...openDays).all()).results.map(r=>r.day) : []);
  // One snapshot per distinct day on the page judges each round for the history marks.
  const days = [...new Set(page.results.map(g=>g.day))];
  const snaps = days.length ? (await db.prepare('SELECT day,coins FROM snapshots WHERE day IN ('+days.map(()=>'?').join(',')+')')
    .bind(...days).all()).results : [];
  const coinsByDay = new Map(snaps.map(r=>[r.day,new Map(JSON.parse(r.coins).map(c=>[c.id,c]))]));
  const games = page.results.map(g=>({id:g.id,mode:g.mode,kind:g.kind,challenge:g.challenge,rounds:g.kind==='endless'?null:5,status:g.finished?'completed':'active',startedAt:g.started,finishedAt:g.finished,
    score:g.score,points:g.points,answered:JSON.parse(g.answers).length,marks:answerMarks(g,coinsByDay.get(g.day) ?? new Map()),
    snapshotAt:g.taken,canReview:canReview(g,own,unlocked,dailyDone,now)}));
  return {games,total:count.n,nextOffset:nextOffset(offset,limit,count.n)};
}

export async function review(db,id,viewer,now) {
  const game = await db.prepare('SELECT * FROM games WHERE id=? AND finished IS NOT NULL').bind(id).first();
  if (!game) throw notFound();
  if (game.address!==viewer) {
    if (game.mode==='daily') {
      if (dailyOpen(game,now) && !await db.prepare(finishedDailySql).bind(viewer,game.day).first()) throw dailyLocked(game,now);
    } else if (dayOf(game.finished)===dayOf(now) && !await canSeeToday(db,viewer,now)) throw freeLocked();
  }
  const {taken,coins} = await snapshot(db,game);
  return {id:game.id,address:game.address,mode:game.mode,kind:game.kind ?? 'classic',score:game.score,points:game.points,startedAt:game.started,finishedAt:game.finished,
    snapshotAt:taken,answers:detailedAnswers(game,coins)};
}
