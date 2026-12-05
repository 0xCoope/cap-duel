import { ApiError, dayOf, daysBetween, weekStart, nextOffset, transaction } from './util.mjs';
import { makePairs, unavailable } from './markets.mjs';

const notFound = () => new ApiError(404, 'not_found', 'Not found.');
export const rankSql = `WITH totals AS (
  SELECT address, SUM(score) AS points, COUNT(*) AS games FROM games
  WHERE finished >= ? GROUP BY address
), ranks AS (
  SELECT totals.*, n.label AS displayName, RANK() OVER(ORDER BY points DESC) AS rank
  FROM totals LEFT JOIN player_names n ON n.address=totals.address AND (n.valid_until IS NULL OR n.valid_until>?)
)`;

export function weekly(db, address, now, period='week') {
  return db.prepare(rankSql + ' SELECT * FROM ranks WHERE address=?')
    .get(period==='all' ? '' : weekStart(now),Date.parse(now),address) ?? {address,displayName:publicName(db,address,now),rank:null,points:0,games:0};
}

export function leaderboard(db, address, period, now, {offset,limit}) {
  if (period !== 'week' && period !== 'all') throw new ApiError(400,'invalid_period','Unknown leaderboard period.');
  const start = period==='week' ? weekStart(now) : '';
  const rows = db.prepare(rankSql + ' SELECT * FROM ranks ORDER BY points DESC, address LIMIT ? OFFSET ?').all(start,Date.parse(now),limit,offset);
  const total = db.prepare('SELECT COUNT(DISTINCT address) AS n FROM games WHERE finished>=?').get(start).n;
  return {rows, own:weekly(db,address,now,period), total, nextOffset:nextOffset(offset,limit,total)};
}

function publicName(db,address,now) {
  return db.prepare('SELECT label FROM player_names WHERE address=? AND (valid_until IS NULL OR valid_until>?)')
    .get(address,Date.parse(now))?.label ?? null;
}

export function profile(db, address, now) {
  const user = db.prepare('SELECT * FROM profiles WHERE address=?').get(address);
  if (!user) throw notFound();
  const stats = db.prepare(`SELECT COUNT(*) AS games, SUM(score) AS points,
    COUNT(*) FILTER(WHERE score=5) AS perfectGames FROM games WHERE address=? AND finished IS NOT NULL`).get(address);
  return {address, displayName:publicName(db,address,now), currentStreak:daysBetween(user.last_day,dayOf(now)) <= 1 ? user.streak : 0,
    bestStreak:user.best_streak, games:stats.games,accuracy:stats.games ? stats.points * 20 / stats.games : null,perfectGames:stats.perfectGames};
}

function visibleToken(coin) {
  const {cap, ...publicFields} = coin;
  return publicFields;
}

function snapshotCoins(db, game) {
  const snapshot = db.prepare('SELECT * FROM snapshots WHERE day=?').get(game.day);
  return {date:snapshot.taken,coins:new Map(JSON.parse(snapshot.coins).map(c => [c.id,c]))};
}

export function detailedAnswers(game, coins) {
  const pairs = JSON.parse(game.pairs);
  return JSON.parse(game.answers).map((selectedId,i) => {
    const [left,right] = pairs[i].map(id => coins.get(id));
    const winnerId = left.cap > right.cap ? left.id : right.id;
    const differencePct = Math.abs(left.cap-right.cap)/Math.min(left.cap,right.cap)*100;
    return {index:i+1,left:visibleToken(left),right:visibleToken(right),leftCap:left.cap,rightCap:right.cap,
      selectedId,winnerId,correct:winnerId===selectedId,differencePct};
  });
}

function ownGame(db,id,address) {
  const game = db.prepare('SELECT * FROM games WHERE id=? AND address=?').get(id,address);
  if (!game) throw notFound();
  return game;
}

function active(db,address) {
  return db.prepare("SELECT * FROM games WHERE address=? AND phase<>'result' ORDER BY started DESC, rowid DESC LIMIT 1").get(address);
}

export function viewGame(db,game,now) {
  const {date,coins}=snapshotCoins(db,game);
  return gameResponse(game, date, coins, weekly(db,game.address,now));
}

export function gameResponse(game, date, coins, standing) {
  const [left,right]=JSON.parse(game.pairs)[game.position-1].map(id=>visibleToken(coins.get(id)));
  return {id:game.id,address:game.address,status:game.finished?'completed':'active',phase:game.phase,index:game.position,score:game.score,
    startedAt:game.started,finishedAt:game.finished,snapshotAt:date,question:{left,right},
    answers:detailedAnswers(game,coins),weekly:standing};
}

export const getGame = (db,id,address,now) => viewGame(db,ownGame(db,id,address),now);

export function home(db,address,now) {
  const current=active(db,address);
  return {profile:profile(db,address,now),weekly:weekly(db,address,now),activeGame:current?viewGame(db,current,now):null};
}

