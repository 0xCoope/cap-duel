import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { getAddressDecoder, getAddressEncoder } from '@solana/kit';
import { decodeNameRecordHeader, getSkrNameAddress, SKR_PARENT } from '@solana-mobile/skr-domain';
import { isSeekerGenesisTokenMint, SGT_GROUP_ADDRESS, TOKEN_2022_PROGRAM_ADDRESS } from '@solana-mobile/skr-genesis-token';
import { genesisQueueSql } from '../../server/database.mjs';
import { fromBase58, holdsGenesis, isGenesisMint, nameAccounts, readName, skrOwners, toBase58 } from '../worker/mainnet.mjs';

const ANS = 'ALTNSZ46uaAUU7XUV6awvdorLGqAsPwa9shm7h4uP2FK';
const base64 = bytes => [Buffer.from(bytes).toString('base64'), 'base64'];
const wallet = n => toBase58(new Uint8Array(32).map((_, i) => (n * 37 + i * 11 + 5) % 256));

/** Stands in for mainnet: answer(host, method, params) gives the value, or throws {code, message}. */
function mainnet(t, answer) {
  const asked = [], real = globalThis.fetch;
  t.after(() => { globalThis.fetch = real; });
  globalThis.fetch = async (url, init) => {
    const {method, params} = JSON.parse(init.body), host = new URL(url).host;
    asked.push({host, method, params});
    try { return Response.json({jsonrpc:'2.0', id:1, result:{context:{slot:1}, value:answer(host, method, params)}}); }
    catch (error) { return Response.json({jsonrpc:'2.0', id:1, error:{code:error.code, message:error.message}}, {status:error.code === -32010 ? 200 : 403}); }
  };
  return asked;
}

function nameAccount(owner, {parent = SKR_PARENT, expires = 0n, program = ANS} = {}) {
  const data = new Uint8Array(200), view = new DataView(data.buffer);
  data.set(fromBase58(parent), 8);
  data.set(fromBase58(owner), 40);
  view.setBigUint64(104, expires, true);
  return {owner:program, data:base64(data)};
}

function mintBytes(extensions, type = 1) {
  const data = new Uint8Array(166 + extensions.reduce((n, [, body]) => n + 4 + body.length, 0)), view = new DataView(data.buffer);
  data[165] = type;
  let at = 166;
  for (const [kind, body] of extensions) {
    view.setUint16(at, kind, true); view.setUint16(at + 2, body.length, true); data.set(body, at + 4);
    at += 4 + body.length;
  }
  return data;
}
const pointer = to => [18, new Uint8Array([...new Uint8Array(32), ...fromBase58(to)])];
const member = group => [23, new Uint8Array([...fromBase58(wallet(9)), ...fromBase58(group), 7,0,0,0,0,0,0,0])];
const genesisMint = () => mintBytes([[3, new Uint8Array(32)], pointer(SGT_GROUP_ADDRESS), member(SGT_GROUP_ADDRESS)]);

test('addresses are written and read as the library does it', () => {
  const samples = [new Uint8Array(32), new Uint8Array(32).fill(255), new Uint8Array(32).fill(1, 31), new Uint8Array(32).fill(1, 3)];
  for (let i = 0; i < 300; i++) samples.push(crypto.getRandomValues(new Uint8Array(32)));
  for (const bytes of samples) {
    const text = getAddressDecoder().decode(bytes);
    assert.equal(toBase58(bytes), text);
    assert.deepEqual(fromBase58(text), new Uint8Array(getAddressEncoder().encode(text)));
  }
});

test('a name is kept at one of the addresses asked about, nearly always', async () => {
  let missed = 0;
  for (let i = 0; i < 300; i++) if (!(await nameAccounts('Player-' + i + '.skr')).includes(await getSkrNameAddress('player-' + i))) missed++;
  assert.ok(missed <= 8, missed + ' of 300 missed; one or two are expected');
});

test("a name's account is read as the library reads it", () => {
  for (const [owner, expires] of [[wallet(1), 0n], [wallet(2), 1893456000n]]) {
    const account = nameAccount(owner, {expires}), header = decodeNameRecordHeader(new Uint8Array(Buffer.from(account.data[0], 'base64')));
    assert.deepEqual(readName(account), {owner:header.owner, expiresAt:header.expiresAt || null});
  }
  assert.equal(readName(null), null);
  assert.equal(readName(nameAccount(wallet(1), {parent:wallet(3)})), null, 'a name under another parent');
  assert.equal(readName(nameAccount(wallet(1), {program:wallet(4)})), null, 'an account of another program');
  assert.equal(readName({owner:ANS, data:base64(new Uint8Array(120))}), null, 'cut short');
});

