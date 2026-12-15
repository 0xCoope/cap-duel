// Sign-in (0.9.6 audit): a request to sign in is not stored until a wallet has signed it. These tests go through
// the worker's own fetch handler with a real Ed25519 key, the way the app and the store version (0.9.2) do:
// ask for a challenge, sign its message, send the id back unchanged.
import assert from 'node:assert/strict';
import test from 'node:test';
import { generateKeyPairSync, sign } from 'node:crypto';
import { openDB } from '../../server/database.mjs';
import { d1 } from './d1-fixture.mjs';

globalThis.__CAP_DUEL_MAINTENANCE__ = false;   // wrangler's "define" in production
const worker = (await import('../worker/index.mjs')).default;
const origin = 'https://cap-duel.example';
const ALPHA = '123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz';
const b58 = buf => { let n = BigInt('0x' + buf.toString('hex')), s = ''; while (n > 0n) { s = ALPHA[Number(n % 58n)] + s; n /= 58n; }
  for (const b of buf) { if (b === 0) s = '1' + s; else break; } return s; };

function wallet() {
  const {publicKey, privateKey} = generateKeyPairSync('ed25519');
  return {address:b58(publicKey.export({format:'der', type:'spki'}).subarray(12)), privateKey};
}

function setup(t) {
  const sqlite = openDB(':memory:');
  t.after(() => sqlite.close());
  const base = d1(sqlite);
  const writes = [];
  const db = {...base, prepare(sql, ...rest) { writes.push(sql); return base.prepare(sql, ...rest); }};
  const env = {DB:db, PUBLIC_ORIGIN:origin};
  const post = async (path, body) => {
    const response = await worker.fetch(new Request(origin + path, {method:'POST', headers:{'content-type':'application/json'},
      body:JSON.stringify(body)}), env, {waitUntil() {}});
    return {status:response.status, json:await response.json()};
  };
  // What the wallet signs: the server's message when the address was given, else the same text built from signInInput.
  const messageOf = (input, address) => [input.domain + ' wants you to sign in with your Solana account:', address, '', input.statement, '',
    'URI: ' + input.uri, 'Version: ' + input.version, 'Chain ID: ' + input.chainId, 'Nonce: ' + input.nonce,
    'Issued At: ' + input.issuedAt, 'Expiration Time: ' + input.expirationTime].join('\n');
  const proof = (w, message) => ({address:w.address, signature:sign(null, Buffer.from(message), w.privateKey).toString('base64'),
    signedMessage:Buffer.from(message).toString('base64')});
  return {sqlite, writes, post, messageOf, proof};
}

test('asking to sign in costs the database nothing, however many times it is asked', async t => {
  const s = setup(t);
  for (let i = 0; i < 50; i++) {
    const {status, json} = await s.post('/v1/auth/challenge', i % 2 ? {} : {address:wallet().address});
    assert.equal(status, 200);
    assert.match(json.challengeId, /^[0-9a-f]{32}\.\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d\.\d{3}Z$/);
    assert.equal(json.signInInput.domain, 'cap-duel.example');
    assert.equal(Date.parse(json.signInInput.expirationTime) - Date.parse(json.signInInput.issuedAt), 300000);
  }
  assert.deepEqual(s.writes, [], 'no statement reaches the database before a wallet signs');
  assert.equal(s.sqlite.prepare('SELECT count(*) n FROM challenges').get().n, 0);
});

