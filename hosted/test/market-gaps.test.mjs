// A CoinGecko that answers only in part, or not at all (final round of 2026): the day's snapshot survives a
// failed list, it is asked for again by the cron, the card hints follow at once and are finished later, free
// modes play on the last snapshot, and a day without a market does not break a streak.
import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { openDB, marketGapsSql, shareCardsSql, badgeRaritySql } from '../../server/database.mjs';
import { visit } from '../../server/auth.mjs';
import { chainLists, excludedCategories, marketData, memePool, snapshotKey, tagLists } from '../../server/markets.mjs';
import * as local from '../../server/game.mjs';
import * as hosted from '../worker/game.mjs';
import { RETRY_MS, enrichSnapshot, keepMarket, marketSource } from '../worker/markets.mjs';
import { d1 } from './d1-fixture.mjs';

globalThis.__CAP_DUEL_MAINTENANCE__ = false;   // wrangler's "define" in production
const worker = (await import('../worker/index.mjs')).default;

const listing = (id, cap, rank = null) => ({id, name:'Name ' + id, symbol:id.replace(/[^a-z0-9]/g, ''), image:null, market_cap:Math.floor(cap),
  market_cap_rank:rank, total_volume:50_000_000});
const top = () => Array.from({length:60}, (_, i) => listing('coin-' + i, 1e12 / 1.06 ** i, i + 1));
const memes = Array.from({length:12}, (_, i) => listing('meme-' + i, 1e9 / 1.08 ** i));
const allLists = () => ({
  'solana-ecosystem':Array.from({length:15}, (_, i) => listing('sol-' + i, 5e9 / 1.07 ** i)),
  'solana-meme-coins':memes,
  stablecoins:[{id:'coin-7'}],                       // a mirror asset inside the top list
  'meme-token':[...memes, {id:'coin-5'}], 'decentralized-finance-defi':[{id:'coin-1'}, {id:'coin-2'}], 'layer-1':[{id:'coin-0'}],
  'ethereum-ecosystem':[{id:'coin-1'}, {id:'coin-3'}],
});
const HINT_LISTS = chainLists.length + tagLists.length + 1, SNAPSHOT_LISTS = 4 + excludedCategories.length;

/** A CoinGecko whose lists can be made to fail: fail.set('stablecoins', 500). Keys: a category, 'top', 'ids', 'platforms'. */
function coingecko() {
  const calls = [], fail = new Map(), extra = [], lists = allLists();
  const fetchImpl = async url => {
    const q = url.searchParams;
    const key = url.pathname.endsWith('/asset_platforms') ? 'platforms' : q.get('category') ?? (q.get('ids') ? 'ids' : 'top');
    calls.push(key);
    if (fail.has(key)) return new Response('{}', {status:fail.get(key)});
    if (key === 'platforms') return Response.json([{native_coin_id:'coin-0'}]);
    return Response.json(key === 'top' ? [...top(), ...extra] : lists[key] ?? []);
  };
  return {calls, fail, extra, lists, fetchImpl};
}
function setup(t, start) {
  const sqlite = openDB(':memory:');
  t.after(() => sqlite.close());
  sqlite.exec(readFileSync(new URL('../drizzle/0001_market_refresh.sql', import.meta.url), 'utf8'));
  const state = {now:start}, clock = () => state.now, cg = coingecko();
  const after = ms => { state.now = new Date(Date.parse(state.now) + ms).toISOString(); };
  const db = d1(sqlite);
  const stored = (day = snapshotKey(clock())) => { const row = sqlite.prepare('SELECT coins FROM snapshots WHERE day=?').get(day); return row && JSON.parse(row.coins); };
  const ids = day => stored(day).map(c => c.id);
  const quiet = t.mock.method(console, 'warn', () => {});
  return {sqlite, db, state, clock, cg, after, stored, ids, quiet, source:(defer = null) => marketSource(db, {}, clock, cg.fetchImpl, defer)};
}
const updating = error => error.code === 'market_updating';
const minute = 60_000;

