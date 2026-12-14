// The final round of 2026: a Daily Duel's answers stay locked until the viewer has played it, a Daily Duel left
// unfinished is closed an hour after its day, and a podium is judged once the day is closed.
import assert from 'node:assert/strict';
import test from 'node:test';
import { openDB } from '../../server/database.mjs';
import { visit } from '../../server/auth.mjs';
import { bandFor, normalizeSnapshotCoins, snapshotKey, ENDLESS_KNOWN_ROUNDS, KNOWN_VOLUME } from '../../server/markets.mjs';
import * as local from '../../server/game.mjs';
import * as hosted from '../worker/game.mjs';
import { d1 } from './d1-fixture.mjs';

const json = value => JSON.parse(JSON.stringify(value));
const same = (a,b) => assert.deepEqual(json(a),json(b));
const page = {offset:0, limit:25};
// 200 tokens 3% apart; the first hundred are ranked, and every fourth of those barely trades.
const coins = Array.from({length:200}, (_, i) => ({id:'t'+i, symbol:'T'+i, name:'Token '+i, image:null,
  cap:Math.round(2e12 / 1.03 ** i), price:1, change24h:0, rank:i < 100 ? i + 1 : null, volume:i % 4 === 3 ? 1000 : KNOWN_VOLUME * 5,
  sol:false, tag:i % 2 ? 'DeFi' : 'Meme', chain:null}));
const cap = new Map(coins.map(c => [c.id, c.cap]));

/** One database played through the hosted worker (api = hosted) or the local server (api = local). */
function setup(t, api, wallets, start = '2026-12-16T10:00:00.000Z') {
  const sqlite = openDB(':memory:');
  t.after(() => sqlite.close());
  const db = api === hosted ? d1(sqlite) : sqlite;
  const state = {now:start};
  const clock = () => state.now;
  // Every UTC day gets the same pool the first time a game asks for it.
  const market = {ensure:async () => {
    const day = snapshotKey(clock());
    sqlite.prepare('INSERT OR IGNORE INTO snapshots VALUES(?,?,?)').run(day, clock(), JSON.stringify(coins));
    return sqlite.prepare('SELECT * FROM snapshots WHERE day=?').get(day);
  }};
  wallets.forEach(w => visit(sqlite, w, start));
  let requests = 0;
  const start_ = (address, body = {}, requestId = 'r' + (++requests)) => api.startGame(db, market, address, requestId, clock, body.mode, body.kind);
  const bigger = game => cap.get(game.question.left.id) > cap.get(game.question.right.id) ? game.question.left.id : game.question.right.id;
  const answer = async (game, address, right = true) => {
    const good = bigger(game), bad = good === game.question.left.id ? game.question.right.id : game.question.left.id;
    return api.answerGame(db, game.id, address, {index:game.index, tokenId:right ? good : bad}, clock());
  };
  async function play(game, address, right = true) {
    await answer(game, address, right);
    return api.nextQuestion(db, game.id, address, game.index, clock());
  }
  async function finish(game, address, marks) {
    for (const right of marks) game = await play(game, address, right);
    return game;
  }
  return {sqlite, db, state, clock, start:start_, answer, play, finish, api};
}
const rejects = (promise, code, message) => assert.rejects(async () => promise(), error => {
  assert.equal(error.code, code);
  if (message) assert.match(error.message, message);
  return true;
});

