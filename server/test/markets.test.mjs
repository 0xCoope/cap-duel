import assert from 'node:assert/strict';
import test from 'node:test';
import { openDB } from '../database.mjs';
import { BANDS, KNOWN_RANK, KNOWN_VOLUME, ENDLESS_KNOWN_ROUNDS, bandFor, knownTokens, nextPair, KNOWN_ROUNDS, chainLists, excludedCategories, hintsFrom, makePairs, marketData, seededRandom, snapshotKey, tagLists, withHints } from '../markets.mjs';
import { answerGame, getGame, nextQuestion, review, startGame } from '../game.mjs';

const ratio = (caps, [a, b]) => Math.max(caps.get(a), caps.get(b)) / Math.min(caps.get(a), caps.get(b));
// A realistic pool: caps fall about 3% per rank from $2T, with some jitter.
const pool = Array.from({length:300}, (_, i) => ({id:'c'+i, cap:Math.round(2e12 / 1.03 ** i * (1 + (i * 7919 % 13) / 100)), sol:i % 3 === 0}));

test('five disjoint matchups that get closer every round, reproducible for the Daily Duel', () => {
  const caps = new Map(pool.map(c => [c.id, c.cap]));
  for (let i = 0; i < 200; i++) {
    const pairs = makePairs(pool);
    assert.equal(pairs.length, 5);
    assert.equal(new Set(pairs.flat()).size, 10);
    pairs.forEach((pair, round) => {
      const [lo, hi] = BANDS[round];
      const r = ratio(caps, pair);
      assert.ok(r > lo && r <= hi, `round ${round + 1} ratio ${r}`);
    });
  }
  assert.deepEqual(makePairs(pool, seededRandom('2026-12-10/pool-v2')), makePairs(pool, seededRandom('2026-12-10/pool-v2')));
  assert.notDeepEqual(makePairs(pool, seededRandom('2026-12-10/pool-v2')), makePairs(pool, seededRandom('2026-12-11/pool-v2')));
});

test('rounds open far apart and tighten; Endless holds each gap for three questions, then stays at 2-8%', () => {
  assert.deepEqual(BANDS[0], [3, 10]);
  assert.deepEqual(BANDS[4], [1.05, 1.15]);
  for (let round = 1; round < BANDS.length; round++) assert.ok(BANDS[round][1] <= BANDS[round - 1][0] + 1e-9);
  assert.deepEqual([0, 1, 2, 3, 4].map(round => bandFor(round)), BANDS);
  const endless = round => bandFor(round, 'endless');
  assert.deepEqual([0, 1, 2].map(endless), [BANDS[0], BANDS[0], BANDS[0]]);
  assert.deepEqual([3, 5, 6, 8, 9, 11, 12, 14].map(endless), [BANDS[1], BANDS[1], BANDS[2], BANDS[2], BANDS[3], BANDS[3], BANDS[4], BANDS[4]]);
  assert.deepEqual([15, 40, 99].map(endless), [[1.02, 1.08], [1.02, 1.08], [1.02, 1.08]]);
  const caps = new Map(pool.map(c => [c.id, c.cap]));
  for (let i = 0; i < 50; i++) {
    let pairs = makePairs(pool, Math.random, 'endless');
    assert.equal(pairs.length, 5);
    while (pairs.length < 18) pairs = [...pairs, nextPair(pool, pairs)];
    assert.equal(new Set(pairs.flat()).size, 36);
    pairs.forEach((pair, round) => {
      const [lo, hi] = endless(round), r = ratio(caps, pair);
      assert.ok(r > lo && r <= hi, `endless round ${round + 1} ratio ${r}`);
    });
  }
});

test('sparse pools fall back to the closest free neighbours; tiny or tied pools are rejected', () => {
  const sparse = Array.from({length:12}, (_, i) => ({id:'s'+i, cap:3 ** i * 1e6}));
  for (let i = 0; i < 50; i++) {
    const pairs = makePairs(sparse);
    assert.equal(new Set(pairs.flat()).size, 10);
  }
  assert.equal(makePairs(sparse.slice(0, 9)), null);
  assert.equal(makePairs(Array.from({length:12}, (_, i) => ({id:'t'+i, cap:1e9 + i}))), null);
});

