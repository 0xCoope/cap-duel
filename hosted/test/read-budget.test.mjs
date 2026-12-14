// Read budget (14 Dec): D1's free plan allows 5 million rows read a day, and working out the weekly standing
// on every response of every game was most of it. These tests go through the worker's own fetch handler,
// once as the store app (0.9.2 sends no x-cap-duel-client) and once as 0.9.5 (client 17), and check that
// each still gets every field it prints, while the standing is worked out only where it is shown.
import assert from 'node:assert/strict';
import test from 'node:test';
import { createHash } from 'node:crypto';
import { openDB } from '../../server/database.mjs';
import { visit } from '../../server/auth.mjs';
import { snapshotKey } from '../../server/markets.mjs';
import * as local from '../../server/game.mjs';
import * as hosted from '../worker/game.mjs';
import { FIRST_BADGES } from '../worker/avatars.mjs';
import { d1 } from './d1-fixture.mjs';

globalThis.__CAP_DUEL_MAINTENANCE__ = false;   // wrangler's "define" in production
const worker = (await import('../worker/index.mjs')).default;

const WALLETS = ['4Nd1mYQzvgV8Vr3Z3nYb7TqDUE7NcM1xWcQJ9pT6aB1A', '7xKXtg2CW87d97TXJSDpbD5jBkheTqA83TZRuJosgAsU', '9WzDXwBbmkg8ZTbNMqUxvQRAyrZzDsGYdLVL9zYtAWWM'];
const origin = 'https://cap-duel.example';

function setup(t) {
  const sqlite = openDB(':memory:');
  t.after(() => sqlite.close());
  const now = new Date().toISOString();
  // 60 tokens 10% apart, like the stage 2 tests.
  const coins = Array.from({length:60}, (_, i) => ({id:'t'+i, symbol:'T'+i, name:'Token '+i, image:null,
    cap:Math.round(1_000_000 * 1.1 ** i), tag:i % 2 ? 'DeFi' : 'Meme', chain:null}));
  const cap = new Map(coins.map(c => [c.id, c.cap]));
  sqlite.prepare('INSERT INTO snapshots VALUES(?,?,?)').run(snapshotKey(now), now, JSON.stringify(coins));
  const base = d1(sqlite);
  const prepared = [];
  const db = {...base, prepare(sql, ...rest) { prepared.push(sql); return base.prepare(sql, ...rest); }};
  const env = {DB:db, PUBLIC_ORIGIN:origin};
  const ctx = {waitUntil() {}};
  const tokens = new Map();
  WALLETS.forEach((address, i) => {
    visit(sqlite, address, now);
    const token = String(i).repeat(43);
    tokens.set(address, token);
    sqlite.prepare('INSERT INTO sessions VALUES(?,?,?)').run(createHash('sha256').update(token).digest('hex'), address, '2999-01-01T00:00:00.000Z');
  });
  /** One API call as the given wallet; client is the x-cap-duel-client header (none for the store app 0.9.2). */
  async function call(address, client, method, path, body) {
    const headers = {'x-cap-duel-session':'Bearer ' + tokens.get(address), 'content-type':'application/json'};
    if (client) headers['x-cap-duel-client'] = String(client);
    const response = await worker.fetch(new Request(origin + path, {method, headers, body:body ? JSON.stringify(body) : undefined}), env, ctx);
    const value = await response.json();
    assert.equal(response.status, 200, `${method} ${path}: ${JSON.stringify(value)}`);
    return value;
  }
  const pick = (game, right) => {
    const {left, right: other} = game.question;
    const bigger = cap.get(left.id) > cap.get(other.id) ? left.id : other.id;
    return right ? bigger : (bigger === left.id ? other.id : left.id);
  };
  // The week's standing is the only query that counts the wallets ahead in week_points.
  const standings = () => prepared.filter(sql => sql.includes('FROM week_points WHERE week=? AND points > r.points')).length;
  return {sqlite, db:base, call, pick, standings, prepared};
}

