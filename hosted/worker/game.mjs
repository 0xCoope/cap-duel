import { dayOf, daysBetween, weekStart, nextOffset, ApiError } from '../../server/util.mjs';
import { makePairs, unavailable } from '../../server/markets.mjs';
import { detailedAnswers, gameResponse, rankSql } from '../../server/game.mjs';

const notFound = () => new ApiError(404, 'not_found', 'Not found.');
const activeSql = "SELECT * FROM games WHERE address=? AND phase<>'result' ORDER BY started DESC, rowid DESC LIMIT 1";

export async function weekly(db, address, now, period='week') {
  const result = await db.prepare(rankSql + ' SELECT * FROM ranks WHERE address=?')
    .bind(period==='all' ? '' : weekStart(now), Date.parse(now), address).first();
  if (result) return result;
  const name = await db.prepare('SELECT label FROM player_names WHERE address=? AND (valid_until IS NULL OR valid_until>?)')
    .bind(address,Date.parse(now)).first();
  return {address,displayName:name?.label ?? null,rank:null,points:0,games:0};
}

export async function leaderboard(db, address, period, now, {offset,limit}) {
  if (period !== 'week' && period !== 'all') throw new ApiError(400,'invalid_period','Unknown leaderboard period.');
  const start = period==='week' ? weekStart(now) : '';
  const [page, count, own] = await Promise.all([
    db.prepare(rankSql + ' SELECT * FROM ranks ORDER BY points DESC, address LIMIT ? OFFSET ?')
      .bind(start,Date.parse(now),limit,offset).all(),
    db.prepare('SELECT COUNT(DISTINCT address) AS n FROM games WHERE finished>=?').bind(start).first(),
    weekly(db,address,now,period)
  ]);
  return {rows:page.results,own,total:count.n,nextOffset:nextOffset(offset,limit,count.n)};
}

export async function profile(db, address, now) {
  const player = await db.prepare(`SELECT p.*, n.label AS displayName,
      count(g.id) AS games, coalesce(sum(g.score), 0) AS points, count(g.id) FILTER (WHERE g.score=5) AS perfectGames
    FROM profiles p LEFT JOIN player_names n ON n.address=p.address AND (n.valid_until IS NULL OR n.valid_until>?)
    LEFT JOIN games g ON g.address=p.address AND g.finished IS NOT NULL WHERE p.address=? GROUP BY p.address`)
    .bind(Date.parse(now),address).first();
  if (!player) throw notFound();
  return {address,displayName:player.displayName,currentStreak:daysBetween(player.last_day,dayOf(now))<=1 ? player.streak : 0,
    bestStreak:player.best_streak,games:player.games,accuracy:player.games ? player.points*20/player.games : null,perfectGames:player.perfectGames};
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
  return gameResponse(game,snap.taken,snap.coins,standing);
}

export async function getGame(db,id,address,now) {
  return viewGame(db,await ownGame(db,id,address),now);
}

export async function home(db,address,now) {
  const [player,standing,active] = await Promise.all([
    profile(db,address,now),weekly(db,address,now),db.prepare(activeSql).bind(address).first()
  ]);
  let activeGame = null;
  if (active) {
    const {taken,coins} = await snapshot(db,active);
    activeGame = gameResponse(active,taken,coins,standing);
  }
  return {profile:player,weekly:standing,activeGame};
}

