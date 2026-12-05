import assert from 'node:assert/strict';
import test from 'node:test';
import { openDB } from '../database.mjs';
import { makePairs, marketData } from '../markets.mjs';
import { answerGame, getGame, nextQuestion, review, startGame } from '../game.mjs';

const ratio = (caps, [a, b]) => Math.max(caps.get(a), caps.get(b)) / Math.min(caps.get(a), caps.get(b));

test('opening gaps, close finals, champion rotation, sparse closest-pair fallback', () => {
  for (const values of [[1,2,4,8,16,32,36,100], [1,2,4,8,16,32,39,100]]) {
    const coins = values.map((v, i) => ({id:String(i), cap:v * 1e6}));
    const caps = new Map(coins.map(c => [c.id,c.cap]));
    for (let i = 0; i < 50; i++) {
      const pairs = makePairs(coins);
      assert.ok(ratio(caps, pairs[0]) >= 2);
      assert.equal(ratio(caps, pairs[4]), values[6] / values[5]);
      assert.equal(new Set(pairs.map(p => p.toSorted().join('/'))).size, 5);
      let champion = null, wins = 0, prior = [];
      for (const pair of pairs) {
        if (champion) assert.ok(pair.includes(champion));
        else assert.ok(pair.every(id => !prior.includes(id)));
        const winner = caps.get(pair[0]) > caps.get(pair[1]) ? pair[0] : pair[1];
        wins = winner === champion ? wins+1 : 1;
        champion = wins === 2 ? null : winner;
        prior = pair;
      }
    }
  }
});

test('same-day expansion preserves previous snapshots, answers and reviews', async t => {
  const db = openDB(':memory:');
  t.after(() => db.close());
  const day = '2026-12-05', clock = () => day + 'T11:00:00.000Z';
  const oldCoins = Array.from({length:8}, (_,i) => ({
    id:'old-'+i, name:'Old '+i, symbol:'OLD'+i, image:null, cap:(i+1)*1e6,
  }));
  const old = {day, taken:day+'T10:00:00.000Z', coins:JSON.stringify(oldCoins)};
  db.prepare('INSERT INTO snapshots (day,taken,coins) VALUES(?,?,?)').run(day,old.taken,old.coins);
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

  let calls = 0;
  const listing = (id, market_cap) => ({id,name:id,symbol:id,image:'https://example.com/'+id,market_cap});
  const ranked = Array.from({length:100}, (_,i) => listing(i===0?'solana':'global-'+i, Math.floor(100e6 / (i+1))));
  const markets = marketData(db,{clock,fetchImpl:async url => {
    calls++;
    assert.equal(url.searchParams.get('vs_currency'), 'usd');
    if (url.searchParams.has('ids')) return Response.json([listing('solana',7),listing('bonk',123456)]);
    assert.equal(url.searchParams.get('page'), '1');
    assert.equal(url.searchParams.get('per_page'), '100');
    assert.equal(url.searchParams.get('order'), 'market_cap_desc');
    return Response.json(ranked);
  }});
  const [newSnapshot, concurrent] = await Promise.all([markets.ensure(),markets.ensure()]);
  assert.equal(calls,2);
  assert.equal(newSnapshot.day,concurrent.day);
  const coins=JSON.parse(newSnapshot.coins);
  assert.equal(coins.length,101);
  assert.equal(coins.find(c=>c.id==='solana').cap,ranked[0].market_cap);
  assert.ok(coins.some(c=>c.id==='bonk'));
  assert.ok(ranked.every(r=>coins.some(c=>c.id===r.id)));
  assert.equal(db.prepare('SELECT coins FROM snapshots WHERE day=?').get(day).coins,old.coins);
  assert.deepEqual((await startGame(db,markets,'pending','resume',clock)).answers,saved.answers);
  assert.deepEqual(getGame(db,open.id,'pending',clock()).question,saved.question);
  assert.deepEqual(review(db,past.id,'completed',clock()),savedReview);
  const fresh=await startGame(db,markets,'new','c',clock);
  assert.equal(fresh.snapshotAt,clock());
  assert.equal(db.prepare('SELECT day FROM games WHERE id=?').get(fresh.id).day,newSnapshot.day);
  assert.equal(calls,2);
});
