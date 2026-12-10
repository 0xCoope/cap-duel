import test from 'node:test';
import assert from 'node:assert/strict';
import { openDB } from '../../server/database.mjs';
import { visit } from '../../server/auth.mjs';
import { refreshGenesis } from '../worker/identity.mjs';
import { profile, leaderboard } from '../worker/game.mjs';
import { d1 } from './d1-fixture.mjs';

test('Seeker Genesis badge: checked at most daily, retried sooner after an RPC failure, shown on profile and boards', async t => {
  const sqlite = openDB(':memory:');
  t.after(() => sqlite.close());
  const db = d1(sqlite);
  const now = '2026-12-05T12:00:00.000Z', ms = Date.parse(now);
  visit(sqlite, 'seeker-owner', now);
  let calls = 0, owns = true, broken = false;
  const check = async () => { calls++; if (broken) throw new Error('rpc down'); return owns; };
  assert.equal(await refreshGenesis(db, 'seeker-owner', ms, null, check), true);
  assert.equal(await refreshGenesis(db, 'seeker-owner', ms + 3600000, null, check), null);
  assert.equal(calls, 1);
  assert.equal((await profile(db, 'seeker-owner', now)).genesis, true);
  sqlite.prepare("INSERT INTO snapshots VALUES('d',?,'[]')").run(now);
  sqlite.prepare("INSERT INTO games(id,address,day,started,finished,position,phase,pairs,answers,score,points) VALUES('g','seeker-owner','d',?,?,5,'result','[]','[]',3,330)").run(now, now);
  assert.equal((await leaderboard(db, 'seeker-owner', 'week', now, {offset:0, limit:10})).rows[0].genesis, 1);
  broken = true;
  assert.equal(await refreshGenesis(db, 'seeker-owner', ms + 86400001, null, check), null);
  assert.equal((await profile(db, 'seeker-owner', now)).genesis, true);
  broken = false; owns = false;
  assert.equal(await refreshGenesis(db, 'seeker-owner', ms + 86400001 + 4 * 3600000 + 1, null, check), false);
  assert.equal((await profile(db, 'seeker-owner', now)).genesis, false);
});

test('Seeker Genesis check moves to the next mainnet RPC when one refuses', async t => {
  const sqlite = openDB(':memory:');
  t.after(() => sqlite.close());
  const db = d1(sqlite);
  const now = '2026-12-10T12:00:00.000Z';
  visit(sqlite, 'seeker-owner', now);
  let calls = 0;
  const check = async () => { if (++calls === 1) throw new Error('HTTP error (403): Forbidden'); return true; };
  assert.equal(await refreshGenesis(db, 'seeker-owner', Date.parse(now), null, check), true);
  assert.equal(calls, 2);
  assert.equal((await profile(db, 'seeker-owner', now)).genesis, true);
});