export async function startGame(db,markets,address,requestId,clock) {
  if (typeof requestId!=='string' || !requestId.length || requestId.length>128) {
    throw new ApiError(400,'invalid_request_id','A stable request ID is required.');
  }
  const link = db.prepare(`INSERT OR IGNORE INTO game_requests (address,request_key,game_id)
    SELECT address,?,id FROM games WHERE address=? AND phase<>'result' ORDER BY started DESC,rowid DESC LIMIT 1`)
    .bind(requestId,address);
  const find = db.prepare(`SELECT g.* FROM game_requests r JOIN games g ON g.id=r.game_id
    WHERE r.address=? AND r.request_key=? AND g.address=r.address`).bind(address,requestId);
  // Associate the request before returning an existing match, even when the
  // market feed is down. Its key will still replay that match after completion.
  const [, bound] = await db.batch([link,find]);
  if (bound.results.length) return viewGame(db,bound.results[0],clock());

  const market = await markets.ensure();
  const previous = await db.prepare('SELECT pairs FROM games WHERE address=? ORDER BY started DESC,rowid DESC LIMIT 1')
    .bind(address).first();
  const now = clock();
  if (dayOf(market.taken)!==dayOf(now)) throw unavailable();
  const coins = JSON.parse(market.coins);
  let pairs = makePairs(coins);
  if (!pairs) throw unavailable();
  const normalized = p=>JSON.stringify(p.map(pair=>[...pair].sort()));
  if (previous) {
    const last = normalized(JSON.parse(previous.pairs));
    for (let i=0; i<8 && normalized(pairs)===last; i++) pairs=makePairs(coins) ?? pairs;
  }
  // A D1 batch is atomic. A competing start may have won during the fetch;
  // check both natural keys again before inserting or binding a game.
  const create = db.prepare(`INSERT INTO games (id,address,day,started,finished,position,phase,pairs,answers,score)
    SELECT ?,?,?,?,NULL,1,'question',?,'[]',0
    WHERE NOT EXISTS (SELECT 1 FROM games WHERE address=? AND phase<>'result')
      AND NOT EXISTS (SELECT 1 FROM game_requests WHERE address=? AND request_key=?)`)
    .bind(crypto.randomUUID(),address,market.day,now,JSON.stringify(pairs),address,address,requestId);
  const [,, mapped] = await db.batch([create,link,find]);
  return viewGame(db,mapped.results[0],now);
}

function validIndex(index) {
  if (!Number.isInteger(index) || index<1 || index>5) throw new ApiError(400,'invalid_index','Invalid question index.');
}

export async function answerGame(db,id,address,{index,tokenId},now) {
  validIndex(index);
  const game = await ownGame(db,id,address);
  if (index<=JSON.parse(game.answers).length) return viewGame(db,game,now);
  if (game.phase!=='question' || game.position!==index) throw new ApiError(409,'unexpected_question','Refresh the current question.');
  const pair = JSON.parse(game.pairs)[index-1];
  if (!pair.includes(tokenId)) throw new ApiError(400,'invalid_choice','Choose one of the displayed tokens.');
  const {coins} = await snapshot(db,game);
  const opponent = pair.find(candidate=>candidate!==tokenId);
  const correct = coins.get(tokenId).cap > coins.get(opponent).cap;
  // Only the first committed choice wins. A duplicate never increments score
  // or moves an already-advanced question back to its reveal.
  await db.prepare(`UPDATE games SET phase='reveal',answers=json_insert(answers,'$[#]',?),score=score+?,finished=?
    WHERE id=? AND address=? AND phase='question' AND position=? AND json_array_length(answers)=?`)
    .bind(tokenId,correct?1:0,index===5?now:null,id,address,index,index-1).run();
  return getGame(db,id,address,now);
}

export async function nextQuestion(db,id,address,index,now) {
  validIndex(index);
  await db.prepare("UPDATE games SET position=?,phase=? WHERE id=? AND address=? AND position=? AND phase='reveal'")
    .bind(Math.min(5,index+1),index===5?'result':'question',id,address,index).run();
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
  const games = page.results.map(g=>({id:g.id,status:g.finished?'completed':'active',startedAt:g.started,finishedAt:g.finished,
    score:g.score,answered:JSON.parse(g.answers).length,snapshotAt:g.taken,canReview:!!g.finished && (unlocked || dayOf(g.finished)<dayOf(now))}));
  return {games,total:count.n,nextOffset:nextOffset(offset,limit,count.n)};
}

export async function review(db,id,viewer,now) {
  const game = await db.prepare('SELECT * FROM games WHERE id=? AND finished IS NOT NULL').bind(id).first();
  if (!game) throw notFound();
  if (game.address!==viewer && dayOf(game.finished)===dayOf(now) && !await canSeeToday(db,viewer,now)) {
    throw new ApiError(403,'review_locked','Finish a game today to unlock this review.');
  }
  const {taken,coins} = await snapshot(db,game);
  return {id:game.id,address:game.address,score:game.score,startedAt:game.started,finishedAt:game.finished,
    snapshotAt:taken,answers:detailedAnswers(game,coins)};
}
