// 0.9.6 audit (15 Dec): rules and read costs fixed after the independent reviews. Each rule is played on the
// hosted worker's code and on the local server, like the final-round tests.
import assert from 'node:assert/strict';
import test from 'node:test';
import { openDB } from '../../server/database.mjs';
import { visit } from '../../server/auth.mjs';
import { snapshotKey, KNOWN_VOLUME } from '../../server/markets.mjs';
import * as local from '../../server/game.mjs';
import * as hosted from '../worker/game.mjs';
import { d1 } from './d1-fixture.mjs';

globalThis.__CAP_DUEL_MAINTENANCE__ = false;   // wrangler's "define" in production
const worker = (await import('../worker/index.mjs')).default;

const coins = Array.from({length:200}, (_, i) => ({id:'t'+i, symbol:'T'+i, name:'Token '+i, image:null,
  cap:Math.round(2e12 / 1.03 ** i), price:1, change24h:0, rank:i < 100 ? i + 1 : null, volume:KNOWN_VOLUME * 5,
  sol:false, tag:i % 2 ? 'DeFi' : 'Meme', chain:null}));
const cap = new Map(coins.map(c => [c.id, c.cap]));

function setup(t, api, wallets, start = '2026-12-16T10:00:00.000Z') {
  const sqlite = openDB(':memory:');
  t.after(() => sqlite.close());
  const prepared = [];
  const base = d1(sqlite);
  const db = api === hosted ? {...base, prepare(sql, ...rest) { prepared.push(sql); return base.prepare(sql, ...rest); }} : sqlite;
  const state = {now:start};
  const clock = () => state.now;
  const market = {ensure:async () => {
    const day = snapshotKey(clock());
    sqlite.prepare('INSERT OR IGNORE INTO snapshots VALUES(?,?,?)').run(day, clock(), JSON.stringify(coins));
    return sqlite.prepare('SELECT * FROM snapshots WHERE day=?').get(day);
  }};
  wallets.forEach(w => visit(sqlite, w, start));
  let requests = 0;
  const start_ = (address, body = {}, requestId = 'r' + (++requests)) => api.startGame(db, market, address, requestId, clock, body.mode, body.kind);
  const pick = (game, right) => {
    const good = cap.get(game.question.left.id) > cap.get(game.question.right.id) ? game.question.left.id : game.question.right.id;
    return right ? good : good === game.question.left.id ? game.question.right.id : game.question.left.id;
  };
  const answer = (game, address, right = true) => api.answerGame(db, game.id, address, {index:game.index, tokenId:right === null ? null : pick(game, right)}, clock());
  async function finish(game, address, marks) {
    for (const right of marks) { await answer(game, address, right); game = await api.nextQuestion(db, game.id, address, game.index, clock()); }
    return game;
  }
  const plan = (sql, ...args) => sqlite.prepare('EXPLAIN QUERY PLAN ' + sql).all(...args).map(row => row.detail).join(' | ');
  return {sqlite, db, state, clock, start:start_, answer, finish, plan, prepared, api};
}