test('a signed request signs in once: as the app sends it, and as the store version sends it', async t => {
  const s = setup(t);
  // The app (and 0.9.2): no address when asking; the wallet builds the message and returns the bytes it signed.
  const a = wallet();
  const asked = (await s.post('/v1/auth/challenge', {})).json;
  assert.equal(asked.message, undefined);
  const body = {challengeId:asked.challengeId, ...s.proof(a, s.messageOf(asked.signInInput, a.address))};
  const first = await s.post('/v1/auth/verify', body);
  assert.equal(first.status, 200);
  assert.equal(first.json.address, a.address);
  assert.match(first.json.token, /^[A-Za-z0-9_-]{43}$/);
  assert.equal(s.sqlite.prepare('SELECT count(*) n FROM sessions WHERE address=?').get(a.address).n, 1);
  assert.equal(s.sqlite.prepare('SELECT count(*) n FROM profiles WHERE address=?').get(a.address).n, 1);
  // The same signed request again, and four at once: no second session.
  assert.equal((await s.post('/v1/auth/verify', body)).json.error.code, 'invalid_challenge');
  // A client that names its wallet first gets the message to sign, and need not send it back.
  const b = wallet();
  const named = (await s.post('/v1/auth/challenge', {address:b.address})).json;
  assert.equal(named.message, s.messageOf(named.signInInput, b.address));
  const {signedMessage, ...bare} = s.proof(b, named.message);
  const racing = await Promise.all(Array.from({length:4}, () => s.post('/v1/auth/verify', {challengeId:named.challengeId, ...bare})));
  assert.deepEqual(racing.map(r => r.status).sort(), [200, 401, 401, 401]);
  assert.equal(s.sqlite.prepare('SELECT count(*) n FROM sessions WHERE address=?').get(b.address).n, 1);
  // The session works.
  const token = racing.find(r => r.status === 200).json.token;
  const visit = await worker.fetch(new Request(origin + '/v1/visit', {method:'POST', headers:{'content-type':'application/json',
    'x-cap-duel-session':'Bearer ' + token}, body:'{}'}), {DB:d1(s.sqlite), PUBLIC_ORIGIN:origin}, {waitUntil() {}});
  assert.notEqual(visit.status, 401);
});

test('what does not sign in: another wallet, another message, an old or made-up request', async t => {
  const s = setup(t);
  const a = wallet(), b = wallet();
  const asked = (await s.post('/v1/auth/challenge', {})).json;
  const message = s.messageOf(asked.signInInput, a.address);
  const refused = async (body, code) => {
    const r = await s.post('/v1/auth/verify', body);
    assert.equal(r.json.error?.code, code, JSON.stringify(body).slice(0, 120));
  };
  // Signed by A, claimed by B; a message for another site; a changed statement.
  await refused({challengeId:asked.challengeId, ...s.proof(a, message), address:b.address}, 'invalid_signature');
  await refused({challengeId:asked.challengeId, ...s.proof(a, message.replace('cap-duel.example wants', 'evil.example wants'))}, 'invalid_signature');
  await refused({challengeId:asked.challengeId, ...s.proof(a, message.replace('Sign in to play', 'Send all funds'))}, 'invalid_signature');
  // A request the client made up: issued six minutes ago, issued a minute ahead, a date that does not exist,
  // an id of the earlier kind. Each is signed correctly for its own text and still refused.
  const forged = issuedAt => {
    const input = {...asked.signInInput, issuedAt, expirationTime:new Date(Date.parse(issuedAt) + 300000).toISOString()};
    return {challengeId:asked.signInInput.nonce + '.' + issuedAt, ...s.proof(a, s.messageOf(input, a.address))};
  };
  await refused(forged(new Date(Date.now() - 360000).toISOString()), 'invalid_challenge');
  await refused(forged(new Date(Date.now() + 60000).toISOString()), 'invalid_challenge');
  await refused({challengeId:asked.signInInput.nonce + '.2026-02-31T10:00:00.000Z', ...s.proof(a, message)}, 'invalid_challenge');
  await refused({challengeId:'a'.repeat(40), ...s.proof(a, message)}, 'invalid_challenge');
  await refused({challengeId:'x'.repeat(200), ...s.proof(a, message)}, 'invalid_sign_in');
  assert.equal(s.sqlite.prepare('SELECT count(*) n FROM sessions').get().n, 0);
  assert.equal(s.sqlite.prepare('SELECT count(*) n FROM profiles').get().n, 0);
  // None of this spent the request: the right signature still signs in.
  assert.equal((await s.post('/v1/auth/verify', {challengeId:asked.challengeId, ...s.proof(a, message)})).status, 200);
  // Used requests are kept only until they would have expired.
  assert.equal(s.sqlite.prepare('SELECT count(*) n FROM challenges').get().n, 1);
  s.sqlite.prepare("UPDATE challenges SET expires='2026-01-01T00:00:00.000Z'").run();
  const c = wallet(), again = (await s.post('/v1/auth/challenge', {})).json;
  assert.equal((await s.post('/v1/auth/verify', {challengeId:again.challengeId, ...s.proof(c, s.messageOf(again.signInInput, c.address))})).status, 200);
  assert.deepEqual(s.sqlite.prepare('SELECT id FROM challenges').all().map(r => r.id), [again.challengeId]);
});
