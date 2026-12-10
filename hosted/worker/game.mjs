import { dayOf, nextOffset, ApiError } from '../../server/util.mjs';
import { makePairs, seededRandom, snapshotKey, unavailable } from '../../server/markets.mjs';
import { answerMarks, dailyGameSql, dailyPlayersSql, dailySummary, detailedAnswers, emptyStanding, gameResponse, judge, period, profileResponse,
  showcaseFrom, showcaseSql, statsSql, validChoice, validIndex, validMode } from '../../server/game.mjs';

const notFound = () => new ApiError(404, 'not_found', 'Not found.');
const activeSql = "SELECT * FROM games WHERE address=? AND phase<>'result' ORDER BY started DESC, rowid DESC LIMIT 1";

export async function weekly(db, address, now, name='week') {
  const {sql,start} = period(name,now);
  const result = await db.prepare(sql + ' SELECT * FROM ranks WHERE address=?').bind(start, Date.parse(now), address).first();
  if (result) return result;
  const named = await db.prepare('SELECT label FROM player_names WHERE address=? AND (valid_until IS NULL OR valid_until>?)')
    .bind(address,Date.parse(now)).first();
  return emptyStanding(address,named?.label ?? null);
}

export async function leaderboard(db, address, name, now, {offset,limit}) {
  const {sql,filter,start} = period(name,now);
  const [page, count, own] = await Promise.all([
    db.prepare(sql + ' SELECT * FROM ranks ORDER BY points DESC, address LIMIT ? OFFSET ?')
      .bind(start,Date.parse(now),limit,offset).all(),
    db.prepare('SELECT COUNT(DISTINCT address) AS n FROM games WHERE ' + filter).bind(start).first(),
    weekly(db,address,now,name)
  ]);
  return {rows:page.results,own,total:count.n,nextOffset:nextOffset(offset,limit,count.n)};
}

export async function profile(db, address, now) {
  const [user, named, stats] = await Promise.all([
    db.prepare('SELECT * FROM profiles WHERE address=?').bind(address).first(),
    db.prepare('SELECT label FROM player_names WHERE address=? AND (valid_until IS NULL OR valid_until>?)').bind(address,Date.parse(now)).first(),
    db.prepare(statsSql).bind(address).first(),
  ]);
  if (!user) throw notFound();
  return profileResponse(address,named?.label ?? null,user,stats,now);
}

async function ownGame(db,id,address) {
  const row = await db.prepare('SELECT * FROM games WHERE id=? AND address=?').bind(id,address).first();
  if (!row) throw notFound();
  return row;
}

async function snapshot(db, game) {
  const row = await db.prepare('SELECT taken, coins FROM snapshots WHERE day=?').bind(game.day).first();
  return {taken:row.taken,coins:new Map(JSON.parse(row.coins).map(coin=>[coin.id,coin]))};
}

export async function viewGame(db, game, now) {
  const [snap,standing] = await Promise.all([snapshot(db,game),weekly(db,game.address,now)]);
  return gameResponse(game,snap.taken,snap.coins,standing,now);
}

export async function getGame(db,id,address,now) {
  return viewGame(db,await ownGame(db,id,address),now);
}

export async function home(db,address,now) {
  const key = snapshotKey(now);
  const [player,standing,active,daily,latest] = await Promise.all([
    profile(db,address,now),weekly(db,address,now),db.prepare(activeSql).bind(address).first(),
    db.prepare(dailyGameSql).bind(address,key).first(),db.prepare(showcaseSql).first()
  ]);
  let activeGame = null;
  if (active) {
    const {taken,coins} = await snapshot(db,active);
    activeGame = gameResponse(active,taken,coins,standing,now);
  }
  const [dailyStanding, players] = await Promise.all([daily?.finished ? weekly(db,address,now,'day') : null,
    db.prepare(dailyPlayersSql).bind(key).first()]);
  return {profile:player,weekly:standing,activeGame,daily:dailySummary(key,daily,dailyStanding,players.n),showcase:showcaseFrom(latest)};
}