test('the migrations that go to D1 are the ones these tests run', () => {
  const sql = text => text.split('\n').filter(line => !line.startsWith('--')).join('\n').trim();
  for (const [file, mirror] of [['0013_market_gaps.sql', marketGapsSql], ['0014_share_cards.sql', shareCardsSql], ['0015_badge_rarity.sql', badgeRaritySql]]) {
    assert.equal(sql(readFileSync(new URL('../drizzle/' + file, import.meta.url), 'utf8')), sql(mirror), file);
  }
});

test('a snapshot must be whole in the first ten minutes of the day; later a failed list no longer stops the game', async t => {
  const s = setup(t, '2026-12-19T12:00:00.000Z');
  await s.source().ensure();                                             // yesterday's market, whole
  assert.ok(!s.ids().includes('coin-7') && s.ids().includes('coin-8') && s.ids().includes('sol-3') && s.ids().includes('meme-3'));
  assert.equal(s.cg.calls.length, SNAPSHOT_LISTS + HINT_LISTS);

  // 00:03 UTC: one list of mirror assets fails. Still inside the strict window: no snapshot, and nobody asks
  // CoinGecko again for a minute and a half.
  s.state.now = '2026-12-20T00:03:00.000Z';
  s.cg.extra.push(listing('newcomer', 3e11, 61), listing('coin-7b', 2e11, 62));
  s.cg.lists.stablecoins.push({id:'coin-9'});                             // in yesterday's pool, a mirror asset as of today
  s.cg.fail.set('tokenized-stock', 500);
  assert.ok(RETRY_MS >= 60_000);                                          // CoinGecko counts its limit per minute
  await assert.rejects(s.source().ensure(), updating);
  assert.equal(s.stored(), undefined);
  let asked = s.cg.calls.length;
  s.after(RETRY_MS - 1000);
  await assert.rejects(s.source().ensure(), updating);
  assert.equal(s.cg.calls.length, asked);
  s.after(1000);
  await assert.rejects(s.source().ensure(), updating);                   // asked again, failed again
  assert.equal(s.cg.calls.length, asked + SNAPSHOT_LISTS);

  // 00:12: the list still fails. The snapshot is taken from the lists that loaded, and because new tokens could
  // not be checked against the failed list, the pool keeps to yesterday's tokens.
  s.state.now = '2026-12-20T00:12:00.000Z';
  const row = await s.source().ensure();
  assert.equal(row.day, '2026-12-20/pool-v2');
  assert.ok(!s.ids().includes('newcomer') && !s.ids().includes('coin-7b'));
  assert.ok(!s.ids().includes('coin-7') && !s.ids().includes('coin-9'));  // the lists that did load still exclude
  assert.deepEqual(s.ids().sort(), s.ids('2026-12-19/pool-v2').filter(id => id !== 'coin-9').sort());
  assert.ok(s.quiet.mock.calls.some(call => /partial: 0 pool and 1 exclusion/.test(call.arguments[0])));

  // A Solana list that fails only makes the day's pool smaller; when every list loads, new tokens come in.
  s.state.now = '2026-12-21T00:12:00.000Z';
  s.cg.fail.clear(); s.cg.fail.set('solana-ecosystem', 429);
  await s.source().ensure();
  assert.ok(s.ids().includes('newcomer') && !s.ids().some(id => id.startsWith('sol-')) && s.ids().includes('meme-3'));

  // The global top list is the market itself: without it there is no snapshot at any hour.
  s.state.now = '2026-12-22T09:00:00.000Z';
  s.cg.fail.clear(); s.cg.fail.set('top', 503);
  await assert.rejects(s.source().ensure(), updating);
  // With no earlier snapshot to keep to, a failed list of mirror assets still stops the snapshot.
  s.cg.fail.clear(); s.cg.fail.set('stablecoins', 500);
  s.sqlite.prepare('DELETE FROM snapshots').run();
  s.after(RETRY_MS);
  await assert.rejects(s.source().ensure(), updating);
  assert.ok(s.quiet.mock.calls.some(call => /exclusion lists unavailable/.test(call.arguments[1])));
});