for (const [name, api] of [['hosted', hosted], ['local', local]]) {
  test(`${name}: a Daily Duel closed without one answer is not a game played`, async t => {
    const s = setup(t, api, ['A', 'B', 'C']);
    const at = time => { s.state.now = time; };
    for (const day of ['16', '17', '18']) {
      at(`2026-12-${day}T10:00:00.000Z`);
      await s.start('A', {mode:'daily'});                                   // opened, never answered
      await s.answer(await s.start('B', {mode:'daily'}), 'B', false);       // one wrong answer, then left
      at(`2026-12-${day}T10:00:11.000Z`);
      await s.answer(await s.start('C', {mode:'daily'}), 'C', null);        // the fuse ran out on the first duel, then left
      at(`2026-12-${Number(day) + 1}T01:05:00.000Z`);
      assert.equal(await api.closeStaleDailies(s.db, s.clock()), 3);
    }
    at('2026-12-19T02:00:00.000Z');
    const [a, b, c] = await Promise.all(['A', 'B', 'C'].map(w => api.profile(s.db, w, s.clock())));
    // A never played: no game, no accuracy, no streak, no badge, an empty week.
    assert.deepEqual([a.games, a.points, a.accuracy, a.currentStreak, a.bestStreak, a.badges, a.week.filter(Boolean).length], [0, 0, null, 0, 0, [], 0]);
    // B and C played each day, however badly: three games, a three-day streak and the badges for both.
    for (const p of [b, c]) {
      assert.deepEqual([p.games, p.accuracy, p.currentStreak, p.bestStreak, p.week.filter(Boolean).length], [3, 0, 3, 3, 3]);
      assert.ok(p.badges.includes('first') && p.badges.includes('streak_3'), JSON.stringify(p.badges));
    }
    // The closed duels are still A's own history, five missed duels each, and A can play on.
    const history = await api.history(s.db, 'A', 'A', s.clock(), {offset:0, limit:10});
    assert.deepEqual(history.games.map(g => [g.status, g.answered, g.points]), [['completed', 5, 0], ['completed', 5, 0], ['completed', 5, 0]]);
    at('2026-12-19T10:00:00.000Z');
    const played = await s.finish(await s.start('A', {mode:'daily'}), 'A', [true, true, false, true, true]);
    assert.equal(played.phase, 'result');
    const after = await api.profile(s.db, 'A', s.clock());
    assert.deepEqual([after.games, after.currentStreak, after.bestStreak, after.badges.includes('first'), after.badges.includes('streak_3')], [1, 1, 1, true, false]);
  });

  test(`${name}: a Daily Duel start kept over midnight gets today's duel, and the same day's start is replayed`, async t => {
    const s = setup(t, api, ['A', 'B'], '2026-12-16T23:50:00.000Z');
    // A's start reply is lost; the phone asks again after the night with the same request. The cron closed the duel at 01:00.
    const lost = await s.start('A', {mode:'daily'}, 'kept');
    s.state.now = '2026-12-17T01:05:00.000Z';
    assert.equal(await api.closeStaleDailies(s.db, s.clock()), 1);
    s.state.now = '2026-12-17T09:00:00.000Z';
    const today = await s.start('A', {mode:'daily'}, 'kept');
    assert.notEqual(today.id, lost.id);
    assert.deepEqual([today.phase, today.index, today.status, today.startedAt], ['question', 1, 'active', '2026-12-17T09:00:00.000Z']);
    // B finished the duel; the same request on the same day shows that result, and on the next day deals the new duel.
    s.state.now = '2026-12-17T10:00:00.000Z';
    const done = await s.finish(await s.start('B', {mode:'daily'}, 'b-key'), 'B', [true, false, true, true, true]);
    const replay = await s.start('B', {mode:'daily'}, 'b-key');
    assert.deepEqual([replay.id, replay.phase], [done.id, 'result']);
    s.state.now = '2026-12-18T10:00:00.000Z';
    const next = await s.start('B', {mode:'daily'}, 'b-key');
    assert.notEqual(next.id, done.id);
    assert.deepEqual([next.phase, next.index, next.startedAt], ['question', 1, '2026-12-18T10:00:00.000Z']);
    // A Free play request tied to a finished game still replays it: only the Daily Duel belongs to a day.
    const free = await s.finish(await s.start('A', {mode:'free'}, 'free-key').then(async g => g.mode === 'free' ? g
      : (await s.finish(g, 'A', [true, true, true, true, true]), s.start('A', {mode:'free'}, 'free-key'))), 'A', [true, true, true, true, true]);
    s.state.now = '2026-12-19T10:00:00.000Z';
    assert.equal((await s.start('A', {mode:'free'}, 'free-key')).id, free.id);
  });
}

