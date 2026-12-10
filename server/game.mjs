import { ApiError, dayOf, daysBetween, weekStart, nextOffset, transaction } from './util.mjs';
import { makePairs, seededRandom, snapshotKey, unavailable } from './markets.mjs';

const notFound = () => new ApiError(404, 'not_found', 'Not found.');

// Each question allows 10 seconds; the server adds 2 seconds for the network.
export const TIME_LIMIT_MS = 10000, GRACE_MS = 2000;
export const MODES = ['free','daily'];

// A correct answer is worth 100 points plus up to 50 for answering quickly.
export function answerPoints(correct, elapsedMs) {
  if (!correct) return 0;
  if (elapsedMs === null || elapsedMs === undefined) return 100;
  return 100 + Math.round(50 * Math.max(0, 1 - elapsedMs / TIME_LIMIT_MS));
}

// A late or missing choice is stored as null and never scores.
export function judge(game, coins, tokenId, now) {
  const pair = JSON.parse(game.pairs)[game.position-1];
  if (tokenId !== null && !pair.includes(tokenId)) throw new ApiError(400,'invalid_choice','Choose one of the displayed tokens.');
  const elapsed = game.asked ? Math.max(0, Date.parse(now) - Date.parse(game.asked)) : null;
  const choice = elapsed !== null && elapsed > TIME_LIMIT_MS + GRACE_MS ? null : tokenId;
  const opponent = pair.find(id => id !== choice);
  const correct = choice !== null && coins.get(choice).cap > coins.get(opponent).cap;
  return {choice, elapsed, correct, points:answerPoints(correct, elapsed)};
}

const rankedSql = filter => `WITH totals AS (
  SELECT address, SUM(points) AS points, SUM(score) AS correct, COUNT(*) AS games FROM games
  WHERE ${filter} GROUP BY address
), ranks AS (
  SELECT totals.*, n.label AS displayName, coalesce(p.genesis,0) AS genesis, RANK() OVER(ORDER BY points DESC) AS rank
  FROM totals LEFT JOIN player_names n ON n.address=totals.address AND (n.valid_until IS NULL OR n.valid_until>?)
  LEFT JOIN profiles p ON p.address=totals.address
)`;
const periodFilters = {
  week: ['finished >= ?', weekStart],
  all: ['finished >= ?', () => ''],
  day: ["mode='daily' AND day=? AND finished IS NOT NULL", snapshotKey],
};
// Returns the ranking CTE, its first bound value and the matching COUNT filter.
export function period(name, now) {
  const entry = periodFilters[name];
  if (!entry) throw new ApiError(400,'invalid_period','Unknown leaderboard period.');
  return {sql:rankedSql(entry[0]), filter:entry[0], start:entry[1](now)};
}
export const emptyStanding = (address, displayName) => ({address,displayName,genesis:0,rank:null,points:0,correct:0,games:0});

export function weekly(db, address, now, name='week') {
  const {sql,start} = period(name,now);
  return db.prepare(sql + ' SELECT * FROM ranks WHERE address=?').get(start,Date.parse(now),address) ??
    emptyStanding(address,publicName(db,address,now));
}

export function leaderboard(db, address, name, now, {offset,limit}) {
  const {sql,filter,start} = period(name,now);
  const rows = db.prepare(sql + ' SELECT * FROM ranks ORDER BY points DESC, address LIMIT ? OFFSET ?').all(start,Date.parse(now),limit,offset);
  const total = db.prepare('SELECT COUNT(DISTINCT address) AS n FROM games WHERE ' + filter).get(start).n;
  return {rows, own:weekly(db,address,now,name), total, nextOffset:nextOffset(offset,limit,total)};
}

function publicName(db,address,now) {
  return db.prepare('SELECT label FROM player_names WHERE address=? AND (valid_until IS NULL OR valid_until>?)')
    .get(address,Date.parse(now))?.label ?? null;
}

export const statsSql = `SELECT COUNT(*) AS games, coalesce(SUM(score),0) AS correct, coalesce(SUM(points),0) AS points,
  COUNT(*) FILTER(WHERE score=5) AS perfectGames FROM games WHERE address=? AND finished IS NOT NULL`;
export function profileResponse(address, displayName, user, stats, now) {
  return {address, displayName, currentStreak:daysBetween(user.last_day,dayOf(now)) <= 1 ? user.streak : 0,
    bestStreak:user.best_streak, genesis:user.genesis===1, games:stats.games, points:stats.points,
    accuracy:stats.games ? stats.correct * 20 / stats.games : null, perfectGames:stats.perfectGames};
}