test('a category CoinGecko no longer has (404) is an empty list, not a failure', async t => {
  const s = setup(t, '2026-12-20T00:01:00.000Z');                         // inside the strict window
  s.cg.fail.set('tokenized-stock', 404); s.cg.fail.set('gaming', 404);
  const row = await s.source().ensure();
  assert.ok(JSON.parse(row.coins).some(c => c.tag === 'Meme'));
  assert.equal(s.sqlite.prepare('SELECT COUNT(*) AS n FROM hint_refresh').get().n, 0);   // and the hints are whole
});

test('card hints come with the snapshot; a missing list is asked for again, at most seven times a day', async t => {
  const s = setup(t, '2026-12-19T12:00:00.000Z');
  const first = await s.source().ensure();
  // Hints are in the row the first game of the day is dealt from: Meme only works from the first second.
  const coin = id => s.stored().find(c => c.id === id);
  assert.equal(JSON.parse(first.coins).find(c => c.id === 'coin-5').tag, 'Meme');
  assert.deepEqual([coin('coin-1').tag, coin('coin-1').chain, coin('coin-0').tag, coin('coin-0').chain, coin('meme-2').chain], ['DeFi', 'Ethereum', 'L1', null, 'Solana']);
  assert.equal(memePool(s.stored()).length, 13);

  // A player's request does not wait for the hints: they are fetched behind it.
  s.state.now = '2026-12-20T00:00:05.000Z';
  const deferred = [];
  const quick = await s.source(work => deferred.push(work)).ensure();
  assert.equal(JSON.parse(quick.coins)[0].tag, undefined);
  assert.equal(deferred.length, 1);
  await deferred[0];
  assert.equal(coin('coin-5').tag, 'Meme');
  // Whole hints are never asked for again.
  let asked = s.cg.calls.length;
  s.after(15 * minute);
  assert.deepEqual(await keepMarket(s.db, {}, s.clock, s.cg.fetchImpl), {day:'2026-12-20/pool-v2', added:false, complete:true});
  assert.equal(s.cg.calls.length, asked);

  // Next day the Meme list fails with the snapshot. What loaded is on the cards at once; Meme only is dealt
  // from yesterday's snapshot until the list arrives.
  s.state.now = '2026-12-21T00:00:05.000Z';
  s.cg.fail.set('meme-token', 500);
  await s.source().ensure();
  assert.deepEqual([coin('coin-1').tag, coin('coin-5').tag, memePool(s.stored()).length], ['DeFi', null, 0]);
  assert.deepEqual({...s.sqlite.prepare('SELECT day,tries,loaded,retry_after FROM hint_refresh').get()},
    {day:'2026-12-21/pool-v2', tries:1, loaded:HINT_LISTS - 1, retry_after:Date.parse(s.clock()) + 14 * minute});
  assert.equal((await s.source().playable('meme')).day, '2026-12-20/pool-v2');
  assert.equal((await s.source().playable('classic')).day, '2026-12-21/pool-v2');
  assert.equal((await s.source().playable('endless')).day, '2026-12-21/pool-v2');
  // The cron ten minutes later waits; the one at 00:15 asks again and gets everything.
  asked = s.cg.calls.length;
  s.state.now = '2026-12-21T00:10:00.000Z';
  assert.equal((await keepMarket(s.db, {}, s.clock, s.cg.fetchImpl)).complete, false);
  assert.equal(s.cg.calls.length, asked);
  s.state.now = '2026-12-21T00:15:00.000Z';
  s.cg.fail.clear();
  assert.deepEqual(await keepMarket(s.db, {}, s.clock, s.cg.fetchImpl), {day:'2026-12-21/pool-v2', added:true, complete:true});
  assert.deepEqual(s.cg.calls.slice(asked), ['meme-token']);              // only the list that was missing
  assert.equal(coin('coin-5').tag, 'Meme');
  assert.equal(s.sqlite.prepare('SELECT COUNT(*) AS n FROM hint_refresh').get().n, 0);
  assert.equal((await s.source().playable('meme')).day, '2026-12-21/pool-v2');

  // A list that fails all day: seven attempts (at once, then after 15 min, 30 min, 1 h, 2 h, 4 h, 8 h) and no more.
  s.state.now = '2026-12-22T00:00:05.000Z';
  s.cg.fail.set('gaming', 500);
  await s.source().ensure();
  asked = s.cg.calls.length;
  const attempts = [];
  for (let tick = 1; tick <= 95; tick++) {                                // every cron of the day
    s.state.now = new Date(Date.parse('2026-12-22T00:00:00.000Z') + tick * 15 * minute).toISOString();
    const before = s.cg.calls.length;
    await enrichSnapshot(s.db, {}, s.clock, s.cg.fetchImpl);
    if (s.cg.calls.length > before) attempts.push(s.clock().slice(11, 16));
  }
  assert.deepEqual(attempts, ['00:15', '00:45', '01:45', '03:45', '07:45', '15:45']);
  assert.deepEqual(s.cg.calls.slice(asked), attempts.map(() => 'gaming'));
  assert.equal(coin('coin-5').tag, 'Meme');                               // the lists that load are on the cards all day
  // Hints that did not load at all leave the snapshot as it is and are asked for again.
  // (After the strict window: one of the hint lists, Solana memes, is also a list of the pool.)
  s.state.now = '2026-12-23T00:20:05.000Z';
  for (const key of [...chainLists, ...tagLists].map(([category]) => category).concat('platforms')) s.cg.fail.set(key, 500);
  await s.source().ensure();
  assert.equal(s.stored()[0].tag, undefined);
  assert.equal(s.sqlite.prepare('SELECT loaded FROM hint_refresh').get().loaded, 0);
  assert.equal(s.sqlite.prepare('SELECT COUNT(*) AS n FROM hint_refresh').get().n, 1);   // older days are cleared
});