test('a start finds the open game and today\'s duel by index, never through the wallet\'s history', async t => {
  const s = setup(t, hosted, ['A']);
  await s.start('A', {mode:'daily'});
  const link = s.prepared.find(sql => sql.includes('INSERT OR IGNORE INTO game_requests') && sql.includes('UNION ALL'));
  assert.ok(link, 'the statement that ties a request to a game');
  const plan = s.plan(link.slice(link.indexOf('SELECT address,?1')), 'key', 'A', 'daily', '2026-12-16/pool-v2');
  assert.match(plan, /open_games/);
  assert.match(plan, /one_daily/);
  assert.doesNotMatch(plan, /wallet_history|SCAN games\b(?! USING)/, plan);
});

test('the cron finds stale duels among the unfinished games; the latest snapshot is read without a sort', async t => {
  const s = setup(t, hosted, ['A']);
  assert.match(s.plan(local.staleDailiesSql, ...local.staleDailiesArgs('2026-12-20T01:05:00.000Z')), /open_games/);
  for (const sql of [local.latestSnapshotSql, local.showcaseSql]) assert.doesNotMatch(s.plan(sql), /TEMP B-TREE/, sql);
  // "Latest" is the last day's snapshot, whenever each was written.
  s.sqlite.prepare('INSERT INTO snapshots VALUES(?,?,?)').run('2026-12-14/pool-v2', '2026-12-14T00:05:00.000Z', '[]');
  s.sqlite.prepare('INSERT INTO snapshots VALUES(?,?,?)').run('2026-12-15/pool-v2', '2026-12-15T00:07:00.000Z', '[]');
  s.sqlite.prepare('INSERT INTO snapshots VALUES(?,?,?)').run('2026-12-13/pool-v2', '2026-12-13T00:05:00.000Z', '[]');
  const health = await (await worker.fetch(new Request('https://cap-duel.example/health'), {DB:s.db, PUBLIC_ORIGIN:'https://cap-duel.example'}, {waitUntil() {}})).json();
  assert.deepEqual([health.snapshotDay, health.snapshotAt], ['2026-12-15', '2026-12-15T00:07:00.000Z']);
});

test('a board period that is not one of ours is refused, whatever JavaScript makes of its name', () => {
  for (const name of ['constructor', '__proto__', 'toString', 'hasOwnProperty', 'nope', '', undefined, null, 7]) {
    assert.throws(() => local.period(name, '2026-12-16T10:00:00.000Z'), error => error.status === 400 && error.code === 'invalid_period', String(name));
  }
  for (const name of ['day', 'yesterday', 'week', 'all', 'meme-all', 'endless-all', 'endless-week']) assert.ok(local.period(name, '2026-12-16T10:00:00.000Z').sql);
});

test('a podium is judged on the latest closed duels and kept once seen', async t => {
  const s = setup(t, hosted, ['A', 'B', 'C', 'D']);
  const day = async (date, marks) => {
    s.state.now = `2026-12-${date}T10:00:00.000Z`;
    for (const [wallet, right] of Object.entries(marks)) await s.finish(await s.start(wallet, {mode:'daily'}), wallet, right);
  };
  const all = [true, true, true, true, true], none = [false, false, false, false, false];
  await day('16', {A:all, B:all, C:all});                       // three players: A stands on the podium of the 16th
  s.state.now = '2026-12-17T02:00:00.000Z';                      // the day is closed
  assert.ok((await hosted.profile(s.db, 'A', s.clock())).badges.includes('podium'));
  // A week of duels that place A nowhere (no right answer): the place of the 16th is long out of the latest three.
  for (const date of ['17', '18', '19', '20', '21']) await day(date, {A:none, B:all, C:all, D:all});
  s.state.now = '2026-12-22T02:00:00.000Z';
  assert.ok((await hosted.profile(s.db, 'A', s.clock())).badges.includes('podium'), 'a badge once held stays');
  // D never opened the app between duels, and each finished duel still judged the one before it.
  assert.ok((await hosted.profile(s.db, 'D', s.clock())).badges.includes('podium'));
});