test('the owners of several names come from one request; the second endpoint gets ten accounts at most', async t => {
  const names = ['one.skr','two.skr','three.skr','nobody.skr'], at = new Map();
  for (const [i, name] of names.slice(0, 3).entries()) at.set(await getSkrNameAddress(name), nameAccount(wallet(i)));
  let pocket = true;
  const asked = mainnet(t, (host, method, [list]) => {
    if (host.includes('pocket') && !pocket) throw {code:429, message:'Too many requests'};
    if (host.includes('publicnode') && list.length > 10) throw {code:-32602, message:'A maximum of 10 accounts is allowed.'};
    return list.map(a => at.get(a) ?? null);
  });
  const expected = [0,1,2].map(i => ({owner:wallet(i), expiresAt:null})).concat(null);
  assert.deepEqual(await skrOwners(names, null), expected);
  assert.equal(asked.length, 1);
  pocket = false;
  assert.deepEqual(await skrOwners(names, null), expected);
  assert.equal(asked.length, 1 + 1 + names.length);
});

test('a Genesis token is told from other mints as the library tells it', () => {
  const good = genesisMint(), other = wallet(8);
  const cases = [good, mintBytes([pointer(SGT_GROUP_ADDRESS)]), mintBytes([member(SGT_GROUP_ADDRESS)]),
    mintBytes([pointer(other), member(SGT_GROUP_ADDRESS)]), mintBytes([pointer(SGT_GROUP_ADDRESS), member(other)]),
    mintBytes([pointer(SGT_GROUP_ADDRESS), member(SGT_GROUP_ADDRESS)], 2), mintBytes([[0, new Uint8Array(0)], pointer(SGT_GROUP_ADDRESS), member(SGT_GROUP_ADDRESS)]),
    new Uint8Array(82), new Uint8Array(0), mintBytes([])];
  for (let cut = 160; cut < good.length; cut++) cases.push(good.slice(0, cut));
  for (let at = 165; at < good.length; at++) { const bent = good.slice(); bent[at] ^= 1; cases.push(bent); }
  assert.equal(isGenesisMint(good), true);
  for (const data of cases) assert.equal(isGenesisMint(data), isSeekerGenesisTokenMint(data));
});

test('a wallet holds a Genesis token when one of its accounts that are not empty does', async t => {
  const sgt = wallet(20), usd = wallet(21), old = wallet(22);
  const account = (mint, amount) => { const d = new Uint8Array(72); d.set(fromBase58(mint)); d[64] = amount; return {pubkey:wallet(30), account:{data:base64(d)}}; };
  let held = [account(usd, 5), account(sgt, 1)], refusals = 2;
  const asked = mainnet(t, (host, method, params) => {
    if (method === 'getTokenAccountsByOwner') {
      if (refusals-- > 0) throw {code:-32010, message:TOKEN_2022_PROGRAM_ADDRESS + ' excluded from account secondary indexes'};
      assert.equal(params[1].programId, TOKEN_2022_PROGRAM_ADDRESS);
      return held;
    }
    return params[0].map(m => ({owner:TOKEN_2022_PROGRAM_ADDRESS, data:base64(m === usd ? mintBytes([]) : genesisMint())}));
  });
  assert.equal(await holdsGenesis(wallet(1), null), true);
  assert.equal(asked.length, 4, 'two nodes without the index, then the accounts and their mints');
  held = [account(usd, 5), account(old, 0)];
  assert.equal(await holdsGenesis(wallet(1), null), false, 'an emptied account is no token');
  held = [];
  assert.equal(await holdsGenesis(wallet(1), null), false);
  refusals = Infinity;
  await assert.rejects(holdsGenesis(wallet(1), null), 'no answer is not a "no"');
});

test('the migration that goes to D1 is the one these tests run', () => {
  const sql = text => text.split('\n').filter(line => !line.startsWith('--')).join('\n').trim();
  assert.equal(sql(readFileSync(new URL('../drizzle/0017_genesis_queue.sql', import.meta.url), 'utf8')), sql(genesisQueueSql));
});