test('a later attempt at the card hints adds to the lists that loaded before and never takes a hint away', async t => {
  const s = setup(t, '2026-12-21T00:20:05.000Z');
  const coin = id => s.stored().find(c => c.id === id);
  const state = () => ({...s.sqlite.prepare('SELECT tries,loaded,lists FROM hint_refresh').get()});
  // coin-2 is in two category lists (Gaming wins over DeFi), coin-3 in two chain lists (Ethereum wins over Base).
  s.cg.lists.gaming = [{id:'coin-2'}, {id:'coin-9'}];
  s.cg.lists['base-ecosystem'] = [{id:'coin-3'}, {id:'coin-4'}];
  // First attempt: the Meme and DeFi lists and Base load with the chains' own coins, everything else fails.
  const all = [...chainLists, ...tagLists].map(([category]) => category);
  const first = ['solana-meme-coins', 'base-ecosystem', 'meme-token', 'decentralized-finance-defi'];
  for (const key of all.filter(key => !first.includes(key))) s.cg.fail.set(key, 500);
  await s.source().ensure();
  assert.equal(state().loaded, first.length + 1);
  assert.deepEqual([memePool(s.stored()).length, coin('coin-5').tag, coin('coin-2').tag, coin('coin-3').chain, coin('coin-1').tag, coin('coin-0').tag],
    [13, 'Meme', 'DeFi', 'Base', 'DeFi', 'L1']);
  // Second attempt: CoinGecko now fails the lists it gave before and gives two others. Nobody asks for the
  // lists already here; Meme only keeps its pool, and the new lists take their place in the order of the hints.
  for (const key of first.concat('platforms')) s.cg.fail.set(key, 500);
  for (const key of ['gaming', 'ethereum-ecosystem']) s.cg.fail.delete(key);
  let asked = s.cg.calls.length;
  s.after(15 * minute);
  assert.deepEqual(await enrichSnapshot(s.db, {}, s.clock, s.cg.fetchImpl), {day:'2026-12-21/pool-v2', added:true, complete:false});
  assert.deepEqual(s.cg.calls.slice(asked).sort(), all.filter(key => !first.includes(key)).sort());
  assert.equal(state().loaded, first.length + 3);
  assert.deepEqual([memePool(s.stored()).length, coin('coin-5').tag, coin('coin-2').tag, coin('coin-9').tag, coin('coin-3').chain, coin('coin-4').chain,
    coin('coin-1').chain, coin('coin-1').tag, coin('coin-0').tag], [13, 'Meme', 'Gaming', 'Gaming', 'Ethereum', 'Base', 'Ethereum', 'DeFi', 'L1']);
  // The row keeps the pool's tokens of each list that loaded, and nothing of a list that has not.
  const lists = JSON.parse(state().lists);
  assert.deepEqual([lists[all.indexOf('gaming')], lists[all.indexOf('ethereum-ecosystem')], lists[all.indexOf('layer-1')], lists[all.length]],
    [['coin-2', 'coin-9'], ['coin-1', 'coin-3'], null, ['coin-0']]);
  // An attempt that loads nothing new changes nothing; the last one completes the hints and clears the row.
  for (const key of all) s.cg.fail.set(key, 500);
  const before = JSON.stringify(s.stored());
  s.after(30 * minute);
  assert.deepEqual(await enrichSnapshot(s.db, {}, s.clock, s.cg.fetchImpl), {day:'2026-12-21/pool-v2', added:false, complete:false});
  assert.equal(JSON.stringify(s.stored()), before);
  assert.deepEqual([state().tries, state().loaded], [3, first.length + 3]);
  s.cg.fail.clear();
  asked = s.cg.calls.length;
  s.after(60 * minute);
  assert.deepEqual(await enrichSnapshot(s.db, {}, s.clock, s.cg.fetchImpl), {day:'2026-12-21/pool-v2', added:true, complete:true});
  assert.equal(s.cg.calls.length, asked + all.length - first.length - 2);
  assert.equal(s.sqlite.prepare('SELECT COUNT(*) AS n FROM hint_refresh').get().n, 0);
  // The cards read as if every list had loaded at once.
  const whole = setup(t, '2026-12-21T00:20:05.000Z');
  whole.cg.lists.gaming = s.cg.lists.gaming;
  whole.cg.lists['base-ecosystem'] = s.cg.lists['base-ecosystem'];
  await whole.source().ensure();
  assert.deepEqual(s.stored().map(c => [c.id, c.chain, c.tag]), whole.stored().map(c => [c.id, c.chain, c.tag]));
});