for (const [name, api] of [['hosted', hosted], ['local', local]]) {
  test(`${name}: another player's Daily Duel answers open only to those who finished that day's duel`, async t => {
    const s = setup(t, api, ['A','B','C','D']);
    const all = [true, true, true, true, true];
    const daily = await s.finish(await s.start('A', {mode:'daily'}), 'A', all);
    const free = await s.finish(await s.start('A'), 'A', all);
    assert.equal(daily.status, 'completed');
    const history = async viewer => Object.fromEntries((await api.history(s.db, 'A', viewer, s.clock(), page)).games.map(g => [g.id, g.canReview]));
    const review = (viewer, id = daily.id) => api.review(s.db, id, viewer, s.clock());

    // The owner sees everything; a player with nothing finished today sees neither game.
    assert.deepEqual(await history('A'), {[daily.id]:true, [free.id]:true});
    assert.deepEqual(await history('B'), {[daily.id]:false, [free.id]:false});
    await rejects(() => review('B'), 'review_locked', /today’s Daily Duel/);
    await rejects(() => review('B', free.id), 'review_locked', /Finish a game today/);

    // A free game played today opens free games, but not the Daily Duel: that was the way to read its answers first.
    await s.finish(await s.start('B'), 'B', [false, false, false, false, false]);
    assert.deepEqual(await history('B'), {[daily.id]:false, [free.id]:true});
    await rejects(() => review('B'), 'review_locked', /today’s Daily Duel/);
    assert.equal((await review('B', free.id)).answers.length, 5);

    // A Daily Duel under way does not open it either; a finished one does.
    let own = await s.play(await s.start('B', {mode:'daily'}), 'B');
    assert.deepEqual(await history('B'), {[daily.id]:false, [free.id]:true});
    await rejects(() => review('B'), 'review_locked');
    own = await s.finish(own, 'B', [true, false, true, true]);
    assert.equal(own.status, 'completed');
    assert.deepEqual(await history('B'), {[daily.id]:true, [free.id]:true});
    assert.equal((await review('B')).answers.length, 5);

    // C starts the duel and stops after one answer. Past midnight the day is still open for an hour: C could
    // finish it, so yesterday's answers stay locked for C and for D, who never played.
    const stalled = await s.play(await s.start('C', {mode:'daily'}), 'C');
    assert.equal(stalled.index, 2);
    s.state.now = '2026-12-17T00:30:00.000Z';
    assert.equal((await history('C'))[daily.id], false);
    await rejects(() => review('C'), 'review_locked', /opens at 01:00 UTC/);
    await rejects(() => review('D'), 'review_locked', /opens at 01:00 UTC/);
    assert.equal((await review('B')).id, daily.id);
    // Yesterday's free game follows the old rule and is open to everyone.
    assert.equal((await history('D'))[free.id], true);
    assert.equal((await review('D', free.id)).id, free.id);

    // An hour past midnight the day is closed: nobody can finish it any more, and the reviews open.
    s.state.now = '2026-12-17T01:00:00.000Z';
    assert.equal((await history('D'))[daily.id], true);
    assert.equal((await review('D')).answers.length, 5);
    assert.equal((await review('C')).answers.length, 5);
  });

  test(`${name}: a Daily Duel left unfinished is closed an hour after its day, the rounds left counted as missed`, async t => {
    const s = setup(t, api, ['A','B','C']);
    // A answers two rounds right and stops on the third question. B finishes with one right answer.
    let a = await s.play(await s.play(await s.start('A', {mode:'daily'}), 'A'), 'A');
    assert.equal(a.index, 3);
    const points = a.points;
    await s.finish(await s.start('B', {mode:'daily'}), 'B', [true, false, false, false, false]);

    // Inside the extra hour the game is still A's to finish: the open question has timed out, the rest can be played.
    s.state.now = '2026-12-17T00:59:59.999Z';
    assert.equal((await api.getGame(s.db, a.id, 'A', s.clock())).status, 'active');
    assert.equal((await api.home(s.db, 'A', s.clock())).activeGame.id, a.id);

    // At the deadline the first touch closes it. The home screen no longer offers it and today's duel is free to start.
    s.state.now = '2026-12-17T01:00:00.000Z';
    const home = await api.home(s.db, 'A', s.clock());
    assert.equal(home.activeGame, null);
    assert.equal(home.daily.status, 'available');
    assert.equal(home.profile.currentStreak, 1);
    const closed = await api.getGame(s.db, a.id, 'A', s.clock());
    assert.equal(closed.status, 'completed');
    assert.equal(closed.phase, 'result');
    assert.equal(closed.finishedAt, '2026-12-17T01:00:00.000Z');
    assert.equal(closed.score, 2);
    assert.equal(closed.points, points);
    assert.deepEqual(closed.answers.map(x => [x.correct, x.timedOut, x.points > 0]),
      [[true,false,true], [true,false,true], [false,true,false], [false,true,false], [false,true,false]]);
    assert.equal(s.sqlite.prepare('SELECT run FROM games WHERE id=?').get(a.id).run, 0);
    // The app may still send the answer or the "next" it had on screen: both get the closed game back.
    same(await api.answerGame(s.db, a.id, 'A', {index:3, tokenId:closed.answers[2].left.id}, s.clock()), closed);
    same(await api.nextQuestion(s.db, a.id, 'A', 3, s.clock()), closed);
    // It stands on its own day's board with what it scored, ahead of B, and the day's review is open.
    const board = await api.leaderboard(s.db, 'A', 'yesterday', s.clock(), page);
    assert.deepEqual(board.rows.map(r => [r.address, r.rank, r.correct]), [['A', 1, 2], ['B', 2, 1]]);
    assert.equal((await api.review(s.db, a.id, 'B', s.clock())).answers.length, 5);

    // C left a duel open too and taps Daily Duel without opening the home screen first: the old one is closed
    // and the same request deals today's.
    s.state.now = '2026-12-16T12:00:00.000Z';
    const old = await s.play(await s.start('C', {mode:'daily'}), 'C', false);
    s.state.now = '2026-12-17T08:00:00.000Z';
    const fresh = await s.start('C', {mode:'daily'}, 'tap-1');
    assert.notEqual(fresh.id, old.id);
    assert.equal(fresh.index, 1);
    assert.equal(fresh.status, 'active');
    assert.equal(s.sqlite.prepare('SELECT day FROM games WHERE id=?').get(fresh.id).day, '2026-12-17/pool-v2');
    same(await s.start('C', {mode:'daily'}, 'tap-1'), await api.getGame(s.db, fresh.id, 'C', s.clock()));
    const gone = await api.getGame(s.db, old.id, 'C', s.clock());
    assert.deepEqual([gone.status, gone.score, gone.points, gone.finishedAt], ['completed', 0, 0, '2026-12-17T01:00:00.000Z']);
    // A free game never expires: it is not on a daily board and nobody else has its pairs.
    s.state.now = '2026-12-16T12:00:00.000Z';
    const s2 = setup(t, api, ['F']);
    const freeGame = await s2.play(await s2.start('F'), 'F');
    s2.state.now = '2026-12-20T12:00:00.000Z';
    assert.equal((await api.getGame(s2.db, freeGame.id, 'F', s2.clock())).status, 'active');
  });

  test(`${name}: a podium and a top ten are judged once the day is closed, and need a right answer`, async t => {
    const wallets = Array.from({length:11}, (_, i) => 'P' + String(i).padStart(2, '0'));
    const s = setup(t, api, wallets);
    // Eleven players: P00 gets all five, P01 four, P02 none at all (third to play), the rest three or fewer.
    const marks = i => i === 0 ? [true,true,true,true,true] : i === 1 ? [true,true,true,true,false] : i === 2 ? [false,false,false,false,false]
      : i < 10 ? [true,true,true,false,false] : [true,false,false,false,false];
    const badges = async w => (await api.profile(s.db, w, s.clock())).badges;
    // The first three to finish: under the old rule each of them took the podium on the spot, P02 with 0 of 5.
    for (const i of [0, 1, 2]) await s.finish(await s.start(wallets[i], {mode:'daily'}), wallets[i], marks(i));
    for (const w of wallets.slice(0, 3)) assert.ok(!(await badges(w)).includes('podium'), w);
    for (const i of [3, 4, 5, 6, 7, 8, 9, 10]) await s.finish(await s.start(wallets[i], {mode:'daily'}), wallets[i], marks(i));
    // Nothing during the day, nothing in the extra hour.
    s.state.now = '2026-12-17T00:59:00.000Z';
    for (const w of wallets) { const b = await badges(w); assert.ok(!b.includes('podium') && !b.includes('top_ten'), w); }
    // Once the day is closed: the three best by points hold the podium (seven tie on 3 of 5; the tie for third counts
    // for each of them, as on the board), the top ten is everyone ahead of the eleventh, and no right answer means no badge.
    s.state.now = '2026-12-17T01:00:00.000Z';
    const board = (await api.leaderboard(s.db, 'P00', 'yesterday', s.clock(), page)).rows;
    assert.deepEqual(board.map(r => r.rank), [1, 2, 3, 3, 3, 3, 3, 3, 3, 10, 11]);
    const held = Object.fromEntries(await Promise.all(wallets.map(async w => [w, await badges(w)])));
    assert.deepEqual(wallets.filter(w => held[w].includes('podium')), ['P00','P01','P03','P04','P05','P06','P07','P08','P09']);
    assert.deepEqual(wallets.filter(w => held[w].includes('top_ten')), ['P00','P01','P03','P04','P05','P06','P07','P08','P09','P10']);
    assert.deepEqual(held.P02, ['first']);
    // The next day only three play. Second of three with one right answer is a podium; third of three with none is not.
    s.state.now = '2026-12-17T10:00:00.000Z';
    for (const i of [0, 10, 2]) await s.finish(await s.start(wallets[i], {mode:'daily'}), wallets[i], marks(i));
    s.state.now = '2026-12-18T01:00:00.000Z';
    assert.ok((await badges('P10')).includes('podium'));
    assert.deepEqual(await badges('P02'), ['first']);
    // A badge someone already holds is never taken back, whatever the rule says now.
    s.sqlite.prepare('UPDATE profiles SET badges=? WHERE address=?').run('["first","podium"]', 'P02');
    assert.deepEqual(await badges('P02'), ['first', 'podium']);
  });
}