test('same-day pool upgrade preserves previous snapshots, answers and reviews; the new pool filters mirrors', async t => {
  const db = openDB(':memory:');
  t.after(() => db.close());
  const day = '2026-12-05', clock = () => day + 'T11:00:00.000Z';
  const oldCoins = Array.from({length:12}, (_,i) => ({
    id:'old-'+i, name:'Old '+i, symbol:'OLD'+i, image:null, cap:(i+1)*1e6,
  }));
  const oldKey = day + '/global100-v1';
  const old = {day:oldKey, taken:day+'T10:00:00.000Z', coins:JSON.stringify(oldCoins)};
  db.prepare('INSERT INTO snapshots (day,taken,coins) VALUES(?,?,?)').run(oldKey,old.taken,old.coins);
  const oldMarkets = {ensure:async () => old};
  for (const wallet of ['pending','completed','new'])
    db.prepare('INSERT INTO profiles(address,last_day,streak,best_streak) VALUES(?,?,1,1)').run(wallet,day);
  const open = await startGame(db,oldMarkets,'pending','a',clock);
  const saved = answerGame(db,open.id,'pending',{index:1,tokenId:open.question.left.id},clock());
  let past = await startGame(db,oldMarkets,'completed','b',clock);
  for (let index = 1; index <= 5; index++) {
    answerGame(db,past.id,'completed',{index,tokenId:past.question.right.id},clock());
    past = nextQuestion(db,past.id,'completed',index,clock());
  }
  const savedReview = review(db,past.id,'completed',clock());

  const seen = [];
  const listing = (id, market_cap, extra={}) => ({id,name:id,symbol:id,image:'https://example.com/'+id,market_cap,
    current_price:1.5,price_change_percentage_24h:-2.5,market_cap_rank:7,...extra});
  const ranked = Array.from({length:200}, (_,i) => listing(i===0?'solana':'global-'+i, Math.floor(100e9 / 1.03 ** i)));
  ranked[3] = listing('tether', ranked[3].market_cap);
  ranked[4] = listing('wrapped-thing', ranked[4].market_cap, {name:'Wrapped Thing'});
  const markets = marketData(db,{clock,fetchImpl:async url => {
    const p = url.searchParams;
    if (url.pathname.endsWith('/asset_platforms')) { seen.push('platforms'); return Response.json([{id:'eth',native_coin_id:'global-3'}]); }
    assert.equal(p.get('vs_currency'), 'usd');
    const kind = p.get('category') ?? (p.has('ids') ? 'ids' : 'top');
    seen.push(kind);
    if (kind === 'top') { assert.equal(p.get('per_page'), '200'); return Response.json(ranked); }
    if (kind === 'ids') { assert.ok(p.get('ids').split(',').includes('seeker')); return Response.json([listing('seeker',123456789)]); }
    if (kind === 'solana-ecosystem') return Response.json([listing('solana',1),listing('jupiter',999999999)]);
    if (kind === 'solana-meme-coins') return Response.json([listing('bonk',1234567890)]);
    if (kind === 'stablecoins') return Response.json([listing('tether',1)]);
    if (kind === 'meme-token') return Response.json([listing('bonk',1),listing('global-1',1)]);
    if (kind === 'ethereum-ecosystem') return Response.json([listing('global-1',1),listing('bonk',1)]);
    return Response.json([]);
  }});
  const [newSnapshot, concurrent] = await Promise.all([markets.ensure(),markets.ensure()]);
  const hintCategories = [...chainLists, ...tagLists].map(([category]) => category);
  assert.deepEqual(seen.toSorted(), ['ids','platforms','solana-ecosystem','solana-meme-coins','top',...excludedCategories,...hintCategories].toSorted());
  assert.equal(newSnapshot.day, snapshotKey(clock()));
  assert.equal(newSnapshot.day,concurrent.day);
  const coins = JSON.parse(newSnapshot.coins);
  const byId = new Map(coins.map(c => [c.id, c]));
  assert.equal(coins.length, 198 + 3);
  assert.ok(!byId.has('tether') && !byId.has('wrapped-thing'));
  assert.equal(byId.get('solana').cap, ranked[0].market_cap);
  assert.equal(byId.get('solana').sol, true);
  assert.equal(byId.get('global-1').sol, false);
  assert.equal(byId.get('seeker').sol, true);
  assert.deepEqual([byId.get('bonk').price, byId.get('bonk').change24h, byId.get('bonk').rank], [1.5, -2.5, 7]);
  // Hints: Solana pool tokens stay Solana; other chains and the first category come from the lists.
  assert.deepEqual([byId.get('bonk').chain, byId.get('bonk').tag], ['Solana', 'Meme']);
  assert.deepEqual([byId.get('global-1').chain, byId.get('global-1').tag], ['Ethereum', 'Meme']);
  assert.deepEqual([byId.get('global-2').chain, byId.get('global-2').tag], [null, null]);
  assert.equal(db.prepare('SELECT coins FROM snapshots WHERE day=?').get(oldKey).coins,old.coins);
  assert.deepEqual((await startGame(db,markets,'pending','resume',clock)).answers,saved.answers);
  assert.deepEqual(getGame(db,open.id,'pending',clock()).question,saved.question);
  assert.deepEqual(review(db,past.id,'completed',clock()),savedReview);
  const fresh = await startGame(db,markets,'new','c',clock);
  assert.equal(fresh.snapshotAt,clock());
  assert.equal(db.prepare('SELECT day FROM games WHERE id=?').get(fresh.id).day,newSnapshot.day);
  assert.equal(seen.length, 5 + excludedCategories.length + chainLists.length + tagLists.length);
});