export function profile(db, address, now) {
  const user = db.prepare('SELECT * FROM profiles WHERE address=?').get(address);
  if (!user) throw notFound();
  return profileResponse(address,publicName(db,address,now),user,db.prepare(statsSql).get(address),now);
}

function visibleToken(coin) {
  const {cap, price, change24h, rank, sol, ...publicFields} = coin;
  return publicFields;
}
const statsOf = coin => ({price:coin.price ?? null, change24h:coin.change24h ?? null, rank:coin.rank ?? null});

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
export const showcaseSql = 'SELECT coins FROM snapshots ORDER BY taken DESC LIMIT 1';

function snapshotCoins(db, game) {
  const snapshot = db.prepare('SELECT * FROM snapshots WHERE day=?').get(game.day);
  return {date:snapshot.taken,coins:new Map(JSON.parse(snapshot.coins).map(c => [c.id,c]))};
}

export function detailedAnswers(game, coins) {
  const pairs = JSON.parse(game.pairs);
  const timings = JSON.parse(game.timings ?? '[]');
  return JSON.parse(game.answers).map((selectedId,i) => {
    const [left,right] = pairs[i].map(id => coins.get(id));
    const winnerId = left.cap > right.cap ? left.id : right.id;
    const differencePct = Math.abs(left.cap-right.cap)/Math.min(left.cap,right.cap)*100;
    const elapsedMs = timings[i] ?? null, correct = winnerId===selectedId;
    return {index:i+1,left:visibleToken(left),right:visibleToken(right),leftCap:left.cap,rightCap:right.cap,
      leftStats:statsOf(left),rightStats:statsOf(right),selectedId,winnerId,correct,differencePct,
      elapsedMs,timedOut:selectedId===null,points:answerPoints(correct,elapsedMs)};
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
export const dailyPlayersSql = "SELECT COUNT(DISTINCT address) AS n FROM games WHERE mode='daily' AND day=? AND finished IS NOT NULL";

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

function active(db,address) {
  return db.prepare("SELECT * FROM games WHERE address=? AND phase<>'result' ORDER BY started DESC, rowid DESC LIMIT 1").get(address);
}

export function viewGame(db,game,now) {
  const {date,coins}=snapshotCoins(db,game);
  return gameResponse(game, date, coins, weekly(db,game.address,now), now);
}

export function gameResponse(game, date, coins, standing, now) {
  const [left,right]=JSON.parse(game.pairs)[game.position-1].map(id=>visibleToken(coins.get(id)));
  const remainingMs=game.phase==='question' && game.asked ?
    Math.max(0,TIME_LIMIT_MS-(Date.parse(now)-Date.parse(game.asked))) : null;
  return {id:game.id,address:game.address,mode:game.mode,status:game.finished?'completed':'active',phase:game.phase,index:game.position,
    score:game.score,points:game.points,startedAt:game.started,finishedAt:game.finished,snapshotAt:date,
    question:{left,right,timeLimitMs:game.asked?TIME_LIMIT_MS:null,remainingMs},
    answers:detailedAnswers(game,coins),weekly:standing};
}

export const getGame = (db,id,address,now) => viewGame(db,ownGame(db,id,address),now);

export function home(db,address,now) {
  const current=active(db,address);
  const key=snapshotKey(now);
  const daily=db.prepare(dailyGameSql).get(address,key);
  return {profile:profile(db,address,now),weekly:weekly(db,address,now),activeGame:current?viewGame(db,current,now):null,
    daily:dailySummary(key,daily,daily?.finished ? weekly(db,address,now,'day') : null,db.prepare(dailyPlayersSql).get(key).n),
    showcase:showcaseFrom(db.prepare(showcaseSql).get())};
}

export function validMode(mode) {
  if (mode===undefined || mode===null) return 'free';
  if (!MODES.includes(mode)) throw new ApiError(400,'invalid_mode','Unknown game mode.');
  return mode;
}

export async function startGame(db,markets,address,requestId,clock,requestedMode) {
  if (typeof requestId !== 'string' || requestId.length < 1 || requestId.length>128) {
    throw new ApiError(400,'invalid_request_id','A stable request ID is required.');
  }
  const mode=validMode(requestedMode);
  const priorRequest=()=>db.prepare('SELECT game_id FROM game_requests WHERE address=? AND request_key=?').get(address,requestId);
  // A request replays its game; an unfinished game resumes; today's Daily Duel is played once.
  function existing() {
    const earlier=priorRequest();
    if (earlier) return ownGame(db,earlier.game_id,address);
    const open=active(db,address) ?? (mode==='daily' ? db.prepare(dailyGameSql).get(address,snapshotKey(clock())) : null);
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
    let pairs;
    if (mode==='daily') {
      const created=makePairs(coins,seededRandom(snapshot.day));
      if (!created) throw unavailable();
      db.prepare('INSERT OR IGNORE INTO daily_duels(day,pairs) VALUES(?,?)').run(snapshot.day,JSON.stringify(created));
      pairs=JSON.parse(db.prepare('SELECT pairs FROM daily_duels WHERE day=?').get(snapshot.day).pairs);
    } else {
      pairs=makePairs(coins);
      if (!pairs) throw unavailable();
      const prev=db.prepare('SELECT pairs FROM games WHERE address=? ORDER BY started DESC,rowid DESC LIMIT 1').get(address);
      const normalized=p=>JSON.stringify(p.map(pair=>[...pair].sort()));
      for (let i=0; prev && i<8 && normalized(JSON.parse(prev.pairs))===normalized(pairs); i++) pairs=makePairs(coins) ?? pairs;
    }
    const id=crypto.randomUUID();
    db.prepare(`INSERT INTO games (id,address,day,started,finished,position,phase,pairs,answers,score,mode,points,asked,timings)
      VALUES(?,?,?,?,NULL,1,'question',?,'[]',0,?,0,?,'[]')`).run(id,address,snapshot.day,now,JSON.stringify(pairs),mode,now);
    db.prepare('INSERT INTO game_requests VALUES(?,?,?)').run(address,requestId,id);
    return getGame(db,id,address,now);
  });
}

export function validIndex(index) {
  if (!Number.isInteger(index) || index<1 || index>5) throw new ApiError(400,'invalid_index','Invalid question index.');
}
export function validChoice(tokenId) {
  if (tokenId!==null && typeof tokenId!=='string') throw new ApiError(400,'invalid_choice','Choose one of the displayed tokens.');
  return tokenId;
}

export function answerGame(db,id,address,{index,tokenId},now) {
  validIndex(index);
  validChoice(tokenId);
  return transaction(db,()=>{
    const game=ownGame(db,id,address);
    const answers=JSON.parse(game.answers);
    if (index<=answers.length) return viewGame(db,game,now);
    if (game.phase!=='question' || game.position!==index) throw new ApiError(409,'unexpected_question','Refresh the current question.');
    const {coins}=snapshotCoins(db,game);
    const verdict=judge(game,coins,tokenId,now);
    answers.push(verdict.choice);
    const timings=[...JSON.parse(game.timings),verdict.elapsed];
    db.prepare("UPDATE games SET phase='reveal',answers=?,timings=?,score=score+?,points=points+?,finished=? WHERE id=?")
      .run(JSON.stringify(answers),JSON.stringify(timings),verdict.correct?1:0,verdict.points,index===5?now:null,id);
    return getGame(db,id,address,now);
  });
}

export function nextQuestion(db,id,address,index,now) {
  validIndex(index);
  return transaction(db,()=>{
    const game=ownGame(db,id,address);
    if (index<game.position || game.phase==='result') return viewGame(db,game,now);
    if (game.position!==index || game.phase!=='reveal') throw new ApiError(409,'unexpected_question','Answer the current question first.');
    db.prepare('UPDATE games SET position=?,phase=?,asked=? WHERE id=?')
      .run(Math.min(5,index+1),index===5?'result':'question',now,id);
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
  const snapshots=new Map();
  const coinsOf=day=>snapshots.get(day) ?? snapshots.set(day,snapshotCoins(db,{day}).coins).get(day);
  const games=db.prepare('SELECT g.*,s.taken FROM games g JOIN snapshots s ON g.day=s.day'+where+' ORDER BY g.started DESC,g.rowid DESC LIMIT ? OFFSET ?')
    .all(address,limit,offset).map(g=>({id:g.id,mode:g.mode,status:g.finished?'completed':'active',startedAt:g.started,finishedAt:g.finished,score:g.score,points:g.points,
      answered:JSON.parse(g.answers).length,marks:answerMarks(g,coinsOf(g.day)),snapshotAt:g.taken,canReview:!!g.finished && (unlocked || dayOf(g.finished)<dayOf(now))}));
  return {games,total,nextOffset:nextOffset(offset,limit,total)};
}

export function review(db,id,viewer,now) {
  const game=db.prepare('SELECT * FROM games WHERE id=? AND finished IS NOT NULL').get(id);
  if (!game) throw notFound();
  if (game.address!==viewer && dayOf(game.finished)===dayOf(now) && !canSeeToday(db,viewer,now)) {
    throw new ApiError(403,'review_locked','Finish a game today to unlock this review.');
  }
  const {date,coins}=snapshotCoins(db,game);
  return {id:game.id,address:game.address,mode:game.mode,score:game.score,points:game.points,startedAt:game.started,finishedAt:game.finished,snapshotAt:date,answers:detailedAnswers(game,coins)};
}