for (const [label, client] of [['the store app 0.9.2 (no client header)', 0], ['0.9.5 (client 17)', 17]]) {
  test(`read budget: ${label} gets every field it prints, and the weekly standing only where it is shown`, async t => {
    const s = setup(t);
    const [me, rival] = WALLETS;

    // A rival finishes today's Daily Duel first, all five right, so there is someone to rank against.
    let other = await s.call(rival, client, 'POST', '/v1/games', {requestId:'rival-1', mode:'daily'});
    for (let q = 1; q <= 5; q++) {
      await s.call(rival, client, 'POST', `/v1/games/${other.id}/answer`, {index:q, tokenId:s.pick(other, true)});
      other = await s.call(rival, client, 'POST', `/v1/games/${other.id}/next`, {index:q});
    }
    assert.equal(other.phase, 'result');

    // Home before playing: WEEKLY RANK and POINTS THIS WEEK are on the player card in both apps.
    let home = await s.call(me, client, 'GET', '/v1/me');
    assert.deepEqual({rank:home.weekly.rank, points:home.weekly.points, games:home.weekly.games}, {rank:null, points:0, games:0});
    assert.equal(home.weekly.address, me);
    assert.equal(home.activeGame, null);

    // The game itself: no standing while it is on (both apps keep the one from home), everything else as before.
    const before = s.standings();
    let game = await s.call(me, client, 'POST', '/v1/games', {requestId:'me-1', mode:'daily'});
    assert.equal(game.phase, 'question');
    assert.equal('weekly' in game, false);
    for (const field of ['id','address','mode','kind','rounds','combo','run','status','phase','index','score','points','startedAt','snapshotAt','question','answers']) {
      assert.ok(field in game, `the game response keeps "${field}"`);
    }
    home = await s.call(me, client, 'GET', '/v1/me');
    assert.equal(home.activeGame.id, game.id);
    assert.deepEqual(home.activeGame.weekly, home.weekly);   // a resumed game still carries the home standing
    const homeStandings = s.standings() - before;             // the home screen's own lookups, taken out below

    const marks = [true, true, false, true, true];
    for (let q = 1; q <= 5; q++) {
      const reveal = await s.call(me, client, 'POST', `/v1/games/${game.id}/answer`, {index:q, tokenId:s.pick(game, marks[q-1])});
      assert.equal(reveal.phase, 'reveal');
      assert.equal(reveal.answers.length, q);
      assert.equal(reveal.answers[q-1].correct, marks[q-1]);
      if (q < 5) {
        assert.equal('weekly' in reveal, false, 'no standing while the game is on');
      } else {
        // The last answer finishes the game, so the standing already counts it.
        assert.equal(reveal.status, 'completed');
        assert.equal(reveal.weekly.points, reveal.points);
        assert.equal(reveal.weekly.rank, 2);
      }
      game = await s.call(me, client, 'POST', `/v1/games/${game.id}/next`, {index:q});
      if (q < 5) assert.equal('weekly' in game, false);
    }

    // The result card prints "points this week" and the weekly rank from this response.
    assert.equal(game.phase, 'result');
    assert.equal(game.score, 4);
    assert.ok(game.points > 0);
    assert.deepEqual({rank:game.weekly.rank, points:game.weekly.points, correct:game.weekly.correct, games:game.weekly.games},
      {rank:2, points:game.points, correct:4, games:1});
    assert.equal(game.weekly.address, me);
    assert.ok('displayName' in game.weekly && 'genesis' in game.weekly);
    assert.ok(Array.isArray(game.badges) && game.badges.includes('first'));
    assert.ok('challengeCode' in game);
    const earned = (await hosted.profile(s.db, me, new Date().toISOString())).badges;
    if (client >= 17) assert.deepEqual(game.badges, earned);
    else {
      // The store app knows the first eleven badges only.
      assert.deepEqual(game.badges, earned.filter(id => FIRST_BADGES.has(id)));
      assert.ok(earned.some(id => !FIRST_BADGES.has(id)), 'the fixture earns a 0.9.5 badge, so the filter is exercised');
    }

    // A whole five-round game works out the standing twice (last answer, result), not on all eleven responses.
    assert.equal(s.standings() - before - homeStandings, 2);

    // Reopening the finished game and the home screen after it show the same numbers.
    const again = await s.call(me, client, 'GET', `/v1/games/${game.id}`);
    assert.deepEqual(again.weekly, game.weekly);
    home = await s.call(me, client, 'GET', '/v1/me');
    assert.deepEqual(home.weekly, game.weekly);
    assert.equal(home.activeGame, null);
    assert.deepEqual({rank:home.daily.rank, players:home.daily.players, score:home.daily.score}, {rank:2, players:2, score:4});
    assert.ok(['profile','weekly','activeGame','daily','yesterday','showcase','incoming'].every(key => key in home));
    // What both apps read without a fallback: a missing or mistyped one of these fails the whole screen.
    for (const key of ['currentStreak','bestStreak','games','perfectGames']) assert.equal(typeof home.profile[key], 'number', 'profile.' + key);
    assert.equal(home.profile.address, me);
    for (const standing of [home.weekly, game.weekly]) {
      assert.equal(typeof standing.address, 'string');
      for (const key of ['points','games','rank','correct']) assert.equal(Number.isInteger(standing[key]), true, 'weekly.' + key);
    }

    // The leaderboard's "own" row is the same standing, and it matches the player's row on the page.
    for (const period of ['week', 'day', 'all']) {
      const board = await s.call(me, client, 'GET', `/v1/leaderboard?period=${period}`);
      assert.equal(board.total, 2);
      assert.deepEqual(board.rows.map(r => r.address), [rival, me]);
      const {badges, avatar, ...row} = board.rows[1];
      const {avatar: ownAvatar, ...own} = board.own;
      assert.deepEqual(own, row, `${period}: own standing equals the board row`);
    }
  });
}