test('the 15-minute cron takes the snapshot when the day has none, and records the days that had no market', async t => {
  const s = setup(t, '2026-12-10T08:00:00.000Z');
  await s.source().ensure();
  // CoinGecko is down from the 11th: every cron asks, none gets a snapshot.
  s.cg.fail.set('top', 500);
  for (const now of ['2026-12-11T00:00:00.000Z', '2026-12-11T00:15:00.000Z', '2026-12-12T23:45:00.000Z']) {
    s.state.now = now;
    const before = s.cg.calls.length;
    await assert.rejects(keepMarket(s.db, {}, s.clock, s.cg.fetchImpl), updating);
    assert.ok(s.cg.calls.length > before, now);
  }
  assert.equal(s.sqlite.prepare('SELECT COUNT(*) AS n FROM void_days').get().n, 0);
  // It is back on the 13th: the cron takes the snapshot, hints included, and the two days without a market are recorded.
  s.state.now = '2026-12-13T00:15:00.000Z';
  s.cg.fail.clear();
  assert.deepEqual(await keepMarket(s.db, {}, s.clock, s.cg.fetchImpl), {day:'2026-12-13/pool-v2', taken:true});
  assert.equal(s.stored().find(c => c.id === 'coin-5').tag, 'Meme');
  assert.deepEqual(s.sqlite.prepare('SELECT day FROM void_days ORDER BY day').all().map(r => r.day), ['2026-12-11', '2026-12-12']);
  // The local server keeps the same record.
  const other = openDB(':memory:');
  t.after(() => other.close());
  const market = marketData(other, {clock:s.clock, fetchImpl:s.cg.fetchImpl});
  s.state.now = '2026-12-10T08:00:00.000Z';
  await market.ensure();
  s.state.now = '2026-12-13T00:15:00.000Z';
  await market.ensure();
  assert.deepEqual(other.prepare('SELECT day FROM void_days ORDER BY day').all().map(r => r.day), ['2026-12-11', '2026-12-12']);
});

