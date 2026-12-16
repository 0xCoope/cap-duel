import test from 'node:test';
import assert from 'node:assert/strict';
import { openDB } from '../../server/database.mjs';
import { visit } from '../../server/auth.mjs';
import { refreshGenesis } from '../worker/identity.mjs';
import { profile, leaderboard } from '../worker/game.mjs';
import { d1 } from './d1-fixture.mjs';

test('Seeker Genesis badge: a holder is checked weekly, retried sooner after an RPC failure, shown on profile and boards', async t => {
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
  assert.equal(await refreshGenesis(db, 'seeker-owner', ms + 86400001, null, check), null);
  assert.equal(calls, 1, 'a known holder is not looked up again the next day');
  broken = true;
  const week = 7 * 86400000;
  assert.equal(await refreshGenesis(db, 'seeker-owner', ms + week + 1, null, check), null);
  assert.equal((await profile(db, 'seeker-owner', now)).genesis, true);
  broken = false; owns = false;
  const asked = calls;
  assert.equal(await refreshGenesis(db, 'seeker-owner', ms + week + 1800000, null, check), null);
  assert.equal(calls, asked, 'not before the hour is up');
  assert.equal(await refreshGenesis(db, 'seeker-owner', ms + week + 1 + 3600000 + 1, null, check), false);
  assert.equal((await profile(db, 'seeker-owner', now)).genesis, false);
  // A wallet without the token is asked about again the next day: it may have got one.
  owns = true;
  const none = ms + week + 1 + 3600000 + 1;
  assert.equal(await refreshGenesis(db, 'seeker-owner', none + 3600000, null, check), null);
  assert.equal(await refreshGenesis(db, 'seeker-owner', none + 86400001, null, check), true);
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

test('Seeker Genesis check asks again when a node has no Token-2022 index', async t => {
  const sqlite = openDB(':memory:');
  t.after(() => sqlite.close());
  const db = d1(sqlite);
  const now = '2026-12-11T19:00:00.000Z';
  visit(sqlite, 'seeker-owner', now);
  let calls = 0;
  const unindexed = () => Object.assign(new Error('TokenzQdBNbLqP5VEhdkAS6EPFLC1PHnBqCXEpPxuEb excluded from account secondary indexes'), {context:{__code:-32010}});
  const check = async () => { if (++calls <= 3) throw unindexed(); return true; };
  assert.equal(await refreshGenesis(db, 'seeker-owner', Date.parse(now), null, check), true);
  assert.equal(calls, 4);
  assert.equal((await profile(db, 'seeker-owner', now)).genesis, true);
});
