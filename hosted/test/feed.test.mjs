import test from 'node:test';
import assert from 'node:assert/strict';
import { openDB } from '../../server/database.mjs';
import { snapshotKey } from '../../server/markets.mjs';
import { receiveMarketFeed } from '../worker/feed.mjs';
import { diagnostic, marketSource } from '../worker/markets.mjs';
import { d1 } from './d1-fixture.mjs';

test('daily authenticated market feed validates UTC and the complete pool, preserving the first snapshot',async t=>{
  const sqlite=openDB(':memory:');
  t.after(()=>sqlite.close());
  const db=d1(sqlite);
  const token='ab'.repeat(32);
  const env={CAP_DUEL_FEED_TOKEN:token};
  const day='2026-12-05';
  const taken=day+'T12:30:00.000Z';
  const clock=()=>taken;
  const listing=(id,cap)=>({id,name:id,symbol:id,image:null,market_cap:cap});
  const ranked=Array.from({length:100},(_,i)=>listing('rank-'+i,Math.floor(1e9/(i+1))));
  const solana=[listing('bonk',4000000),listing('solana',500000000)];
  const payload={taken,ranked,solana};
  const fetchImpl=()=>assert.fail('feed mode made an upstream request');
  async function request(data=payload,key=token,bindings=env) {
    return receiveMarketFeed(new Request('https://example.test/feeds/coingecko',{method:'POST',
      headers:{'x-cap-duel-feed':key},body:typeof data==='string'?data:JSON.stringify(data)}),bindings,db,clock);
  }
  assert.equal((await request(payload,'cc'.repeat(32))).status,404);
  assert.equal((await request(payload,token,{})).status,404);
  assert.equal((await request('a'.repeat(1024*1024+1))).status,413);
  assert.equal((await request('bad')).status,400);
  assert.equal((await request({...payload,taken:'2026-12-04T23:59:00.000Z'})).status,400);
  assert.equal((await request({...payload,taken:day+'T12:32:00.000Z'})).status,400);
  assert.equal((await request({...payload,ranked:ranked.slice(0,90)})).status,400);
  assert.equal((await request({...payload,ranked:[...ranked.slice(0,99),ranked[0]]})).status,400);
  assert.equal((await request({...payload,solana:[]})).status,400);
  assert.equal((await request({...payload,solana:[listing('unknown',123)]})).status,400);
  const source=marketSource(db,env,clock,fetchImpl);
  await assert.rejects(source.ensure(),err=>err.code==='market_updating');
  assert.deepEqual(await diagnostic(env,fetchImpl,db,clock),{ok:false,upstreamStatus:null});
  assert.deepEqual(await (await request()).json(),{ok:true,day,coinCount:102,inserted:true});
  const stored=await source.ensure();
  assert.equal(stored.day,snapshotKey(taken));
  assert.equal(stored.taken,taken);
  assert.equal(JSON.parse(stored.coins)[0].cap,ranked[0].market_cap);
  assert.deepEqual(await diagnostic(env,fetchImpl,db,clock),{ok:true,coinCount:102});
  const altered={...payload,solana:[listing('bonk',50000000)]};
  assert.deepEqual(await (await request(altered)).json(),{ok:true,day,coinCount:101,inserted:false});
  assert.deepEqual(await source.ensure(),stored);
});