for (const [name, api] of [['hosted', hosted], ['local', local]]) {
  test(`${name}: without today's market the Daily Duel waits, the other modes play on the last snapshot, and a streak survives`, async t => {
    const s = setup(t, '2026-12-09T10:00:00.000Z');
    const db = api === hosted ? s.db : s.sqlite;
    // The local server holds off for 30 s of real time after a failed attempt, so it gets a new source once the market is back.
    const source = () => api === hosted ? s.source() : marketData(s.sqlite, {clock:s.clock, fetchImpl:s.cg.fetchImpl});
    let market = source();
    for (const wallet of ['A', 'B']) visit(s.sqlite, wallet, s.clock());
    let requests = 0;
    const start = (address, mode, kind) => api.startGame(db, market, address, 'r' + (++requests), s.clock, mode, kind);
    const caps = () => new Map(s.sqlite.prepare('SELECT coins FROM snapshots').all().flatMap(r => JSON.parse(r.coins)).map(c => [c.id, c.cap]));
    // Right answers for four questions, then wrong ones: a Daily Duel or a free game ends after five, an Endless run on its first miss.
    async function finish(game, address) {
      const cap = caps();
      for (let asked = 0; game.status === 'active' && asked < 8; asked++) {
        const {left, right} = game.question;
        const bigger = cap.get(left.id) > cap.get(right.id) ? left.id : right.id;
        await api.answerGame(db, game.id, address, {index:game.index, tokenId:asked < 4 ? bigger : bigger === left.id ? right.id : left.id}, s.clock());
        game = await api.nextQuestion(db, game.id, address, game.index, s.clock());
      }
      return game;
    }
    const daily = async (address, day) => { s.state.now = day + 'T10:00:00.000Z'; return finish(await start(address, 'daily'), address); };
    const streak = async address => { const p = await api.profile(db, address, s.clock()); return [p.currentStreak, p.bestStreak]; };

    // A plays on the 9th and 10th, B on the 9th only.
    await daily('A', '2026-12-09'); await daily('B', '2026-12-09'); await daily('A', '2026-12-10');
    assert.deepEqual(await streak('A'), [2, 2]);

    // The 11th and 12th: no market. No Daily Duel; free play, Endless and Meme only are dealt from the 10th.
    s.state.now = '2026-12-11T10:00:00.000Z';
    s.cg.fail.set('top', 500);
    await assert.rejects(start('A', 'daily'), updating);
    for (const kind of ['classic', 'endless', 'meme']) {
      s.after(2 * minute);
      const game = await start('A', 'free', kind);
      assert.equal(game.snapshotAt.slice(0, 10), '2026-12-10', kind);
      assert.equal((await finish(game, 'A')).status, 'completed', kind);
    }
    assert.deepEqual(await streak('A'), [2, 2]);                           // yesterday's duel still counts today
    s.state.now = '2026-12-12T10:00:00.000Z';
    await assert.rejects(start('A', 'daily'), updating);

    // The 13th: the market is back. For A the two days without a Daily Duel are not a miss; B skipped the
    // 10th, when there was one, and starts again from one.
    s.cg.fail.clear();
    market = source();
    await daily('A', '2026-12-13'); await daily('B', '2026-12-13');
    assert.deepEqual(await streak('A'), [3, 3]);
    assert.deepEqual(await streak('B'), [1, 1]);
    s.state.now = '2026-12-14T23:00:00.000Z';
    assert.deepEqual(await streak('A'), [3, 3]);                           // alive until the end of the next day
    s.state.now = '2026-12-15T00:30:00.000Z';
    assert.deepEqual(await streak('A'), [0, 3]);                           // the 14th had a market and no duel from A
  });
}

