import test from 'node:test';
import assert from 'node:assert/strict';
import { openDB } from '../../server/database.mjs';
import { visit } from '../../server/auth.mjs';
import worker from '../worker/index.mjs';
import { refreshNames } from '../worker/identity.mjs';
import { d1 } from './d1-fixture.mjs';

const now = '2026-12-16T12:00:00.000Z', time = Date.parse(now), hour = 3600000;

function setup(t, names) {
  const sqlite = openDB(':memory:');
  t.after(() => sqlite.close());
  for (const [address, label, due = time - 1] of names) {
    visit(sqlite, address, now);
    sqlite.prepare('UPDATE profiles SET seeker_id=? WHERE address=?').run(label, address);
    sqlite.prepare('INSERT INTO player_names(address,label,valid_until,next_check) VALUES(?,?,?,?)').run(address, label, time + 18*hour, due);
  }
  const row = address => {
    const r = sqlite.prepare('SELECT label,valid_until,next_check FROM player_names WHERE address=?').get(address);
    return r && {...r};
  };
  const seekerId = address => sqlite.prepare('SELECT seeker_id FROM profiles WHERE address=?').get(address).seeker_id;
  return {db:d1(sqlite), sqlite, row, seekerId};
}

test('names that are due are confirmed with one question for all of them, four a run, the longest due first', async t => {
  const names = ['a','b','c','d','e','f'].map((n, i) => ['wallet-' + n, n + n + '.skr', time - 1000*(i + 1)]);
  const s = setup(t, [...names, ['wallet-z','zz.skr', time + hour]]);
  const asked = [];
  const owners = async labels => { asked.push([...labels].sort()); return labels.map(l => ({owner:names.find(n => n[1] === l)[0], expiresAt:null})); };
  const resolve = async () => assert.fail('a name still held needs no second look');
  await refreshNames(s.db, now, null, {owners, resolve});
  assert.deepEqual(asked, [['cc.skr','dd.skr','ee.skr','ff.skr']]);
  assert.deepEqual(s.row('wallet-f'), {label:'ff.skr', valid_until:time + 24*hour, next_check:time + 6*hour});
  assert.deepEqual(s.row('wallet-a'), {label:'aa.skr', valid_until:time + 18*hour, next_check:time - 1000});
  await refreshNames(s.db, now, null, {owners, resolve});
  assert.deepEqual(asked[1], ['aa.skr','bb.skr']);
  await refreshNames(s.db, now, null, {owners, resolve});
  assert.equal(asked.length, 2, 'nothing due, nothing asked');
});

test('a name is taken away only on the full check', async t => {
  const s = setup(t, [['sold','sold.skr'], ['wrapped','wrapped.skr'], ['late','late.skr'], ['gone','gone.skr']]);
  // The short answer says none is theirs; the full check tells the four cases apart.
  const owners = async labels => labels.map(l => l === 'gone.skr' ? null : {owner:'someone-else', expiresAt:null});
  const resolve = async label => {
    if (label === 'wrapped.skr') throw new Error('NFT-wrapped .skr names are not supported');
    if (label === 'gone.skr') return null;
    return {owner:label === 'late.skr' ? 'late' : 'someone-else', expiresAt:null};
  };
  await refreshNames(s.db, now, null, {owners, resolve});
  assert.equal(s.row('sold'), undefined);
  assert.equal(s.seekerId('sold'), null);
  assert.equal(s.row('gone'), undefined);
  assert.equal(s.row('late').valid_until, time + 24*hour);
  assert.deepEqual(s.row('wrapped'), {label:'wrapped.skr', valid_until:time + 18*hour, next_check:time + hour/12});
  assert.equal(s.seekerId('wrapped'), 'wrapped.skr');
});

test('when mainnet does not answer, every name stays as it was and is tried again in five minutes', async t => {
  const s = setup(t, [['one','one.skr'], ['two','two.skr']]);
  await refreshNames(s.db, now, null, {owners:async () => { throw new Error('rpc down'); }, resolve:async () => assert.fail('not asked one by one')});
  for (const who of ['one','two']) {
    assert.deepEqual(s.row(who), {label:who + '.skr', valid_until:time + 18*hour, next_check:time + hour/12});
    assert.equal(s.seekerId(who), who + '.skr');
  }
});

test('the names cron asks mainnet about names and Genesis tokens and leaves the market alone', async t => {
  const s = setup(t, [['one','one.skr', 1]]);
  s.sqlite.prepare('UPDATE profiles SET last_day=?').run(new Date().toISOString().slice(0,10));
  const asked = [], real = globalThis.fetch;
  t.after(() => { globalThis.fetch = real; });
  globalThis.fetch = async (url, init) => { asked.push(JSON.parse(init.body).method); throw new Error('offline'); };
  const work = [];
  await worker.scheduled({cron:'2-59/5 * * * *'}, {DB:s.db}, {waitUntil:p => work.push(p)});
  await Promise.all(work);
  assert.deepEqual([...new Set(asked)].sort(), ['getMultipleAccounts','getTokenAccountsByOwner']);
  assert.equal(s.row('one').label, 'one.skr');
});

test('the crons in wrangler.jsonc are the ones the worker knows', async () => {
  const {readFile} = await import('node:fs/promises');
  const config = await readFile(new URL('../wrangler.jsonc', import.meta.url), 'utf8');
  const code = await readFile(new URL('../worker/index.mjs', import.meta.url), 'utf8');
  const crons = JSON.parse(/"crons": (\[[^\]]*\])/.exec(config)[1]);
  const known = [...code.matchAll(/_CRON = '([^']+)'/g)].map(m => m[1]);
  assert.deepEqual(crons.filter(c => c !== '5 0 * * *').sort(), known.sort());
});
