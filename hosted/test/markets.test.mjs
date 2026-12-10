import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { openDB } from '../../server/database.mjs';
import { snapshotKey } from '../../server/markets.mjs';
import { diagnostic, marketSource } from '../worker/markets.mjs';
import { d1 } from './d1-fixture.mjs';

test('Worker market source: Pro key header, one daily refresh under a lease, upstream errors reported', async t => {
  const sqlite = openDB(':memory:');
  t.after(() => sqlite.close());
  sqlite.exec(readFileSync(new URL('../drizzle/0001_market_refresh.sql', import.meta.url), 'utf8'));
  const db = d1(sqlite);
  const taken = '2026-12-05T12:30:00.000Z', clock = () => taken;
  const listing = (id, cap) => ({id, name:id, symbol:id, image:null, market_cap:cap});
  let calls = 0, status = 429;
  const fetchImpl = async (url, {headers}) => {
    calls++;
    assert.equal(url.origin, 'https://pro-api.coingecko.com');
    assert.equal(headers['x-cg-pro-api-key'], 'test-key');
    if (status !== 200) return new Response('{}', {status});
    if (url.searchParams.get('category')) return Response.json([]);
    return Response.json(Array.from({length:40}, (_, i) => listing('coin-' + i, Math.floor(1e10 / 1.06 ** i))));
  };
  const env = {COINGECKO_PRO_API_KEY:'test-key'};
  assert.deepEqual(await diagnostic(env, fetchImpl, db, clock), {ok:false, upstreamStatus:429});
  const source = marketSource(db, env, clock, fetchImpl);
  await assert.rejects(source.ensure(), e => e.code === 'market_updating');
  status = 200;
  // The failed attempt holds the lease for 30 s, so an immediate retry does not hammer CoinGecko.
  const before = calls;
  await assert.rejects(source.ensure(), e => e.code === 'market_updating');
  assert.equal(calls, before);
  sqlite.prepare('UPDATE market_refresh SET retry_after=0').run();
  const stored = await source.ensure();
  assert.equal(stored.day, snapshotKey(taken));
  assert.equal(JSON.parse(stored.coins).length, 40);
  const afterRefresh = calls;
  assert.deepEqual(await source.ensure(), stored);
  assert.equal(calls, afterRefresh);
});