test('read budget: a wallet\'s standing equals its row on every board, ties included', async t => {
  const sqlite = openDB(':memory:');
  t.after(() => sqlite.close());
  const db = d1(sqlite);
  const now = '2026-12-16T12:00:00.000Z', day = snapshotKey(now);   // a Wednesday in a Daily-only week
  sqlite.prepare('INSERT INTO snapshots VALUES(?,?,?)').run(day, now, '[]');
  sqlite.prepare('INSERT INTO snapshots VALUES(?,?,?)').run(snapshotKey('2026-12-15T12:00:00.000Z'), '2026-12-15T12:00:00.000Z', '[]');
  const wallets = ['w1','w2','w3','w4','w5','w6','w7','w8'];
  wallets.forEach(w => visit(sqlite, w, now));
  sqlite.prepare('UPDATE profiles SET genesis=1 WHERE address IN (?,?,?)').run('w1','w3','w5');
  // Names: w2's has no end date, w1's is still valid, w3's ran out a second ago and must not be shown.
  sqlite.prepare('INSERT INTO player_names VALUES(?,?,NULL,NULL)').run('w2','two.skr');
  sqlite.prepare('INSERT INTO player_names VALUES(?,?,?,NULL)').run('w1','one.skr',Date.parse(now) + 86_400_000);
  sqlite.prepare('INSERT INTO player_names VALUES(?,?,?,NULL)').run('w3','three.skr',Date.parse(now) - 1000);
  let n = 0;
  const add = (address, mode, kind, points, score, finished, gameDay = day, challenge = null) => { const id = 'g' + (++n); sqlite.prepare(`INSERT INTO games
    (id,address,day,started,finished,position,phase,pairs,answers,score,mode,points,asked,timings,kind,rules,challenge)
    VALUES(?,?,?,?,?,5,?,'[]','[]',?,?,?,NULL,'[]',?,2,?)`).run(id, address, gameDay, finished ?? now, finished, finished ? 'result' : 'question', score, mode, points, kind, challenge); return id; };
  // Today's Daily Duel: w1 and w2 tie on points, w6 has not finished.
  add('w1','daily','classic',700,5,'2026-12-16T10:00:00.000Z'); add('w2','daily','classic',700,4,'2026-12-16T10:05:00.000Z');
  add('w3','daily','classic',300,2,'2026-12-16T10:10:00.000Z'); add('w4','daily','classic',0,0,'2026-12-16T10:20:00.000Z');
  add('w6','daily','classic',150,1,null);
  // Yesterday's (same week): w3 passes the others on the week, w5 played only yesterday.
  const yesterday = snapshotKey('2026-12-15T12:00:00.000Z');
  add('w3','daily','classic',900,5,'2026-12-15T09:00:00.000Z',yesterday); add('w5','daily','classic',700,4,'2026-12-15T09:30:00.000Z',yesterday);
  add('w2','daily','classic',50,1,'2026-12-15T09:40:00.000Z',yesterday);
  // Free games this week count on no points board; Endless and Meme only have boards of their own.
  const big = add('w4','free','classic',5000,5,'2026-12-16T11:00:00.000Z'), meme = add('w1','free','meme',800,5,'2026-12-16T11:10:00.000Z');
  add('w2','free','meme',800,5,'2026-12-16T11:15:00.000Z'); add('w5','free','endless',0,12,'2026-12-16T11:20:00.000Z');
  add('w1','free','endless',0,12,'2026-12-16T11:25:00.000Z'); add('w3','free','endless',0,3,'2026-12-16T11:30:00.000Z');
  // Before the boards went Daily-only: a free game that still counts on All time.
  sqlite.prepare('INSERT INTO snapshots VALUES(?,?,?)').run('2026-12-10/pool-v2', '2026-12-10T12:00:00.000Z', '[]');
  const early = add('w6','free','classic',1200,5,'2026-12-10T12:30:00.000Z','2026-12-10/pool-v2');

  const page = {offset:0, limit:25};
  for (const period of ['week','all','day','yesterday','endless-week','endless-all','meme-all']) for (const genesis of [false, true]) {
    const board = await hosted.leaderboard(db, 'w1', period, now, page, genesis);
    // The hosted page fills in saved badges for a few rows at a time, so badges are left out of this comparison.
    const plain = value => { const copy = JSON.parse(JSON.stringify(value)); copy.rows.forEach(row => delete row.badges); return copy; };
    assert.deepEqual(plain(board), plain(local.leaderboard(sqlite, 'w1', period, now, page, genesis)));
    const onBoard = new Map(board.rows.map(({badges, ...row}) => [row.address, row]));
    for (const address of wallets) {
      const standing = {...await hosted.weekly(db, address, now, period, genesis)};
      assert.deepEqual(standing, {...local.weekly(sqlite, address, now, period, genesis)});
      if (onBoard.has(address)) assert.deepEqual(standing, onBoard.get(address), `${period} ${genesis} ${address}`);
      else assert.deepEqual({rank:standing.rank, points:standing.points, games:standing.games}, {rank:null, points:0, games:0});
    }
  }
  // The numbers themselves, so a change in both copies at once is still caught.
  const rank = async (address, period) => { const r = await hosted.weekly(db, address, now, period); return [r.rank, r.points]; };
  assert.deepEqual(await rank('w3','week'), [1, 1200]);
  assert.deepEqual(await rank('w2','week'), [2, 750]);
  assert.deepEqual(await rank('w1','week'), [3, 700]);
  assert.deepEqual(await rank('w5','week'), [3, 700]);
  assert.deepEqual(await rank('w4','week'), [5, 0]);
  assert.deepEqual(await rank('w6','week'), [null, 0]);
  assert.deepEqual(await rank('w1','day'), [1, 700]);
  assert.deepEqual(await rank('w2','day'), [1, 700]);
  assert.deepEqual(await rank('w3','day'), [3, 300]);
  assert.deepEqual(await rank('w6','all'), [1, 1200]);   // the free game from before 14 Dec ties w3's two Daily Duels
  assert.deepEqual(await rank('w2','all'), [3, 750]);
  assert.deepEqual(await rank('w5','endless-all'), [1, 12]);
  assert.deepEqual(await rank('w3','endless-all'), [3, 3]);
  // Yesterday's winner for the home screen: first by points, then by address, with the field size.
  const [sql, ...args] = local.dailyLeaderSql(yesterday, now);
  assert.deepEqual({...sqlite.prepare(sql).get(...args)}, {address:'w3', displayName:null, correct:5, players:3});
  assert.deepEqual({...await db.prepare(sql).bind(...args).first()}, {address:'w3', displayName:null, correct:5, players:3});
  // Today's: w1 and w2 tie on points, the lower address is first; the unfinished w6 is not a player; a valid name shows.
  const [todaySql, ...todayArgs] = local.dailyLeaderSql(day, now);
  assert.deepEqual({...sqlite.prepare(todaySql).get(...todayArgs)}, {address:'w1', displayName:'one.skr', correct:5, players:4});
  assert.equal(sqlite.prepare(local.dailyLeaderSql('2026-12-01/pool-v2', now)[0]).get('2026-12-01/pool-v2', Date.parse(now)), undefined);
  // Names on a standing and on a board row: valid ones show, the one that ran out does not.
  const nameOf = async address => (await hosted.weekly(db, address, now, 'week')).displayName;
  assert.deepEqual([await nameOf('w1'), await nameOf('w2'), await nameOf('w3'), await nameOf('w6')], ['one.skr', 'two.skr', null, null]);
  const weekRows = (await hosted.leaderboard(db, 'w1', 'week', now, page)).rows;
  assert.deepEqual(weekRows.map(r => [r.address, r.displayName, r.rank]), [['w3',null,1], ['w2','two.skr',2], ['w1','one.skr',3], ['w5',null,3], ['w4',null,5]]);

  // Won a challenge, both halves. Nobody has played one yet.
  const rival = address => !!sqlite.prepare(local.rivalSql).get(address, address);
  assert.deepEqual(wallets.filter(rival), []);
  const challenge = (code, gameId, address) => sqlite.prepare('INSERT INTO duel_challenges VALUES(?,?,?,?,?)').run(code, gameId, address, now, '2026-12-23T12:00:00.000Z');
  challenge('CH1', big, 'w4');     // w4's 5000 points
  challenge('CH2', meme, 'w1');    // w1's 800 points
  add('w5','free','classic',300,3,'2026-12-16T11:40:00.000Z',day,'CH1');   // w5 took it and lost: the owner w4 beat a friend
  add('w7','free','classic',9999,5,null,day,'CH1');                        // w7 has not finished: counts for nobody
  add('w2','free','classic',900,5,'2026-12-16T11:45:00.000Z',day,'CH2');   // w2 took w1's and won
  add('w3','free','classic',800,5,'2026-12-16T11:50:00.000Z',day,'CH2');   // w3 tied w1: a tie is not a win for either
  challenge('CH3', early, 'w6');   // w6's 1200 points
  add('w8','free','classic',100,1,null,day,'CH3');                         // w8 is behind but has not finished: no win for w6 yet
  assert.deepEqual(wallets.filter(rival), ['w2', 'w4']);
  // The same through both servers' profiles: the Rival badge.
  for (const address of wallets) {
    const badges = (await hosted.profile(db, address, now)).badges;
    assert.deepEqual(badges, local.profile(sqlite, address, now).badges);
    assert.equal(badges.includes('rival'), ['w2','w4'].includes(address), 'rival badge of ' + address);
  }
});
