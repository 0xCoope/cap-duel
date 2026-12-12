import { randomBytes, createHash, createPublicKey, verify } from 'node:crypto';
import { ApiError, dayOf, daysBetween, transaction } from './util.mjs';

const alphabet = '123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz';
const edPrefix = Buffer.from('302a300506032b6570032100', 'hex');
const digest = value => createHash('sha256').update(value).digest('hex');

export function publicKeyBytes(address) {
  if (typeof address !== 'string' || address.length < 32 || address.length > 44) return null;
  let n = 0n;
  for (const c of address) {
    const i = alphabet.indexOf(c);
    if (i < 0) return null;
    n = n * 58n + BigInt(i);
  }
  let hex = n.toString(16);
  if (hex.length % 2) hex = '0' + hex;
  const zeroes = address.match(/^1*/)[0].length;
  const out = Buffer.concat([Buffer.alloc(zeroes), n ? Buffer.from(hex, 'hex') : Buffer.alloc(0)]);
  return out.length === 32 ? out : null;
}

export function messageFor(input, address) {
  return [
    input.domain + ' wants you to sign in with your Solana account:',
    address, '', input.statement, '',
    'URI: ' + input.uri,
    'Version: ' + input.version,
    'Chain ID: ' + input.chainId,
    'Nonce: ' + input.nonce,
    'Issued At: ' + input.issuedAt,
    'Expiration Time: ' + input.expirationTime
  ].join('\n');
}

// Records the day of the latest visit. Since 0.9.2 the streak comes from Daily Duels played
// (profileResponse), so visits no longer move streak or best_streak; older best streaks stay.
export function visit(db, address, now) {
  const day = dayOf(now);
  const prior = db.prepare('SELECT * FROM profiles WHERE address=?').get(address);
  if (!prior) {
    db.prepare('INSERT INTO profiles(address,last_day,streak,best_streak) VALUES (?, ?, 0, 0)').run(address, day);
  } else if (prior.last_day < day) {
    db.prepare('UPDATE profiles SET last_day=? WHERE address=?').run(day, address);
  }
}

export function newChallenge(db, address, now, origin, chain) {
  if (address != null && !publicKeyBytes(address)) throw new ApiError(400, 'invalid_address', 'Invalid Solana address.');
  const url = new URL(origin);
  const id = randomBytes(20).toString('hex');
  const expires = new Date(Date.parse(now) + 5 * 60000).toISOString();
  db.prepare('DELETE FROM challenges WHERE expires<=?').run(now);
  if (db.prepare('SELECT count(*) AS n FROM challenges').get().n >= 4096) {
    throw new ApiError(429, 'try_later', 'Too many pending sign-ins. Try again shortly.');
  }
  const input = { domain: url.host, uri: url.origin, version: '1', chainId: chain,
    statement: 'Sign in to play Cap Duel on Solana.', nonce: randomBytes(16).toString('hex'),
    issuedAt: now, expirationTime: expires };
  if (address) input.address = address;
  db.prepare('INSERT INTO challenges VALUES(?,?,?,?)').run(id, address ?? null, JSON.stringify(input), expires);
  return { challengeId: id, signInInput: input, ...(address ? {message: messageFor(input, address)} : {}) };
}

function decoded(value, size) {
  if (typeof value !== 'string' || value.length > size * 2 || !/^[A-Za-z0-9+/]+={0,2}$/.test(value)) return null;
  const data = Buffer.from(value, 'base64');
  return data.length <= size && data.toString('base64').replace(/=+$/, '') === value.replace(/=+$/, '') ? data : null;
}

export function authenticate(db, body, now) {
  const { challengeId, address, signature, signedMessage } = body;
  if (typeof challengeId !== 'string' || !publicKeyBytes(address)) throw new ApiError(400, 'invalid_sign_in', 'Invalid sign-in request.');
  return transaction(db, () => {
    const stored = db.prepare('SELECT * FROM challenges WHERE id=? AND expires>?').get(challengeId, now);
    if (!stored || (stored.address && stored.address !== address)) throw new ApiError(401, 'invalid_challenge', 'Sign-in request is invalid or expired.');
    const expected = Buffer.from(messageFor(JSON.parse(stored.input), address));
    const bytes = signedMessage === undefined ? expected : decoded(signedMessage, 4096);
    const sig = decoded(signature, 64);
    const key = createPublicKey({key: Buffer.concat([edPrefix, publicKeyBytes(address)]), format:'der', type:'spki'});
    if (!bytes?.equals(expected) || sig?.length !== 64 || !verify(null, expected, key, sig)) {
      throw new ApiError(401, 'invalid_signature', 'Wallet signature could not be verified.');
    }
    db.prepare('DELETE FROM challenges WHERE id=?').run(challengeId);
    visit(db, address, now);
    const token = randomBytes(32).toString('base64url');
    const expiresAt = new Date(Date.parse(now) + 30 * 86400000).toISOString();
    db.prepare('DELETE FROM sessions WHERE expires<=?').run(now);
    db.prepare('INSERT INTO sessions VALUES(?,?,?)').run(digest(token),address,expiresAt);
    return {token, address, expiresAt};
  });
}

export function session(db, authorization, now) {
  const token = /^Bearer ([A-Za-z0-9_-]{43})$/.exec(authorization || '')?.[1];
  const entry = token && db.prepare('SELECT * FROM sessions WHERE digest=? AND expires>?').get(digest(token), now);
  if (!entry) throw new ApiError(401, 'unauthorized', 'Sign in with your Solana wallet.');
  return entry;
}
