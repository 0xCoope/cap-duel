import { nicknameAllowed, NAME_NOT_ALLOWED } from '../../server/util.mjs';

// Not imported at the top on purpose: see chain.mjs.
const solana = () => import('./chain.mjs');
const dayMs = 86400000;
const utf8 = new TextEncoder();
// Keyless mainnet RPCs, tried in order after SOLANA_RPC_URL. Checked from Workers on
// 2026-12-10: api.mainnet-beta.solana.com answers 403 to Cloudflare, and PublicNode
// refuses token-account queries (the Genesis check) without a personal token.
const publicRpcs = ['https://solana.api.pocket.network', 'https://solana-rpc.publicnode.com'];
const fail = (status, code, message) => Object.assign(new Error(message), {status, code});
const sql = (db, query, ...values) => db.prepare(query).bind(...values);
const hex = bytes => Array.from(bytes, n => n.toString(16).padStart(2, '0')).join('');
const random = length => crypto.getRandomValues(new Uint8Array(length));
const b64 = bytes => btoa(String.fromCharCode(...bytes));
const validAddress = async address => typeof address === 'string' && address.length <= 44 && (await solana()).isAddress(address);
const tokenHash = async token => hex(new Uint8Array(await crypto.subtle.digest('SHA-256', utf8.encode(token))));

function messageFor(input, address) {
  return [
    input.domain + ' wants you to sign in with your Solana account:',
    address, '', input.statement, '',
    'URI: ' + input.uri, 'Version: ' + input.version, 'Chain ID: ' + input.chainId,
    'Nonce: ' + input.nonce, 'Issued At: ' + input.issuedAt, 'Expiration Time: ' + input.expirationTime,
  ].join('\n');
}

function decode(text, limit) {
  if (typeof text !== 'string' || text.length > 4 * Math.ceil(limit / 3) ||
      !/^[A-Za-z0-9+/]+={0,2}$/.test(text)) return null;
  try {
    const bytes = Uint8Array.from(atob(text), ch => ch.charCodeAt(0));
    return bytes.length <= limit && b64(bytes).replace(/=+$/, '') === text.replace(/=+$/, '') ? bytes : null;
  } catch {
    return null;
  }
}

// A sign-in request costs the database nothing until a wallet has signed it (0.9.6). It used to be stored
// when it was issued, and issuing needs no wallet: every request counted all the pending ones, so about
// three thousand of them read the day's five million rows, and four thousand blocked sign-in for everyone
// (audit, 15 Dec). Now the id carries the two things the server cannot rebuild, the nonce and the time of
// issue; the rest of the message comes from the server's own settings. A message is good for five minutes
// from that time and for one sign-in: its id is written down when it is used.
const SIGN_IN_MS = 300000;
const challengeIdFormat = /^([0-9a-f]{32})\.(\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d\.\d{3}Z)$/;

function signInInput(origin, chain, nonce, issuedAt) {
  const url = new URL(origin);
  return {domain:url.host, uri:url.origin, version:'1', chainId:chain,
    statement:'Sign in to play Cap Duel on Solana.', nonce, issuedAt,
    expirationTime:new Date(Date.parse(issuedAt) + SIGN_IN_MS).toISOString()};
}

export async function newChallenge(db, address, now, origin, chain = 'devnet') {
  if (address != null && !await validAddress(address)) throw fail(400, 'invalid_address', 'Invalid Solana address.');
  const issuedAt = new Date(Date.parse(now)).toISOString();
  const input = signInInput(origin, chain, hex(random(16)), issuedAt);
  if (address) input.address = address;
  return {challengeId:input.nonce + '.' + issuedAt, signInInput:input, ...(address ? {message:messageFor(input,address)} : {})};
}

// When accepting a sign-in, checking inside every write that its request has not been used makes
// two concurrent, correctly signed submissions produce exactly one session.
// Since 0.9.2 the streak comes from Daily Duels played, so a visit only records its day.
function recordVisit(db, address, now, challengeId) {
  const condition = challengeId ? 'NOT EXISTS (SELECT 1 FROM challenges WHERE id=?)' : '1';
  return sql(db, `INSERT INTO profiles(address,last_day,streak,best_streak)
    SELECT ?,?,0,0 WHERE ${condition}
    ON CONFLICT(address) DO UPDATE SET last_day=excluded.last_day
    WHERE profiles.last_day<excluded.last_day`,
    address, now.slice(0,10), ...(challengeId ? [challengeId] : []));
}

export async function visit(db, address, now) {
  await recordVisit(db,address,now).run();
}

