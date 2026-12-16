import test from 'node:test';
import assert from 'node:assert/strict';
import { openDB } from '../../server/database.mjs';
import { visit } from '../../server/auth.mjs';
import { refreshGenesis } from '../worker/identity.mjs';
import { profile, leaderboard } from '../worker/game.mjs';
import { d1 } from './d1-fixture.mjs';

const hour = 3600000, dayMs = 86400000;
const open = t => { const sqlite = openDB(':memory:'); t.after(() => sqlite.close()); return {sqlite, db:d1(sqlite)}; };
const iso = ms => new Date(ms).toISOString();

test('Seeker Genesis badge: a holder is checked weekly, retried sooner after an RPC failure, shown on profile and boards', async t => {
  const {sqlite, db} = open(t);
  const now = '2026-12-05T12:00:00.000Z', ms = Date.parse(now);
  let calls = 0, owns = true, broken = false;
  const short = async () => { calls++; if (broken) throw new Error('rpc down'); return owns; };
  // The player opens the app, then the cron runs.
  const run = at => { visit(sqlite, 'seeker-owner', iso(at)); return refreshGenesis(db, at, null, {short, check:async () => owns}); };
  assert.equal(await run(ms), true);
  assert.equal(await run(ms + hour), null);
  assert.equal(calls, 1);
  assert.equal((await profile(db, 'seeker-owner', now)).genesis, true);
  sqlite.prepare("INSERT INTO snapshots VALUES('d',?,'[]')").run(now);
  sqlite.prepare("INSERT INTO games(id,address,day,started,finished,position,phase,pairs,answers,score,points) VALUES('g','seeker-owner','d',?,?,5,'result','[]','[]',3,330)").run(now, now);
  assert.equal((await leaderboard(db, 'seeker-owner', 'week', now, {offset:0, limit:10})).rows[0].genesis, 1);
  assert.equal(await run(ms + dayMs + 1), null);
  assert.equal(calls, 1, 'a known holder is not looked up again the next day');
  broken = true;
  const week = ms + 7*dayMs + 1;
  assert.equal(await run(week), null);
  assert.equal(calls, 2);
  assert.equal((await profile(db, 'seeker-owner', now)).genesis, true, 'a failure takes nothing away');
  broken = false; owns = false;
  assert.equal(await run(week + hour/2), null);
  assert.equal(calls, 2, 'not before the hour is up');
  assert.equal(await run(week + hour + 1), false);
  assert.equal((await profile(db, 'seeker-owner', now)).genesis, false);
  // A wallet without the token is asked about again the next day: it may have got one.
  owns = true;
  const none = week + hour + 1;
  assert.equal(await run(none + hour), null);
  assert.equal(await run(none + dayMs + 1), true);
});

test('a badge is refused or taken away only on the full check', async t => {
  const {sqlite, db} = open(t);
  const ms = Date.parse('2026-12-10T12:00:00.000Z');
  visit(sqlite, 'holder', iso(ms));
  const asked = [];
  assert.equal(await refreshGenesis(db, ms, null, {short:async a => { asked.push('short ' + a); return false; }, check:async a => { asked.push('full ' + a); return true; }}), true);
  assert.deepEqual(asked, ['short holder','full holder']);
  assert.equal((await profile(db, 'holder', iso(ms))).genesis, true);
});

test('one wallet a run, never asked first, then the longest ago, and only players of today and yesterday', async t => {
  const {sqlite, db} = open(t);
  const ms = Date.parse('2026-12-16T12:00:00.000Z');
  const player = (address, lastSeen, checked) => { visit(sqlite, address, iso(lastSeen)); sqlite.prepare('UPDATE profiles SET genesis_checked=? WHERE address=?').run(checked, address); };
  player('today-new', ms, null);
  player('today-old', ms, ms - 3*dayMs);
  player('today-fresh', ms, ms - hour);
  player('today-holder', ms, ms + 5*dayMs);
  player('yesterday', ms - dayMs, ms - 2*dayMs);
  player('gone', ms - 5*dayMs, null);
  const order = [], short = async a => { order.push(a); return true; };
  for (let i = 0; i < 6; i++) await refreshGenesis(db, ms + i*300000, null, {short});
  assert.deepEqual(order, ['today-new','today-old','yesterday']);
  const plan = sqlite.prepare("EXPLAIN QUERY PLAN SELECT address,genesis_checked AS at FROM profiles WHERE last_day=? ORDER BY genesis_checked LIMIT 1").all('2026-12-16');
  assert.match(plan.map(p => p.detail).join(), /genesis_queue \(last_day=\?\)/);
  assert.doesNotMatch(plan.map(p => p.detail).join(), /TEMP B-TREE|SCAN/);
});