export async function startGame(db,markets,address,requestId,clock,requestedMode) {
  if (typeof requestId!=='string' || !requestId.length || requestId.length>128) {
    throw new ApiError(400,'invalid_request_id','A stable request ID is required.');
  }
  const mode = validMode(requestedMode);
  const key = snapshotKey(clock());
  // Bind the request to an unfinished game, or for the Daily Duel to today's
  // existing duel, before touching the market feed.
  const link = db.prepare(`INSERT OR IGNORE INTO game_requests (address,request_key,game_id)
    SELECT address,?,id FROM games WHERE address=? AND (phase<>'result' OR (?='daily' AND mode='daily' AND day=?))
    ORDER BY phase='result', started DESC, rowid DESC LIMIT 1`).bind(requestId,address,mode,key);
  const find = db.prepare(`SELECT g.* FROM game_requests r JOIN games g ON g.id=r.game_id
    WHERE r.address=? AND r.request_key=? AND g.address=r.address`).bind(address,requestId);
  const [, bound] = await db.batch([link,find]);
  if (bound.results.length) return viewGame(db,bound.results[0],clock());

  const market = await markets.ensure();
  const now = clock();
  if (dayOf(market.taken)!==dayOf(now)) throw unavailable();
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
    pairs = makePairs(coins);
    if (!pairs) throw unavailable();
    const previous = await db.prepare('SELECT pairs FROM games WHERE address=? ORDER BY started DESC,rowid DESC LIMIT 1')
      .bind(address).first();
    const normalized = p=>JSON.stringify(p.map(pair=>[...pair].sort()));
    if (previous) {
      const last = normalized(JSON.parse(previous.pairs));
      for (let i=0; i<8 && normalized(pairs)===last; i++) pairs=makePairs(coins) ?? pairs;
    }
  }
  // A D1 batch is atomic. A competing start may have won during the fetch;
  // check the natural keys again before inserting or binding a game.
  const create = db.prepare(`INSERT INTO games (id,address,day,started,finished,position,phase,pairs,answers,score,mode,points,asked,timings)
    SELECT ?,?,?,?,NULL,1,'question',?,'[]',0,?,0,?,'[]'
    WHERE NOT EXISTS (SELECT 1 FROM games WHERE address=? AND phase<>'result')
      AND NOT EXISTS (SELECT 1 FROM games WHERE ?='daily' AND address=? AND mode='daily' AND day=?)
      AND NOT EXISTS (SELECT 1 FROM game_requests WHERE address=? AND request_key=?)`)
    .bind(crypto.randomUUID(),address,market.day,now,JSON.stringify(pairs),mode,now,address,mode,address,market.day,address,requestId);
  const [,, mapped] = await db.batch([create,link,find]);
  return viewGame(db,mapped.results[0],now);
}

export async function answerGame(db,id,address,{index,tokenId},now) {
  validIndex(index);
  validChoice(tokenId);
  const game = await ownGame(db,id,address);
  if (index<=JSON.parse(game.answers).length) return viewGame(db,game,now);
  if (game.phase!=='question' || game.position!==index) throw new ApiError(409,'unexpected_question','Refresh the current question.');
  const {coins} = await snapshot(db,game);
  const verdict = judge(game,coins,tokenId,now);
  // Only the first committed choice wins. A duplicate never increments score
  // or moves an already-advanced question back to its reveal.
  await db.prepare(`UPDATE games SET phase='reveal',answers=json_insert(answers,'$[#]',?),timings=json_insert(timings,'$[#]',?),
      score=score+?,points=points+?,finished=?
    WHERE id=? AND address=? AND phase='question' AND position=? AND json_array_length(answers)=?`)
    .bind(verdict.choice,verdict.elapsed,verdict.correct?1:0,verdict.points,index===5?now:null,id,address,index,index-1).run();
  return getGame(db,id,address,now);
}

export async function nextQuestion(db,id,address,index,now) {
  validIndex(index);
  await db.prepare("UPDATE games SET position=?,phase=?,asked=? WHERE id=? AND address=? AND position=? AND phase='reveal'")
    .bind(Math.min(5,index+1),index===5?'result':'question',now,id,address,index).run();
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
  // One snapshot per distinct day on the page judges each round for the history marks.
  const days = [...new Set(page.results.map(g=>g.day))];
  const snaps = days.length ? (await db.prepare('SELECT day,coins FROM snapshots WHERE day IN ('+days.map(()=>'?').join(',')+')')
    .bind(...days).all()).results : [];
  const coinsByDay = new Map(snaps.map(r=>[r.day,new Map(JSON.parse(r.coins).map(c=>[c.id,c]))]));
  const games = page.results.map(g=>({id:g.id,mode:g.mode,status:g.finished?'completed':'active',startedAt:g.started,finishedAt:g.finished,
    score:g.score,points:g.points,answered:JSON.parse(g.answers).length,marks:answerMarks(g,coinsByDay.get(g.day) ?? new Map()),
    snapshotAt:g.taken,canReview:!!g.finished && (unlocked || dayOf(g.finished)<dayOf(now))}));
  return {games,total:count.n,nextOffset:nextOffset(offset,limit,count.n)};
}

export async function review(db,id,viewer,now) {
  const game = await db.prepare('SELECT * FROM games WHERE id=? AND finished IS NOT NULL').bind(id).first();
  if (!game) throw notFound();
  if (game.address!==viewer && dayOf(game.finished)===dayOf(now) && !await canSeeToday(db,viewer,now)) {
    throw new ApiError(403,'review_locked','Finish a game today to unlock this review.');
  }
  const {taken,coins} = await snapshot(db,game);
  return {id:game.id,address:game.address,mode:game.mode,score:game.score,points:game.points,startedAt:game.started,finishedAt:game.finished,
    snapshotAt:taken,answers:detailedAnswers(game,coins)};
}