export async function startGame(db,markets,address,requestId,clock) {
  if (typeof requestId !== 'string' || requestId.length < 1 || requestId.length>128) {
    throw new ApiError(400,'invalid_request_id','A stable request ID is required.');
  }
  const priorRequest=()=>db.prepare('SELECT game_id FROM game_requests WHERE address=? AND request_key=?').get(address,requestId);
  function existing() {
    const earlier=priorRequest();
    if (earlier) return ownGame(db,earlier.game_id,address);
    const open=active(db,address);
    if (open) {
      db.prepare('INSERT INTO game_requests VALUES(?,?,?)').run(address,requestId,open.id);
      return open;
    }
  }
  const initial=transaction(db,existing);
  if (initial) return viewGame(db,initial,clock());
  const snapshot=await markets.ensure();
  return transaction(db,()=>{
    const already=existing();
    const now=clock();
    if (already) return viewGame(db,already,now);
    if (dayOf(snapshot.taken) !== dayOf(now)) throw unavailable();
    const coins=JSON.parse(snapshot.coins);
    let pairs=makePairs(coins);
    if (!pairs) throw unavailable();
    const prev=db.prepare('SELECT pairs FROM games WHERE address=? ORDER BY started DESC,rowid DESC LIMIT 1').get(address);
    const normalized=p=>JSON.stringify(p.map(pair=>[...pair].sort()));
    if (prev && normalized(JSON.parse(prev.pairs))===normalized(pairs)) {
      for (let i=0; i<8; i++) {
        const other=makePairs(coins);
        if (other && normalized(other)!==normalized(pairs)) {pairs=other; break;}
      }
    }
    const id=crypto.randomUUID();
    db.prepare("INSERT INTO games VALUES(?,?,?,?,NULL,1,'question',?,'[]',0)").run(id,address,snapshot.day,now,JSON.stringify(pairs));
    db.prepare('INSERT INTO game_requests VALUES(?,?,?)').run(address,requestId,id);
    return getGame(db,id,address,now);
  });
}

function validIndex(index) {
  if (!Number.isInteger(index) || index<1 || index>5) throw new ApiError(400,'invalid_index','Invalid question index.');
}

export function answerGame(db,id,address,{index,tokenId},now) {
  validIndex(index);
  return transaction(db,()=>{
    const game=ownGame(db,id,address);
    const answers=JSON.parse(game.answers);
    if (index<=answers.length) return viewGame(db,game,now);
    if (game.phase!=='question' || game.position!==index) throw new ApiError(409,'unexpected_question','Refresh the current question.');
    const pair=JSON.parse(game.pairs)[index-1];
    if (!pair.includes(tokenId)) throw new ApiError(400,'invalid_choice','Choose one of the displayed tokens.');
    const {coins}=snapshotCoins(db,game);
    const opponent=pair.find(coin=>coin!==tokenId);
    const correct=coins.get(tokenId).cap>coins.get(opponent).cap;
    answers.push(tokenId);
    db.prepare("UPDATE games SET phase='reveal',answers=?,score=score+?,finished=? WHERE id=?")
      .run(JSON.stringify(answers),correct?1:0,index===5?now:null,id);
    return getGame(db,id,address,now);
  });
}

export function nextQuestion(db,id,address,index,now) {
  validIndex(index);
  return transaction(db,()=>{
    const game=ownGame(db,id,address);
    if (index<game.position || game.phase==='result') return viewGame(db,game,now);
    if (game.position!==index || game.phase!=='reveal') throw new ApiError(409,'unexpected_question','Answer the current question first.');
    db.prepare('UPDATE games SET position=?,phase=? WHERE id=?')
      .run(Math.min(5,index+1),index===5?'result':'question',id);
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
  const where=' WHERE g.address=?' + (own ? '' : ' AND g.finished IS NOT NULL');
  const total=db.prepare('SELECT COUNT(*) AS n FROM games g'+where).get(address).n;
  const games=db.prepare('SELECT g.*,s.taken FROM games g JOIN snapshots s ON g.day=s.day'+where+' ORDER BY g.started DESC,g.rowid DESC LIMIT ? OFFSET ?')
    .all(address,limit,offset).map(g=>({id:g.id,status:g.finished?'completed':'active',startedAt:g.started,finishedAt:g.finished,score:g.score,
      answered:JSON.parse(g.answers).length,snapshotAt:g.taken,canReview:!!g.finished && (unlocked || dayOf(g.finished)<dayOf(now))}));
  return {games,total,nextOffset:nextOffset(offset,limit,total)};
}

export function review(db,id,viewer,now) {
  const game=db.prepare('SELECT * FROM games WHERE id=? AND finished IS NOT NULL').get(id);
  if (!game) throw notFound();
  if (game.address!==viewer && dayOf(game.finished)===dayOf(now) && !canSeeToday(db,viewer,now)) {
    throw new ApiError(403,'review_locked','Finish a game today to unlock this review.');
  }
  const {date,coins}=snapshotCoins(db,game);
  return {id:game.id,address:game.address,score:game.score,startedAt:game.started,finishedAt:game.finished,snapshotAt:date,answers:detailedAnswers(game,coins)};
}