test('the hosted and the local server answer the same after a stale Daily Duel is closed', async t => {
  const runs = [];
  for (const api of [hosted, local]) {
    const s = setup(t, api, ['A','B']);
    let a = await s.play(await s.start('A', {mode:'daily'}), 'A');
    await s.finish(await s.start('B', {mode:'daily'}), 'B', [true, true, false, false, false]);
    s.state.now = '2026-12-17T03:00:00.000Z';
    const home = await api.home(s.db, 'A', s.clock());
    const game = await api.getGame(s.db, a.id, 'A', s.clock());
    const history = await api.history(s.db, 'A', 'B', s.clock(), page);
    // Ids and request times differ between the two runs; everything else must match.
    const strip = value => JSON.parse(JSON.stringify(value, (key, v) => ['id','gameId','startedAt','snapshotAt'].includes(key) ? undefined : v));
    runs.push(strip({home:{...home, incoming:undefined}, game, history}));
  }
  assert.deepEqual(runs[0], runs[1]);
});

test('a snapshot keeps the trading volume and no response shows it; an Endless run through the API follows its bands', async t => {
  const rows = coins.map(c => ({id:c.id, name:c.name, symbol:c.symbol, image:null, market_cap:c.cap, current_price:1,
    price_change_percentage_24h:0, market_cap_rank:c.rank, total_volume:c.volume}));
  const stored = normalizeSnapshotCoins([{rows, solana:false}]);
  assert.equal(stored[0].volume, KNOWN_VOLUME * 5);
  assert.equal(stored[3].volume, 1000);
  assert.equal(normalizeSnapshotCoins([{rows:rows.map(r => ({...r, total_volume:undefined})), solana:false}])[0].volume, null);

  const s = setup(t, hosted, ['A']);
  let game = await s.start('A', {kind:'endless'});
  const known = new Set(coins.filter(c => c.rank && c.volume >= KNOWN_VOLUME).map(c => c.id));
  for (let round = 0; round < 9; round++) {
    const {left, right} = game.question;
    for (const token of [left, right]) {
      assert.deepEqual(Object.keys(token).sort(), ['chain','id','image','name','symbol','tag']);
      if (round < ENDLESS_KNOWN_ROUNDS) assert.ok(known.has(token.id), `question ${round + 1}: ${token.id}`);
    }
    const ratio = Math.max(cap.get(left.id), cap.get(right.id)) / Math.min(cap.get(left.id), cap.get(right.id));
    const [lo, hi] = bandFor(round, 'endless');
    assert.ok(ratio > lo && ratio <= hi, `question ${round + 1}: ${ratio}`);
    game = await s.play(game, 'A');
    assert.equal(game.status, 'active');
  }
  assert.equal(game.index, 10);
  same(game, local.getGame(s.sqlite, game.id, 'A', s.clock()));
});
