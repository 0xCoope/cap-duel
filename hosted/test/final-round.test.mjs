// The final round of 2026: a Daily Duel's answers stay locked until the viewer has played it, a Daily Duel left
// unfinished is closed an hour after its day, and a podium is judged once the day is closed.
import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync } from 'node:fs';
import { openDB, weekTotalsSql, boardTotalsSql } from '../../server/database.mjs';
import { visit } from '../../server/auth.mjs';
import { bandFor, normalizeSnapshotCoins, snapshotKey, ENDLESS_KNOWN_ROUNDS, KNOWN_VOLUME } from '../../server/markets.mjs';
import * as local from '../../server/game.mjs';
import * as hosted from '../worker/game.mjs';
import { d1 } from './d1-fixture.mjs';

globalThis.__CAP_DUEL_MAINTENANCE__ = false;   // wrangler's "define" in production
const worker = (await import('../worker/index.mjs')).default;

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
  // 0.9.6: the app sends a pick again when the network drops, and sends it instead of a timeout when the fuse
  // burns out. Whatever arrives after the first accepted answer of a round changes nothing.
  test(`${name}: an answer sent again leaves the first one standing`, async t => {
    const s = setup(t, api, ['A']);
    const game = await s.start('A', {mode:'free'});
    const good = cap.get(game.question.left.id) > cap.get(game.question.right.id) ? game.question.left.id : game.question.right.id;
    const bad = good === game.question.left.id ? game.question.right.id : game.question.left.id;
    s.state.now = '2026-12-16T10:00:03.000Z';
    const first = await api.answerGame(s.db, game.id, 'A', {index:1, tokenId:good}, s.clock());
    assert.equal(first.phase, 'reveal');
    assert.deepEqual([first.score, first.answers[0].selectedId, first.answers[0].correct], [1, good, true]);
    // The same pick again, the other card, and the fuse's timeout: each gets the round as it stands.
    for (const [tokenId, at] of [[good, '2026-12-16T10:00:04.000Z'], [bad, '2026-12-16T10:00:05.000Z'], [null, '2026-12-16T10:00:20.000Z']]) {
      s.state.now = at;
      same(await api.answerGame(s.db, game.id, 'A', {index:1, tokenId}, s.clock()), first);
    }
    const row = s.sqlite.prepare('SELECT phase,position,score,points,answers,timings FROM games WHERE id=?').get(game.id);
    same({...row, answers:JSON.parse(row.answers), timings:JSON.parse(row.timings)},
      {phase:'reveal', position:1, score:1, points:first.points, answers:[good], timings:[3000]});
    // A copy that arrives after the next card is dealt does not touch that card either.
    const second = await api.nextQuestion(s.db, game.id, 'A', 1, s.clock());
    assert.deepEqual([second.phase, second.index], ['question', 2]);
    const late = await api.answerGame(s.db, game.id, 'A', {index:1, tokenId:bad}, s.clock());
    assert.deepEqual([late.phase, late.index, late.score, late.answers.length], ['question', 2, 1, 1]);
    // A pick that reaches the server after the two seconds of grace is a timeout, whatever the app sent.
    s.state.now = new Date(Date.parse(s.clock()) + 12_001).toISOString();
    const slow = await api.answerGame(s.db, game.id, 'A', {index:2, tokenId:second.question.left.id}, s.clock());
    assert.deepEqual([slow.answers[1].selectedId, slow.answers[1].correct, slow.answers[1].timedOut, slow.score], [null, false, true, 1]);
  });

  // 0.9.6: the first screen of the app is one real duel, played before signing in.
  test(`${name}: the trial duel is an easy matchup of well-known tokens, and never shows a token of the day's Daily Duel`, async t => {
    const {sqlite, db, state, start, clock} = setup(t, api, ['wA']);
    // no market yet: nothing to deal
    await rejects(() => api.demo(db), 'market_updating');
    // a pool in the database, nobody has played: the Daily Duel's tokens are worked out and left out
    sqlite.prepare('INSERT INTO snapshots VALUES(?,?,?)').run(snapshotKey(clock()), clock(), JSON.stringify(coins));
    const trial = json(await api.demo(db));
    const dailyIds = new Set(local.dailyTokens(coins, snapshotKey(clock())));
    assert.equal(dailyIds.size, 10);
    for (const side of [trial.left, trial.right]) {
      assert.ok(!dailyIds.has(side.id), 'a Daily Duel token is on the trial');
      // what a card shows before it is answered, and nothing more
      assert.deepEqual(Object.keys(side).sort(), ['chain','id','image','name','symbol','tag']);
      const coin = coins.find(c => c.id === side.id);
      assert.ok(coin.rank <= 100 && coin.volume >= KNOWN_VOLUME, 'a token few would recognise');
    }
    const [big, small] = [Math.max(trial.leftCap, trial.rightCap), Math.min(trial.leftCap, trial.rightCap)];
    assert.ok(big / small > 3 && big / small <= 10, 'the opening band');
    assert.equal(trial.winnerId, trial.leftCap > trial.rightCap ? trial.left.id : trial.right.id);
    assert.equal(Math.round(trial.differencePct), Math.round((big - small) / small * 100));
    assert.deepEqual(Object.keys(trial.leftStats).sort(), ['change24h','price','rank']);
    assert.equal(trial.snapshotAt, clock());
    // the same matchup all day, also after the Daily Duel has been dealt to a player
    const daily = await start('wA', {mode:'daily'});
    assert.equal(daily.mode, 'daily');
    assert.deepEqual(json(await api.demo(db)), trial);
    const dealt = JSON.parse(sqlite.prepare('SELECT pairs FROM daily_duels').get().pairs).flat();
    assert.deepEqual(new Set(dealt), dailyIds);
    // the next day has its own
    state.now = '2026-12-17T09:00:00.000Z';
    sqlite.prepare('INSERT INTO snapshots VALUES(?,?,?)').run(snapshotKey(clock()), clock(), JSON.stringify(coins));
    const next = json(await api.demo(db));
    assert.equal(next.snapshotAt, clock());
    assert.notDeepEqual([next.left.id, next.right.id], [trial.left.id, trial.right.id]);
  });

  // 0.9.6: the result card of a mode that does not count for the week prints the best game in that mode and the
  // accuracy, in place of a week's rank and points that such a game never moves.
  test(`${name}: a finished Free play or Meme only game brings the best in its mode and the accuracy`, async t => {
    const {db, clock, start, finish} = setup(t, api, ['wA']);
    const first = await finish(await start('wA', {mode:'free'}), 'wA', [true,true,false,false,false]);
    assert.equal(first.phase, 'result');
    assert.deepEqual(json(first.record), {best:first.points, accuracy:40});
    const second = await finish(await start('wA', {mode:'free'}), 'wA', [true,true,true,true,true]);
    assert.ok(second.points > first.points);
    assert.deepEqual(json(second.record), {best:second.points, accuracy:70});
    // a weaker game after it keeps the best
    const third = await finish(await start('wA', {mode:'free'}), 'wA', [false,false,false,false,true]);
    assert.deepEqual(json(third.record), {best:second.points, accuracy:(2 + 5 + 1) * 20 / 3});
    // Meme only keeps its own best; the accuracy is over every five-round game
    const meme = await finish(await start('wA', {mode:'free', kind:'meme'}), 'wA', [true,false,false,false,false]);
    assert.deepEqual(json(meme.record), {best:meme.points, accuracy:(2 + 5 + 1 + 1) * 20 / 4});
    // the Daily Duel and Endless keep their own cards: the week's standing, the best run
    const daily = await finish(await start('wA', {mode:'daily'}), 'wA', [true,true,true,true,true]);
    assert.equal(daily.record, null);
    assert.ok(daily.weekly);
    let endless = await start('wA', {mode:'free', kind:'endless'});
    endless = await finish(endless, 'wA', [false]);
    assert.equal(endless.phase, 'result');
    assert.equal(endless.record, null);
    // a game still being played says nothing yet, and the profile carries both bests
    const open = await start('wA', {mode:'free'});
    assert.equal(open.record, undefined);
    assert.deepEqual(json((await api.profile(db, 'wA', clock())).bestPoints), {classic:second.points, meme:meme.points});
  });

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

  test(`${name}: the deadline holds for the duels dealt from 15 Dec 2026; one begun before it can be finished whenever`, async t => {
    const s = setup(t, api, ['A','B'], '2026-12-14T20:00:00.000Z');
    // A starts the duel of 14 Dec, under that day's rules, and stops after two rounds.
    let a = await s.play(await s.play(await s.start('A', {mode:'daily'}), 'A'), 'A');
    // Days later it is still A's game: nothing closes it, the home screen offers it, and it is played to the end.
    s.state.now = '2026-12-18T09:00:00.000Z';
    assert.equal(await api.closeStaleDailies(s.db, s.clock()), 0);
    assert.equal((await api.home(s.db, 'A', s.clock())).activeGame.id, a.id);
    a = await api.getGame(s.db, a.id, 'A', s.clock());
    assert.deepEqual([a.status, a.index, a.score], ['active', 3, 2]);
    a = await s.finish(a, 'A', [true, true, true]);                       // the question left open has timed out; the last two count
    assert.deepEqual([a.status, a.score, a.finishedAt], ['completed', 4, '2026-12-18T09:00:00.000Z']);
    assert.deepEqual(a.answers.map(x => [x.correct, x.timedOut]), [[true,false], [true,false], [false,true], [true,false], [true,false]]);
    totalsMatch(s.sqlite);
    // B starts the duel of 15 Dec, the first under the deadline, and stops: it is closed an hour after its day.
    s.state.now = '2026-12-15T20:00:00.000Z';
    const b = await s.play(await s.start('B', {mode:'daily'}), 'B');
    s.state.now = '2026-12-16T00:59:59.999Z';
    assert.equal((await api.getGame(s.db, b.id, 'B', s.clock())).status, 'active');
    s.state.now = '2026-12-16T01:00:00.000Z';
    const closed = await api.getGame(s.db, b.id, 'B', s.clock());
    assert.deepEqual([closed.status, closed.score, closed.finishedAt], ['completed', 1, '2026-12-16T01:00:00.000Z']);
  });

  test(`${name}: the cron closes the Daily Duels left unfinished, so a closed week no longer changes when their players come back`, async t => {
    const s = setup(t, api, ['A','B','C','D'], '2026-12-20T10:00:00.000Z');   // a Sunday
    const a = await s.finish(await s.start('A', {mode:'daily'}), 'A', [true, true, true, true]);
    assert.equal(a.index, 5);                                                   // A stops on the last question
    const b = await s.finish(await s.start('B', {mode:'daily'}), 'B', [true, false, false, false, false]);
    await s.play(await s.start('C'), 'C');                                      // a free game left open never expires
    s.state.now = '2026-12-21T00:30:00.000Z';
    await s.play(await s.start('D', {mode:'daily'}), 'D');                      // Monday's duel, still open all day
    const open = () => s.sqlite.prepare('SELECT COUNT(*) AS n FROM games WHERE finished IS NULL').get().n;
    const sunday = () => s.sqlite.prepare("SELECT address, points, correct FROM week_points WHERE week='2026-12-14' ORDER BY address").all().map(r => [r.address, r.points, r.correct]);
    // A second before the deadline nothing is closed.
    s.state.now = '2026-12-21T00:59:59.999Z';
    assert.equal(await api.closeStaleDailies(s.db, s.clock()), 0);
    assert.deepEqual([open(), sunday()], [3, [['B', b.points, 1]]]);
    // At 01:00 the cron closes A's duel: it is on Sunday's board and in last week's totals without A opening the app.
    s.state.now = '2026-12-21T01:00:00.000Z';
    assert.equal(await api.closeStaleDailies(s.db, s.clock()), 1);
    assert.deepEqual({...s.sqlite.prepare('SELECT finished, phase, score, points FROM games WHERE id=?').get(a.id)},
      {finished:'2026-12-21T01:00:00.000Z', phase:'result', score:4, points:a.points});
    assert.deepEqual([open(), sunday()], [2, [['A', a.points, 4], ['B', b.points, 1]]]);
    assert.equal(s.sqlite.prepare("SELECT players FROM daily_counts WHERE day='2026-12-20/pool-v2'").get().players, 2);
    totalsMatch(s.sqlite);
    assert.equal(await api.closeStaleDailies(s.db, s.clock()), 0);
    // When A comes back on Wednesday nothing about last week moves.
    s.state.now = '2026-12-23T12:00:00.000Z';
    const before = sunday();
    assert.equal((await api.home(s.db, 'A', s.clock())).activeGame, null);
    assert.deepEqual(sunday(), before);
  });

  test(`${name}: an answer that is refused still closes a Daily Duel past its deadline, and a repeated start deals the new day`, async t => {
    const s = setup(t, api, ['A','B','C']);
    const a = await s.play(await s.start('A', {mode:'daily'}), 'A');
    const b = await s.play(await s.start('B', {mode:'daily'}), 'B');
    const c = await s.play(await s.start('C', {mode:'daily'}, 'same-tap'), 'C');
    s.state.now = '2026-12-17T08:00:00.000Z';
    const finished = id => s.sqlite.prepare('SELECT finished FROM games WHERE id=?').get(id).finished;
    // An answer for a round the game never reached is refused; the duel is closed all the same. (The local
    // server used to undo the close together with the refused request.)
    await rejects(() => api.answerGame(s.db, a.id, 'A', {index:6, tokenId:null}, s.clock()), 'unexpected_question');
    assert.equal(finished(a.id), '2026-12-17T01:00:00.000Z');
    // A "next" for such a round gets the closed game.
    assert.deepEqual([(await api.nextQuestion(s.db, b.id, 'B', 6, s.clock())).status, finished(b.id)], ['completed', '2026-12-17T01:00:00.000Z']);
    // The start whose answer was lost is sent again with its request id a day later: yesterday's duel is closed
    // and the request deals today's.
    const fresh = await s.start('C', {mode:'daily'}, 'same-tap');
    assert.notEqual(fresh.id, c.id);
    assert.deepEqual([fresh.status, fresh.index, s.sqlite.prepare('SELECT day FROM games WHERE id=?').get(fresh.id).day], ['active', 1, '2026-12-17/pool-v2']);
    assert.equal(finished(c.id), '2026-12-17T01:00:00.000Z');
    same(await s.start('C', {mode:'daily'}, 'same-tap'), await api.getGame(s.db, fresh.id, 'C', s.clock()));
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

test('over a hundred days no trial duel shows a token of that day\'s Daily Duel', () => {
  // Dealt without the filter, about one day in seven would put a Daily Duel token (and its market cap) on the first screen.
  for (let d = 0; d < 100; d++) {
    const day = new Date(Date.UTC(2027, 0, 1 + d)).toISOString().slice(0,10) + '/pool-v2';
    const daily = new Set(local.dailyTokens(coins, day));
    const trial = local.demoDuel({day, taken:day.slice(0,10) + 'T00:05:00.000Z', coins:JSON.stringify(coins)}, null);
    assert.ok(trial && !daily.has(trial.left.id) && !daily.has(trial.right.id), day);
    // pairs stored for the day count too, should they ever differ from the ones worked out
    const stored = {pairs:JSON.stringify([[trial.left.id, 't150']])};
    const again = local.demoDuel({day, taken:day, coins:JSON.stringify(coins)}, stored);
    assert.ok(![again.left.id, again.right.id].includes(trial.left.id), day);
  }
});

test('an answer that lands while a stale Daily Duel is being closed stays in the closed game', async t => {
  const s = setup(t, hosted, ['A']);
  let a = await s.play(await s.start('A', {mode:'daily'}), 'A');
  await s.answer(a, 'A');
  s.state.now = '2026-12-17T00:59:58.000Z';
  a = await hosted.nextQuestion(s.db, a.id, 'A', 2, s.clock());           // round three is asked two seconds before the deadline
  assert.equal(a.index, 3);
  // The answer leaves at 00:59:59.9. The same wallet's home request reads the game at 01:00:00.0, finds it past
  // its deadline with two answers, and its close reaches the database after the answer was written.
  let answering = async () => { s.state.now = '2026-12-17T00:59:59.900Z'; await s.answer(a, 'A'); };
  const racing = new Proxy(s.db, {get(db, key) {
    if (key !== 'prepare') return typeof db[key] === 'function' ? db[key].bind(db) : db[key];
    return sql => {
      const statement = db.prepare(sql);
      if (sql !== local.closeDailySql) return statement;
      return {bind:(...args) => ({run:async () => {
        const first = answering; answering = null;
        if (first) await first();
        return statement.bind(...args).run();
      }})};
    };
  }});
  const home = await hosted.home(racing, 'A', '2026-12-17T01:00:00.000Z');
  assert.equal(answering, null);                                          // the close was reached, and the answer got in before it
  assert.equal(home.activeGame, null);
  const closed = await hosted.getGame(s.db, a.id, 'A', '2026-12-17T01:00:00.000Z');
  assert.deepEqual([closed.status, closed.score, closed.finishedAt], ['completed', 3, '2026-12-17T01:00:00.000Z']);
  assert.deepEqual(closed.answers.map(x => [x.correct, x.timedOut]), [[true,false], [true,false], [true,false], [false,true], [false,true]]);
  assert.equal(closed.points, closed.answers.reduce((sum, x) => sum + x.points, 0));
  totalsMatch(s.sqlite);
  // The statement itself: a close worked out from an older read of the game changes nothing.
  const s2 = setup(t, local, ['B']);
  const b = await s2.play(await s2.start('B', {mode:'daily'}), 'B');
  const stale = s2.sqlite.prepare('SELECT * FROM games WHERE id=?').get(b.id);
  await s2.answer(b, 'B');
  assert.equal(s2.sqlite.prepare(local.closeDailySql).run(...local.closedDaily(stale)).changes, 0);
  assert.equal(s2.sqlite.prepare(local.closeDailySql).run(...local.closedDaily(s2.sqlite.prepare('SELECT * FROM games WHERE id=?').get(b.id))).changes, 1);
});

test('the worker closes the unfinished Daily Duels in the hour after the deadline, and at no other hour', async t => {
  const s = setup(t, hosted, ['A'], '2026-12-20T10:00:00.000Z');
  const a = await s.play(await s.start('A', {mode:'daily'}), 'A');
  // The day has its snapshot with whole hints, so the cron's market upkeep has nothing to fetch.
  s.sqlite.prepare('INSERT INTO snapshots VALUES(?,?,?)').run('2026-12-21/pool-v2', '2026-12-21T00:05:00.000Z', JSON.stringify(coins));
  t.mock.method(globalThis, 'fetch', async () => { throw new Error('the cron asked the network'); });
  t.mock.method(console, 'log', () => {});
  const env = {DB:s.db}, background = [], ctx = {waitUntil:work => background.push(work)};
  const finished = () => s.sqlite.prepare('SELECT finished FROM games WHERE id=?').get(a.id).finished;
  const cron = async time => {
    t.mock.timers.setTime(Date.parse(time));
    await worker.scheduled({cron:'*/15 * * * *'}, env, ctx);
    await Promise.all(background);
  };
  t.mock.timers.enable({apis:['Date'], now:Date.parse('2026-12-21T00:45:02.000Z')});
  await cron('2026-12-21T00:45:02.000Z');                                 // before the deadline
  assert.equal(finished(), null);
  await cron('2026-12-21T02:00:02.000Z');                                 // not the hour of the close: left to the first touch
  assert.equal(finished(), null);
  await cron('2026-12-21T01:00:02.000Z');
  assert.equal(finished(), '2026-12-21T01:00:00.000Z');
  assert.equal(s.sqlite.prepare("SELECT players FROM daily_counts WHERE day='2026-12-20/pool-v2'").get().players, 1);
});

test('the migration that goes to D1 is the one these tests run', () => {
  const sql = text => text.split('\n').filter(line => !line.startsWith('--')).join('\n').trim();
  assert.equal(sql(readFileSync(new URL('../drizzle/0012_week_totals.sql', import.meta.url), 'utf8')), sql(weekTotalsSql));
  assert.equal(sql(readFileSync(new URL('../drizzle/0016_board_totals.sql', import.meta.url), 'utf8')), sql(boardTotalsSql));
});

// What week_points and daily_counts must hold, worked out from the games themselves.
const mondayOf = day => { const d = new Date(day.slice(0,10) + 'T00:00:00.000Z'); d.setUTCDate(d.getUTCDate() - (d.getUTCDay() + 6) % 7); return d.toISOString().slice(0,10); };
function totalsFromGames(sqlite) {
  const weeks = new Map(), days = new Map();
  for (const g of sqlite.prepare("SELECT * FROM games WHERE mode='daily' AND finished IS NOT NULL").all()) {
    const key = mondayOf(g.finished < '2026-12-15' ? g.finished : g.day) + ' ' + g.address;
    const row = weeks.get(key) ?? {points:0, correct:0, games:0};
    weeks.set(key, {points:row.points + g.points, correct:row.correct + g.score, games:row.games + 1});
    days.set(g.day, (days.get(g.day) ?? 0) + 1);
  }
  // The boards kept under a name in place of a week (0016): All time sums, Endless and Meme only hold the best.
  for (const g of sqlite.prepare('SELECT * FROM games WHERE finished IS NOT NULL').all()) {
    const add = (board, value, best) => {
      const key = board + ' ' + g.address, row = weeks.get(key) ?? {points:best ? -Infinity : 0, correct:0, games:0};
      weeks.set(key, {points:best ? Math.max(row.points, value) : row.points + value, correct:row.correct + g.score, games:row.games + 1});
    };
    if (g.kind !== 'endless' && (g.mode === 'daily' || g.finished < '2026-12-14')) add('all', g.points, false);
    if (g.kind === 'endless') add('endless-all', g.score, true);
    if (g.kind === 'meme') add('meme-all', g.points, true);
  }
  return {weeks:[...weeks].sort().map(([key, row]) => [key, row.points, row.correct, row.games]), days:[...days].sort()};
}
const totalsKept = sqlite => ({
  weeks:sqlite.prepare('SELECT week, address, points, correct, games FROM week_points ORDER BY week, address').all().map(r => [r.week + ' ' + r.address, r.points, r.correct, r.games]),
  days:sqlite.prepare('SELECT day, players FROM daily_counts ORDER BY day').all().map(r => [r.day, r.players])});
const totalsMatch = sqlite => assert.deepEqual(totalsKept(sqlite), totalsFromGames(sqlite));

for (const [name, api] of [['hosted', hosted], ['local', local]]) {
  test(`${name}: the week's points and the day's player count follow every change to a Daily Duel`, async t => {
    const s = setup(t, api, ['A','B','C','D'], '2026-12-19T10:00:00.000Z');
    const week = async (viewer, now = s.clock()) => {
      const b = await api.leaderboard(s.db, viewer, 'week', now, page);
      return {rows:b.rows.map(r => [r.address, r.rank, r.points, r.correct, r.games]), own:[b.own.rank, b.own.points], total:b.total};
    };
    const empty = {rows:[], own:[null, 0], total:0};
    assert.deepEqual(await week('A'), empty);
    // Saturday 19 Dec: A and B finish, C stops half way. Only finished duels count; free games never do.
    const a1 = await s.finish(await s.start('A', {mode:'daily'}), 'A', [true, true, true, false, false]);
    const b1 = await s.finish(await s.start('B', {mode:'daily'}), 'B', [true, false, false, false, false]);
    let c1 = await s.play(await s.start('C', {mode:'daily'}), 'C');
    await s.finish(await s.start('D'), 'D', [true, true, true, true, true]);
    totalsMatch(s.sqlite);
    assert.deepEqual(await week('C'), {rows:[['A', 1, a1.points, 3, 1], ['B', 2, b1.points, 1, 1]], own:[null, 0], total:2});
    assert.equal((await api.home(s.db, 'A', s.clock())).daily.players, 2);
    assert.deepEqual((await api.home(s.db, 'B', s.clock())).weekly.rank, 2);
    // Among Seeker Genesis holders only B is on the board: first of one, and A has no place there.
    s.sqlite.prepare("UPDATE profiles SET genesis=1 WHERE address IN ('B','D')").run();
    const holders = await api.leaderboard(s.db, 'A', 'week', s.clock(), page, true);
    assert.deepEqual([holders.rows.map(r => [r.address, r.rank]), holders.total, holders.own.rank], [[['B', 1]], 1, null]);
    assert.equal((await api.leaderboard(s.db, 'B', 'week', s.clock(), page, true)).own.rank, 1);

    // Sunday 20 Dec: A plays again; B starts late and finishes after midnight, inside the extra hour (the question
    // left open has timed out by then). That duel belongs to Sunday's week, not to the week that has just begun,
    // and it takes B past A.
    s.state.now = '2026-12-20T23:50:00.000Z';
    const a2 = await s.finish(await s.start('A', {mode:'daily'}), 'A', [true, false, false, false, false]);
    let b2 = await s.play(await s.start('B', {mode:'daily'}), 'B');
    s.state.now = '2026-12-21T00:20:00.000Z';
    b2 = await s.finish(b2, 'B', [true, true, true, true]);
    assert.equal(b2.status, 'completed');
    assert.deepEqual(b2.answers.map(x => x.timedOut), [false, true, false, false, false]);
    assert.ok(b1.points + b2.points > a1.points + a2.points);
    totalsMatch(s.sqlite);
    assert.deepEqual(await week('A'), empty);                                  // Monday's board starts empty
    assert.equal(b2.weekly.rank, null);                                        // and B's late Sunday duel is not on it
    const sunday = await week('A', '2026-12-20T23:59:00.000Z');
    assert.deepEqual(sunday.rows.map(r => [r[0], r[1], r[4]]), [['B', 1, 2], ['A', 2, 2]]);
    assert.equal(sunday.rows[0][2], b1.points + b2.points);
    assert.equal(sunday.rows[1][2], a1.points + a2.points);
    assert.equal((await api.home(s.db, 'A', s.clock())).yesterday.players, 2);

    // C's Saturday duel is closed on first touch (here on Monday) and still lands in its own day and week.
    assert.equal((await api.getGame(s.db, c1.id, 'C', s.clock())).status, 'completed');
    totalsMatch(s.sqlite);
    assert.deepEqual((await week('C', '2026-12-20T23:59:00.000Z')).own, [3, c1.points]);
    assert.equal(s.sqlite.prepare("SELECT players FROM daily_counts WHERE day='2026-12-19/pool-v2'").get().players, 3);

    // Whatever else touches a finished duel keeps the totals true: a correction by hand, a wallet removed
    // (how test wallets leave the database), a duel reopened, a finished duel inserted, another game mode.
    const sql = text => { s.sqlite.prepare(text).run(); totalsMatch(s.sqlite); };
    sql(`UPDATE games SET points=points+7, score=score+1 WHERE id='${a1.id}'`);
    sql(`UPDATE games SET position=5 WHERE id='${a2.id}'`);
    sql(`UPDATE games SET finished=NULL, phase='reveal' WHERE id='${b1.id}'`);
    sql(`UPDATE games SET finished='2026-12-19T12:00:00.000Z', phase='result' WHERE id='${b1.id}'`);
    sql(`UPDATE games SET mode='free' WHERE id='${b2.id}'`);
    sql(`UPDATE games SET mode='daily' WHERE id='${b2.id}'`);
    s.sqlite.prepare('DELETE FROM game_requests WHERE address=?').run('C');
    sql(`DELETE FROM games WHERE address='C'`);
    assert.equal(s.sqlite.prepare("SELECT COUNT(*) AS n FROM week_points WHERE address='C'").get().n, 0);
    s.sqlite.prepare('INSERT INTO snapshots VALUES(?,?,?)').run('2026-12-13/pool-v2', '2026-12-13T00:05:00.000Z', '[]');
    sql(`INSERT INTO games (id,address,day,started,finished,position,phase,pairs,answers,score,mode,points,kind)
      VALUES('late','D','2026-12-13/pool-v2','2026-12-13T23:47:00.000Z','2026-12-14T00:06:00.000Z',5,'result','[]','[]',5,'daily',906,'classic')`);
    // That last one is the duel the board already counts in the week of 14 Dec, where it was finished: it stays there.
    assert.deepEqual(s.sqlite.prepare("SELECT week, points FROM week_points WHERE address='D' ORDER BY week").all().map(r => [r.week, r.points]), [['2026-12-14', 906], ['all', 906]]);
    assert.deepEqual((await week('D', '2026-12-20T12:00:00.000Z')).own, [1, 906]);
  });
}

for (const [name, api] of [['hosted', hosted], ['local', local]]) {
  test(`${name}: a badge a player already holds is not looked up again`, async t => {
    const s = setup(t, api, ['A','B']);
    const asked = [];
    const spy = {...s.db, prepare:(sql, ...rest) => { asked.push(sql); return s.db.prepare(sql, ...rest); }};
    const lookups = async () => {
      asked.length = 0;
      const badges = (await api.profile(spy, 'A', s.clock())).badges.map(b => b.id ?? b);
      const facts = asked.find(sql => / AS (topTen|shared|challenged|tookChallenge)\b/.test(sql)) ?? '';
      return {badges, podium:asked.includes(local.podiumSql), rival:asked.includes(local.rivalSql),
        facts:['topTen','shared','challenged','tookChallenge'].filter(key => facts.includes(` AS ${key}`))};
    };
    const hold = badges => s.sqlite.prepare('UPDATE profiles SET badges=? WHERE address=?').run(JSON.stringify(badges), 'A');

    const fresh = await lookups();
    assert.deepEqual([fresh.podium, fresh.rival, fresh.facts], [true, true, ['topTen','shared','challenged','tookChallenge']]);
    // Half of them held: only the other half is asked for, and the held ones are still on the profile.
    hold(['rival', 'top_ten', 'challenger']);
    const half = await lookups();
    assert.deepEqual([half.podium, half.rival, half.facts], [true, false, ['shared','tookChallenge']]);
    for (const id of ['rival', 'top_ten', 'challenger']) assert.ok(half.badges.includes(id), id);
    // All six held: none of the three look-ups runs.
    hold(['podium', 'rival', 'top_ten', 'show_off', 'challenger', 'game_on']);
    const all = await lookups();
    assert.deepEqual([all.podium, all.rival, all.facts], [false, false, []]);
    for (const id of ['podium', 'rival', 'top_ten', 'show_off', 'challenger', 'game_on']) assert.ok(all.badges.includes(id), id);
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

test('0.9.6 site: pages carry a content policy, /privacy/ is /privacy, a mistyped address gets a page and the API keeps its JSON', async () => {
  const env = {DB:{prepare() { throw new Error('a site page must not touch the database'); }}, PUBLIC_ORIGIN:'https://cap-duel.example'};
  const get = (path, method = 'GET') => worker.fetch(new Request(env.PUBLIC_ORIGIN + path, {method}), env, {waitUntil() {}});
  for (const path of ['/', '/privacy', '/privacy/', '/terms', '/terms/']) {
    const page = await get(path);
    assert.equal(page.status, 200, path);
    assert.match(page.headers.get('content-type'), /^text\/html/);
    assert.match(page.headers.get('content-security-policy'), /default-src 'none'.*frame-ancestors 'none'/);
    assert.equal(page.headers.get('x-content-type-options'), 'nosniff');
    assert.match(await page.text(), path.startsWith('/privacy') ? /<h1>Privacy Policy<\/h1>/ : path.startsWith('/terms') ? /<h1>Terms of Use<\/h1>/ : /Which cap is bigger\?/);
  }
  // What the store's agreement asks of the terms: Solana Mobile is named as no party to them.
  assert.match(await (await get('/terms')).text(), /Solana Mobile, Inc\. and its affiliates are not a party to these terms/);
  const landing = await (await get('/')).text();
  assert.match(landing, /<link rel="canonical" href="https:\/\/cap-duel\.example\/">/);
  assert.doesNotMatch(landing, /hundreds of tokens|powered by/);
  for (const path of ['/nope', '/privacy/extra', '/index.html']) {
    const missing = await get(path);
    assert.equal(missing.status, 404, path);
    assert.match(missing.headers.get('content-type'), /^text\/html/);
    assert.match(await missing.text(), /<h1>Page not found<\/h1>/);
  }
  assert.equal((await get('/nope', 'HEAD')).status, 404);
  // The app and scripts still get JSON errors: an unknown API route, and a page address asked with POST.
  const api = await get('/v1/nope');
  assert.equal(api.status, 401);
  assert.match(api.headers.get('content-type'), /json/);
  const post = await get('/nope', 'POST');
  assert.equal(post.status, 404);
  assert.equal((await post.json()).error.code, 'not_found');
});
