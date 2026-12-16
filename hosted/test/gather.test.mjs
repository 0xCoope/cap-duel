import test from 'node:test';
import assert from 'node:assert/strict';
import { normalizeSkrName } from '@solana-mobile/skr-domain';
import { openDB } from '../../server/database.mjs';
import { visit } from '../../server/auth.mjs';
import { snapshotKey } from '../../server/markets.mjs';
import { gathered } from '../worker/gather.mjs';
import { home } from '../worker/game.mjs';
import { skrLabel } from '../worker/identity.mjs';
import { d1 } from './d1-fixture.mjs';

/** The fixture with a count of the requests D1 would get. */
function counted(sqlite) {
  const db = d1(sqlite), seen = {requests:0, batches:[]};
  const wrap = s => ({...s, bind:(...v) => wrap(s.bind(...v)), invoke:s.invoke,
    first() { seen.requests++; return s.first(); }, all() { seen.requests++; return s.all(); }, run() { seen.requests++; return s.run(); }});
  return {seen, db:{prepare:q => wrap(db.prepare(q)), batch(list) { seen.requests++; seen.batches.push(list.length); return db.batch(list); }}};
}

test('reads asked for side by side go as one batch and answer as they would alone', async t => {
  const sqlite = openDB(':memory:');
  t.after(() => sqlite.close());
  const {db, seen} = counted(sqlite);
  const g = gathered(db);
  const [one, none, many] = await Promise.all([
    g.prepare('SELECT ? AS n').bind(7).first(),
    g.prepare('SELECT 1 WHERE 0').first(),
    g.prepare('SELECT 1 AS n UNION SELECT 2').all(),
  ]);
  assert.equal(one.n, 7);
  assert.equal(none, null);
  assert.deepEqual(many.results.map(r => r.n), [1, 2]);
  assert.deepEqual(seen, {requests:1, batches:[3]});
  assert.equal((await g.prepare('SELECT 5 AS n').first()).n, 5);
  assert.deepEqual(seen, {requests:2, batches:[3]}, 'one alone is asked as before');
});

test('a read that fails fails its batch, a write goes by itself, and the next reads work', async t => {
  const sqlite = openDB(':memory:');
  t.after(() => sqlite.close());
  const broken = {prepare:() => ({bind() { return this; }, all:async () => ({results:[{n:1}]}), run:async () => ({meta:{changes:1}})}),
    batch:async () => { throw new Error('D1_ERROR'); }};
  const g = gathered(broken);
  const asked = await Promise.allSettled([g.prepare('a').first(), g.prepare('b').all()]);
  assert.deepEqual(asked.map(a => a.reason?.message), ['D1_ERROR','D1_ERROR']);
  assert.equal((await g.prepare('c').bind(1).run()).meta.changes, 1);
  assert.equal((await g.prepare('d').first()).n, 1);
});

test('the home screen is the same gathered or not, and takes a handful of requests', async t => {
  const sqlite = openDB(':memory:');
  t.after(() => sqlite.close());
  const now = '2026-12-16T12:00:00.000Z', day = snapshotKey(now), before = snapshotKey('2026-12-15T12:00:00.000Z');
  for (const who of ['ann','bob']) visit(sqlite, who, now);
  sqlite.prepare('INSERT INTO player_names(address,label) VALUES(?,?)').run('bob','Bob');
  for (const key of [day, before]) sqlite.prepare("INSERT INTO snapshots(day,taken,coins) VALUES(?,?,'[]')").run(key, now);
  const game = (id, who, mode, key, points) => sqlite.prepare(`INSERT INTO games(id,address,day,mode,started,finished,position,phase,pairs,answers,score,points)
    VALUES(?,?,?,?,?,?,5,'result','[]','[]',3,?)`).run(id, who, key, mode, now, now, points);
  game('1','ann','daily',day,300); game('2','bob','daily',day,400); game('3','ann','daily',before,200); game('4','bob','free',day,100);
  for (const who of ['ann','bob']) {
    await home(d1(sqlite), who, now); // the first reading saves the badges
    const alone = counted(sqlite), together = counted(sqlite);
    const expected = await home(alone.db, who, now);
    assert.deepEqual(await home(gathered(together.db), who, now), expected);
    assert.ok(alone.seen.requests >= 14, 'asked one by one: ' + alone.seen.requests);
    assert.ok(together.seen.requests <= 5, 'asked together: ' + together.seen.requests);
  }
});

test('a .skr name is read by the same rule as the library reads it', () => {
  const ours = name => { try { return skrLabel(name); } catch (e) { assert.equal(e.status, 400); return null; } };
  const theirs = name => { try { return normalizeSkrName(name) + '.skr'; } catch { return null; } };
  for (const name of ['alice','Alice.skr',' alice ','ALICE.SKR','alice.skr.skr','a.b','a.b.skr','','.skr','  ','alice.sol','al-ice_1.skr','алиса.skr','İ.skr','alice .skr','.skr.skr','skr']) {
    assert.equal(ours(name), theirs(name), JSON.stringify(name));
  }
});