test('the worker itself: the 15-minute cron takes a missing snapshot, and a game start does not wait for the hints', async t => {
  const wallet = '4Nd1mYQzvgV8Vr3Z3nYb7TqDUE7NcM1xWcQJ9pT6aB1A', token = '7'.repeat(43);
  const s = setup(t, new Date().toISOString());
  t.mock.method(globalThis, 'fetch', s.cg.fetchImpl);
  const env = {DB:s.db, PUBLIC_ORIGIN:'https://cap-duel.example'};
  const background = [], ctx = {waitUntil:work => background.push(work)};
  const today = () => s.stored(snapshotKey(new Date().toISOString()));

  await worker.scheduled({cron:'*/15 * * * *'}, env, ctx);
  await Promise.all(background);
  assert.equal(today().find(c => c.id === 'coin-5').tag, 'Meme');
  assert.equal(s.cg.calls.length, SNAPSHOT_LISTS + HINT_LISTS);
  // The next run finds the snapshot and its hints whole: CoinGecko is not asked again.
  await worker.scheduled({cron:'*/15 * * * *'}, env, ctx);
  await Promise.all(background);
  assert.equal(s.cg.calls.length, SNAPSHOT_LISTS + HINT_LISTS);

  // A day with no snapshot yet: the first player's game is dealt as soon as the snapshot is stored.
  s.sqlite.prepare('DELETE FROM snapshots').run();
  visit(s.sqlite, wallet, new Date().toISOString());
  s.sqlite.prepare('INSERT INTO sessions VALUES(?,?,?)').run(createHash('sha256').update(token).digest('hex'), wallet, '2999-01-01T00:00:00.000Z');
  background.length = 0;
  const response = await worker.fetch(new Request(env.PUBLIC_ORIGIN + '/v1/games', {method:'POST',
    headers:{'x-cap-duel-session':'Bearer ' + token, 'content-type':'application/json', 'x-cap-duel-client':'17'},
    body:JSON.stringify({requestId:'first-of-the-day', mode:'daily'})}), env, ctx);
  const game = await response.json();
  assert.equal(response.status, 200, JSON.stringify(game));
  assert.equal(game.status, 'active');
  assert.ok(background.length >= 1);
  await Promise.all(background);
  assert.equal(today().find(c => c.id === 'coin-5').tag, 'Meme');
});

test('badge rarity is counted every six hours and read from one stored row in between', async t => {
  const { badgeRarity, RARITY_STALE } = await import('../worker/avatars.mjs');
  const sqlite = openDB(':memory:');
  t.after(() => sqlite.close());
  const hold = (address, badges) => sqlite.prepare('INSERT INTO profiles(address,last_day,streak,best_streak,badges) VALUES(?,?,0,0,?)')
    .run(address, '2026-12-14', JSON.stringify(badges));
  hold('wallet-A', ['first', 'perfect']); hold('wallet-B', ['first']); hold('wallet-C', []);
  const base = d1(sqlite), asked = [];
  const db = {...base, prepare:sql => { asked.push(sql); return base.prepare(sql); }};
  const counts = () => asked.filter(sql => sql.includes('json_each')).length;
  // Each call is more than five minutes after the last one, as a fresh server instance would see it.
  const start = Date.parse('2026-12-20T10:00:00.000Z'), minute = 60_000;

  assert.deepEqual(await badgeRarity(db, start), {first:100, perfect:50});
  assert.equal(counts(), 1);
  assert.deepEqual(await badgeRarity(db, start + minute), {first:100, perfect:50});
  assert.equal(asked.length, 4, 'within five minutes this instance asks the database nothing');

  hold('wallet-D', ['first', 'perfect']);                                // 3 of 3 holders have "first", 2 have "perfect"
  assert.deepEqual(await badgeRarity(db, start + 10 * minute), {first:100, perfect:50}, 'the stored count serves the hour');
  assert.deepEqual(await badgeRarity(db, start + 50 * minute), {first:100, perfect:50});
  assert.equal(counts(), 1, 'no second count within the hour');

  assert.deepEqual(await badgeRarity(db, start + RARITY_STALE + minute), {first:100, perfect:67});
  assert.equal(counts(), 2);
  assert.deepEqual(sqlite.prepare('SELECT id, at FROM badge_rarity').all().map(row => ({...row})), [{id:1, at:start + RARITY_STALE + minute}]);

  // A row that cannot be read is counted afresh, not served and not fatal.
  sqlite.prepare("UPDATE badge_rarity SET value='{broken', at=?").run(start + 3 * RARITY_STALE);
  assert.deepEqual(await badgeRarity(db, start + 3 * RARITY_STALE + minute), {first:100, perfect:67});
  assert.equal(counts(), 3);
});