export async function authenticate(db, body, now, origin, chain = 'devnet') {
  const {challengeId,address,signature,signedMessage} = body ?? {};
  if (typeof challengeId !== 'string' || challengeId.length > 64 || !await validAddress(address)) {
    throw fail(400, 'invalid_sign_in', 'Invalid sign-in request.');
  }
  const invalidChallenge = () => fail(401,'invalid_challenge','Sign-in request is invalid or expired.');
  // An id of the earlier kind (issued just before this version went live) reads as expired: signing in again works.
  const [, nonce, issuedAt] = challengeIdFormat.exec(challengeId) ?? [];
  const issued = Date.parse(issuedAt), current = Date.parse(now);
  // The time is this server's own: not ahead of its clock (a few seconds are allowed between machines) and
  // not older than five minutes. Without the first check a signed message could be put by for later.
  if (!nonce || !(issued <= current + 5000) || current >= issued + SIGN_IN_MS ||
      new Date(issued).toISOString() !== issuedAt) throw invalidChallenge();
  const input = signInInput(origin, chain, nonce, issuedAt);
  const expected = utf8.encode(messageFor(input,address));
  const bytes = signedMessage === undefined ? expected : decode(signedMessage,4096);
  const sig = decode(signature,64);
  let good = false;
  if (sig?.length === 64 && bytes?.length === expected.length && expected.every((v,i) => v === bytes[i])) {
    const {getAddressEncoder} = await solana();
    const key = await crypto.subtle.importKey('raw',getAddressEncoder().encode(address),'Ed25519',false,['verify']);
    good = await crypto.subtle.verify('Ed25519',key,sig,expected);
  }
  if (!good) throw fail(401,'invalid_signature','Wallet signature could not be verified.');

  const token = b64(random(32)).replace(/\+/g,'-').replace(/\//g,'_').replace(/=+$/,'');
  const expiresAt = new Date(Date.parse(now) + 30*dayMs).toISOString();
  const hash = await tokenHash(token);
  // The table now holds the requests that were used, until they would have expired anyway.
  const [, , , inserted] = await db.batch([
    sql(db,'DELETE FROM sessions WHERE expires<=?',now),
    sql(db,'DELETE FROM challenges WHERE expires<=?',now),
    recordVisit(db,address,now,challengeId),
    sql(db,`INSERT INTO sessions(digest,address,expires)
      SELECT ?,?,? WHERE NOT EXISTS (SELECT 1 FROM challenges WHERE id=?)`,hash,address,expiresAt,challengeId),
    sql(db,`INSERT OR IGNORE INTO challenges(id,address,input,expires) VALUES(?,?,'',?)`,challengeId,address,input.expirationTime),
  ]);
  if (!inserted.meta.changes) throw invalidChallenge();
  return {token,address,expiresAt};
}

async function authorizationHash(authorization) {
  const token = /^Bearer ([A-Za-z0-9_-]{43})$/.exec(authorization ?? '')?.[1];
  return token ? tokenHash(token) : null;
}

export async function session(db, authorization, now) {
  const hash = await authorizationHash(authorization);
  const entry = hash && await sql(db,'SELECT digest,address,expires FROM sessions WHERE digest=? AND expires>?',hash,now).first();
  if (!entry) throw fail(401, 'unauthorized', 'Sign in with your Solana wallet.');
  return entry;
}

export async function logout(db, authorization) {
  const hash = await authorizationHash(authorization);
  if (hash) await sql(db,'DELETE FROM sessions WHERE digest=?',hash).run();
  return {ok:true};
}

// A public RPC balances requests across nodes, and some of Pocket's nodes leave
// Token-2022 out of their indexes (JSON-RPC error -32010), so the Genesis check
// failed on about half the calls and holders went without the badge (11 Dec).
// Another node usually answers, so that error is retried on the same endpoint.
const unindexedTries = 6;
const unindexed = e => e?.context?.__code === -32010 || /excluded from account secondary indexes/.test(e?.message ?? '');

// A null answer is an answer; only a failed request moves on to the next endpoint.
async function onMainnet(rpcUrl, ask) {
  const {createSolanaRpc} = await solana();
  let error;
  for (const url of rpcUrl ? [rpcUrl, ...publicRpcs] : publicRpcs) {
    for (let attempt = 1; attempt <= unindexedTries; attempt++) {
      try { return await ask(createSolanaRpc(url), {abortSignal:AbortSignal.timeout(4000)}); }
      catch (e) { error = e; if (!unindexed(e)) break; }
    }
  }
  throw error;
}

export async function lookup(name, rpcUrl) {
  try {
    const {resolveSkrDomain} = await solana();
    return await onMainnet(rpcUrl, (rpc, config) => resolveSkrDomain(rpc, name, config));
  } catch {
    throw fail(503,'skr_unavailable','Seeker verification is unavailable. Try again shortly.');
  }
}

function expiryOf(proof) {
  return proof?.expiresAt == null ? Infinity : Number(proof.expiresAt) * 1000;
}

function validity(proof, time) {
  const until = Math.min(time + dayMs, expiryOf(proof));
  return [until,Math.min(time + dayMs/4, until)];
}

/**
 * A .skr name as stored: lower case, with the suffix. Throws 400 when it is not a single .skr label.
 * The rule is normalizeSkrName's, written out so that a name can be read without the library (a test holds
 * the two together).
 */
export function skrLabel(value) {
  const label = value.trim().toLowerCase().replace(/\.skr$/,'');
  if (!label || label.includes('.')) throw fail(400,'invalid_skr','Enter a valid .skr domain.');
  return label + '.skr';
}

const owns = (proof, address, time) => proof?.owner === address && expiryOf(proof) > time;

/**
 * Sets the caller's public name: a nickname, or a .skr domain the wallet owns on mainnet.
 * A verified .skr is the player's Seeker ID (profiles.seeker_id). A Seeker has one, so no other
 * .skr takes its place while the wallet still owns it. Since 0.9.1 the player may hide it behind
 * a nickname (or the wallet address) for privacy, and switch back to it whenever they like.
 */
export async function updateName(db, address, value, now, rpcUrl, resolve = lookup) {
  const held = async () => (await sql(db,'SELECT label FROM player_names WHERE address=?',address).first())?.label ?? null;
  const before = await held();
  await setName(db, address, value, now, rpcUrl, resolve, before);
  // A shared result's picture has the player's name drawn into it. A player who hides their .skr behind a
  // nickname (or takes any new name) must not stay findable through the pictures under links already posted:
  // they go, and those links unfurl with the site's own picture, as links older than the last 20 already do.
  if (await held() !== before) await sql(db,'DELETE FROM share_cards WHERE address=?',address).run();
}

async function setName(db, address, value, now, rpcUrl, resolve, before) {
  if (typeof value !== 'string') throw fail(400,'invalid_name','Enter a nickname or your .skr domain.');
  let label = value.trim();
  const time = Date.parse(now);
  if (!label) {
    await sql(db,'DELETE FROM player_names WHERE address=?',address).run();
    return;
  }
  const upsert = `ON CONFLICT(address) DO UPDATE SET
    label=excluded.label,valid_until=excluded.valid_until,next_check=excluded.next_check`;
  if (label.toLowerCase().endsWith('.skr')) {
    label = skrLabel(label);
    const own = (await sql(db,'SELECT seeker_id FROM profiles WHERE address=?',address).first())?.seeker_id;
    if (own && own !== label && owns(await resolve(own,rpcUrl),address,time)) {
      throw fail(409,'skr_locked',`Your Seeker ID is ${own}. You can switch back to it or use a nickname.`);
    }
    const proof = await resolve(label,rpcUrl);
    if (!owns(proof,address,time)) {
      throw fail(422,'skr_not_owned','This .skr domain does not belong to the connected wallet.');
    }
    await db.batch([
      sql(db,'DELETE FROM player_names WHERE label=? AND address<>?',label,address),
      sql(db,'UPDATE profiles SET seeker_id=NULL WHERE seeker_id=? AND address<>?',label,address),
      sql(db,`INSERT INTO player_names(address,label,valid_until,next_check) VALUES(?,?,?,?) ${upsert}`,
        address,label,...validity(proof,time)),
      sql(db,'UPDATE profiles SET seeker_id=? WHERE address=?',label,address),
    ]);
    return;
  }
  if (!/^[A-Za-z0-9][A-Za-z0-9_-]{1,19}$/.test(label)) {
    throw fail(400,'invalid_name','Use 2–20 letters, numbers, underscores or hyphens. Start with a letter or number.');
  }
  if (label !== before && !nicknameAllowed(label)) throw fail(400,'name_not_allowed',NAME_NOT_ALLOWED);
  const result = await sql(db,`INSERT INTO player_names(address,label,valid_until,next_check)
    SELECT ?,?,NULL,NULL WHERE NOT EXISTS(SELECT 1 FROM player_names WHERE label=? AND address<>?) ${upsert}`,
    address,label,label,address).run();
  if (!result.meta.changes) throw fail(409,'name_taken','This nickname is already taken.');
}

/**
 * The present owners of some .skr names, {owner, expiresAt} or null each, with one request for all of them.
 * resolveSkrDomain asks for one name at a time and derives three addresses for each; this derives one.
 */
export async function skrOwners(labels, rpcUrl) {
  const {decodeNameRecordHeader, getBase64Encoder, getSkrNameAddress, SKR_PARENT} = await solana();
  const accounts = await Promise.all(labels.map(label => getSkrNameAddress(label)));
  const {value} = await onMainnet(rpcUrl, (rpc, config) => rpc.getMultipleAccounts(accounts,
    {commitment:'confirmed', encoding:'base64', dataSlice:{offset:0, length:200}}).send(config));
  return value.map(account => {
    const header = account && decodeNameRecordHeader(getBase64Encoder().encode(account.data[0]));
    return header?.parentName === SKR_PARENT ? {owner:header.owner, expiresAt:header.expiresAt || null} : null;
  });
}

// Names are looked at again by a cron of their own, four every five minutes. Until 16 Dec this ran behind
// the request that opens the app, which took up to 33 ms of processor time where the free plan allows 10.
// Four a run is 1,152 a day; a name is due every six hours and stays valid for a day.
// Lease expired lookups so concurrent Worker instances do not all hit mainnet.
// Compare the lease when finishing; a new name from a player wins over stale work.
export async function refreshNames(db, now, rpcUrl, {owners = skrOwners, resolve = lookup} = {}) {
  const time = Date.parse(now);
  const lease = time + 5*60000;
  const {results} = await sql(db,`UPDATE player_names SET next_check=? WHERE address IN
    (SELECT address FROM player_names WHERE next_check<=? ORDER BY next_check LIMIT 4)
    RETURNING address,label`,lease,time).all();
  if (!results.length) return;
  let found;
  try { found = await owners(results.map(({label}) => label),rpcUrl); } catch { return; }
  await Promise.all(results.map(async ({address,label},i) => {
    let proof = found[i];
    // Only "still theirs" is taken from the short answer. A name is taken away on the library's full check,
    // which also tells a name wrapped as an NFT (it throws, and the name is left to lapse) from a sold one.
    if (!owns(proof,address,time)) {
      try { proof = await resolve(label,rpcUrl); } catch { return; }
    }
    if (owns(proof,address,time)) {
      await sql(db,`UPDATE player_names SET valid_until=?, next_check=? WHERE address=? AND label=? AND next_check=?`,
        ...validity(proof,time),address,label,lease).run();
    } else {
      await db.batch([
        sql(db,'UPDATE profiles SET seeker_id=NULL WHERE address=? AND seeker_id=? AND EXISTS(SELECT 1 FROM player_names WHERE address=? AND label=? AND next_check=?)',
          address,label,address,label,lease),
        sql(db,'DELETE FROM player_names WHERE address=? AND label=? AND next_check=?',address,label,lease),
      ]);
    }
  }));
}

// Seeker Genesis Token ownership is read from mainnet at most once a day per wallet, and once a week for a
// wallet known to hold one. The token only moves between its owner's own accounts (when they change the primary
// one in Seed Vault), and the reading, often several requests, runs behind the request that opens the app.
// After such a move the old account keeps the badge for up to a week. The claim on genesis_checked doubles
// as a lease across isolates.
const holdsGenesis = async (...asked) => (await solana()).hasSeekerGenesisToken(...asked);
export async function refreshGenesis(db, address, nowMs, rpcUrl, check = holdsGenesis) {
  const claim = await sql(db,`UPDATE profiles SET genesis_checked=?1 WHERE address=?2
    AND (genesis_checked IS NULL OR genesis_checked<?1-CASE WHEN genesis=1 THEN ?3 ELSE ?4 END)
    RETURNING genesis`,nowMs,address,7*dayMs,dayMs).first();
  if (!claim) return null;
  try {
    const owns = await onMainnet(rpcUrl, (rpc, config) => check(rpc, address, config));
    await sql(db,'UPDATE profiles SET genesis=? WHERE address=?',owns ? 1 : 0,address).run();
    return owns;
  } catch {
    // Retry in about an hour rather than tomorrow (or next week).
    await sql(db,'UPDATE profiles SET genesis_checked=? WHERE address=?',
      nowMs - (claim.genesis === 1 ? 7*dayMs : dayMs) + 3600000,address).run();
    return null;
  }
}