test('the first rounds deal well-known tokens from the top 100', () => {
  const ranked = pool.map((c, i) => ({...c, rank:i + 1}));
  const rank = new Map(ranked.map(c => [c.id, c.rank]));
  for (let i = 0; i < 1000; i++) {
    const pairs = makePairs(ranked);
    pairs.slice(0, KNOWN_ROUNDS).forEach(pair => pair.forEach(id => assert.ok(rank.get(id) <= KNOWN_RANK, id)));
  }
});

test('well-known means the top 100 with real trading volume; a pool without volumes keeps its pairs', () => {
  // Every fourth token of the top 100 barely trades, like LEO or GT.
  const traded = pool.map((c, i) => ({...c, rank:i + 1, volume:i % 4 === 3 ? KNOWN_VOLUME - 1 : KNOWN_VOLUME}));
  const known = new Set(knownTokens(traded).map(c => c.id));
  assert.equal(known.size, 75);
  assert.ok(known.has('c0') && !known.has('c3') && !known.has('c100'));
  for (let i = 0; i < 1000; i++) {
    makePairs(traded).slice(0, KNOWN_ROUNDS).forEach(pair => pair.forEach(id => assert.ok(known.has(id), id)));
  }
  // An Endless run opens with six questions between well-known tokens.
  for (let i = 0; i < 200; i++) {
    let pairs = makePairs(traded, Math.random, 'endless');
    while (pairs.length < ENDLESS_KNOWN_ROUNDS + 2) pairs = [...pairs, nextPair(traded, pairs)];
    pairs.slice(0, ENDLESS_KNOWN_ROUNDS).forEach(pair => pair.forEach(id => assert.ok(known.has(id), id)));
  }
  // A token with no volume in a pool that has volumes is not well-known; null never passes the threshold.
  assert.equal(knownTokens([{id:'a', rank:1, volume:null}, {id:'b', rank:2, volume:KNOWN_VOLUME}]).map(c => c.id).join(), 'b');
  // Too few well-known tokens for a band: the rest of the top 100 steps in before the long tail does.
  const thin = pool.map((c, i) => ({...c, rank:i + 1, volume:i < 2 ? KNOWN_VOLUME : 0}));
  const rank = new Map(thin.map(c => [c.id, c.rank]));
  for (let i = 0; i < 200; i++) {
    makePairs(thin).slice(0, KNOWN_ROUNDS).forEach(pair => pair.forEach(id => assert.ok(rank.get(id) <= KNOWN_RANK, id)));
  }
  // Snapshots taken before the volume was stored: rank alone decides, and a day already dealt stays as it was
  // (these pairs were dealt by the rules before the change).
  const ranked = pool.map((c, i) => ({...c, rank:i + 1}));
  assert.equal(knownTokens(ranked).length, 100);
  assert.deepEqual(makePairs(ranked, seededRandom('2026-12-14/pool-v2')), [['c56','c98'],['c40','c7'],['c177','c193'],['c20','c30'],['c239','c234']]);
  assert.deepEqual(makePairs(pool, seededRandom('2026-12-13/pool-v2')), [['c81','c117'],['c129','c97'],['c212','c199'],['c24','c31'],['c149','c150']]);
});

test('hints: home chain order, layer-1 coins without a chain, failed lists skipped', () => {
  const chains = chainLists.map(() => null), tags = tagLists.map(() => null);
  const chain = label => chainLists.findIndex(([, l]) => l === label), tag = label => tagLists.findIndex(([, l]) => l === label);
  chains[chain('Solana')] = [{id:'useless'}];
  chains[chain('Ethereum')] = [{id:'pepe'},{id:'link'},{id:'bnb'},{id:'useless'},{id:'render-token'}];
  chains[chain('Base')] = [{id:'link'},{id:'brett'}];
  chains[chain('BNB Chain')] = [{id:'bnb'}];
  tags[tag('Meme')] = [{id:'pepe'},{id:'brett'},{id:'bonk'},{id:'useless'}];
  tags[tag('Exchange')] = [{id:'bnb'}];
  tags[tag('L1')] = [{id:'solana'},{id:'bnb'},{id:'btc'}];
  chains[chain('BNB Chain')].push({id:'cosmos'});
  const coins = withHints([{id:'pepe'},{id:'link',sol:true},{id:'brett'},{id:'bonk',sol:true},{id:'solana',sol:true},{id:'btc'},
    {id:'bnb'},{id:'useless',sol:true},{id:'render-token',sol:true},{id:'jup',sol:true},{id:'xyz'},{id:'cosmos'}],
    hintsFrom(chains, tags, ['cosmos', null]));
  assert.deepEqual(coins.map(c => [c.id, c.chain, c.tag]), [
    ['pepe','Ethereum','Meme'], ['link','Ethereum',null], ['brett','Base','Meme'], ['bonk','Solana','Meme'],
    ['solana','Solana','L1'], ['btc',null,'L1'], ['bnb',null,'Exchange'], ['useless','Solana','Meme'],
    ['render-token','Solana',null], ['jup','Solana',null], ['xyz',null,null], ['cosmos',null,'L1']]);
});
