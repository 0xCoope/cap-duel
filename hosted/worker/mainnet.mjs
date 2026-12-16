/**
 * Short questions to Solana mainnet, asked without the Solana libraries.
 * The names cron runs every five minutes, nearly always on a server that has just started, and there the
 * libraries cost 13 to 24 ms of processor time a run where the free plan allows 10 (16 Dec).
 * Only a "yes, still theirs" is taken from here. A name or a badge is taken away on the library's full check.
 */
const ANS = 'ALTNSZ46uaAUU7XUV6awvdorLGqAsPwa9shm7h4uP2FK';          // AllDomains name service
const SKR_PARENT = 'F3A8kuikEiu6k2399oSJ1PWfcJYDHqpwoQ2e8psSDNuF';   // parent account of every .skr name
const TOKEN_2022 = 'TokenzQdBNbLqP5VEhdkAS6EPFLC1PHnBqCXEpPxuEb';
const SGT_GROUP = 'GT22s89nU4iWFkNXj1Bw6uYhJJWDRPpShHt4Bk8f99Te';    // Seeker Genesis Token collection

// Keyless mainnet RPCs, tried in order after SOLANA_RPC_URL. Checked from Workers on
// 2026-12-10: api.mainnet-beta.solana.com answers 403 to Cloudflare, and PublicNode
// refuses token-account queries (the Genesis check) without a personal token; it also
// takes at most 10 accounts a request (16 Dec).
const publicRpcs = ['https://solana.api.pocket.network', 'https://solana-rpc.publicnode.com'];
// A public RPC balances requests across nodes, and some of Pocket's nodes leave
// Token-2022 out of their indexes (JSON-RPC error -32010), so the Genesis check
// failed on about half the calls and holders went without the badge (11 Dec).
// Another node usually answers, so that error is retried on the same endpoint.
const unindexedTries = 6;
const unindexed = e => e?.context?.__code === -32010 || /excluded from account secondary indexes/.test(e?.message ?? '');

/** Puts a question, ask(url, signal), to the endpoints in turn. A null answer is an answer; only a failed request moves on. */
export async function onEndpoints(rpcUrl, ask) {
  let error;
  for (const url of rpcUrl ? [rpcUrl, ...publicRpcs] : publicRpcs) {
    for (let attempt = 1; attempt <= unindexedTries; attempt++) {
      try { return await ask(url, AbortSignal.timeout(4000)); }
      catch (e) { error = e; if (!unindexed(e)) break; }
    }
  }
  throw error;
}

async function rpc(url, signal, method, params) {
  const response = await fetch(url, {method:'POST', headers:{'content-type':'application/json'}, signal,
    body:JSON.stringify({jsonrpc:'2.0', id:1, method, params})});
  const answer = await response.json().catch(() => null);
  if (!answer || answer.error || !answer.result) {
    throw Object.assign(new Error(answer?.error?.message ?? 'HTTP ' + response.status), {context:{__code:answer?.error?.code ?? response.status}});
  }
  return answer.result.value;
}

const ALPHABET = '123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz';
const NINE_DIGITS = 58n ** 9n; // the most that fits a plain number
export function toBase58(bytes) {
  let n = 0n, text = '';
  const view = new DataView(bytes.buffer, bytes.byteOffset, 32);
  for (let i = 0; i < 32; i += 8) n = (n << 64n) | view.getBigUint64(i);
  for (; n; n /= NINE_DIGITS) {
    let part = Number(n % NINE_DIGITS), digits = '';
    for (let i = 0; i < 9; i++) { digits = ALPHABET[part % 58] + digits; part = Math.floor(part / 58); }
    text = digits + text;
  }
  let zeros = 0;
  while (zeros < 32 && bytes[zeros] === 0) zeros++;
  return '1'.repeat(zeros) + text.replace(/^1+/, '');
}
export function fromBase58(text) {
  let n = 0n;
  for (const c of text) n = n * 58n + BigInt(ALPHABET.indexOf(c));
  const bytes = new Uint8Array(32), view = new DataView(bytes.buffer);
  for (let i = 24; i >= 0; i -= 8) { view.setBigUint64(i, n & 0xffffffffffffffffn); n >>= 64n; }
  return bytes;
}
const fromBase64 = text => Uint8Array.from(atob(text), c => c.charCodeAt(0));
const utf8 = new TextEncoder();
const sha256 = async bytes => new Uint8Array(await crypto.subtle.digest('SHA-256', bytes));

/**
 * The addresses where a .skr name may be kept, the likeliest first.
 * A name's account is the first of these hashes that is not a point of the ed25519 curve, and telling that is
 * the dear part. An address on the curve can hold no name, so mainnet is asked about them all instead and the
 * one that exists is the name. Eight miss one name in 256; that name gets the full check.
 */
const NAME_TRIES = 8;
export async function nameAccounts(label) {
  const seeds = new Uint8Array(150); // sha256(prefix + name), no class (32 zeros), parent, bump, program, marker
  seeds.set(await sha256(utf8.encode('ALT Name Service' + label.toLowerCase().replace(/\.skr$/, ''))), 0);
  seeds.set(fromBase58(SKR_PARENT), 64);
  seeds.set(fromBase58(ANS), 97);
  seeds.set(utf8.encode('ProgramDerivedAddress'), 129);
  return Promise.all(Array.from({length:NAME_TRIES}, async (_, i) => {
    const tried = seeds.slice();
    tried[96] = 255 - i;
    return toBase58(await sha256(tried));
  }));
}

/** What a name's account says, {owner, expiresAt}, or null when it is not a .skr name. */
export function readName(account) {
  if (account?.owner !== ANS) return null;
  const data = fromBase64(account.data[0]);
  if (data.length < 200 || toBase58(data.subarray(8, 40)) !== SKR_PARENT) return null;
  return {owner:toBase58(data.subarray(40, 72)), expiresAt:new DataView(data.buffer).getBigUint64(104, true) || null};
}

/** The present owners of some .skr names, {owner, expiresAt} or null each, with one request for all of them. */
export async function skrOwners(labels, rpcUrl) {
  const places = await Promise.all(labels.map(nameAccounts));
  return onEndpoints(rpcUrl, async (url, signal) => {
    const ask = list => rpc(url, signal, 'getMultipleAccounts',
      [list, {commitment:'confirmed', encoding:'base64', dataSlice:{offset:0, length:200}}]);
    const found = url === publicRpcs[1] ? (await Promise.all(places.map(ask))).flat() : await ask(places.flat());
    return labels.map((_, i) => found.slice(i * NAME_TRIES, (i + 1) * NAME_TRIES).map(readName).find(Boolean) ?? null);
  });
}

/** Whether the bytes of a Token-2022 mint are a Seeker Genesis Token: its group and its metadata pointer are the collection's. */
export function isGenesisMint(data) {
  if (data.length < 166 || data[165] !== 1) return false;
  const view = new DataView(data.buffer, data.byteOffset, data.byteLength);
  let group, metadata;
  for (let at = 166; at + 4 <= data.length;) {
    const type = view.getUint16(at, true), length = view.getUint16(at + 2, true), start = at + 4;
    at = start + length;
    if (type === 0 || at > data.length) break;
    if (type === 18 && length === 64) metadata = toBase58(data.subarray(start + 32, start + 64));
    else if (type === 23 && length === 72) group = toBase58(data.subarray(start + 32, start + 64));
  }
  return group === SGT_GROUP && metadata === SGT_GROUP;
}

/** Whether a wallet holds a Seeker Genesis Token: its Token-2022 accounts that are not empty, then their mints. */
export function holdsGenesis(address, rpcUrl) {
  return onEndpoints(rpcUrl, async (url, signal) => {
    const accounts = await rpc(url, signal, 'getTokenAccountsByOwner', [address, {programId:TOKEN_2022},
      {commitment:'confirmed', encoding:'base64', dataSlice:{offset:0, length:72}}]); // mint, owner, amount
    const mints = new Set();
    for (const {account} of accounts) {
      const data = fromBase64(account.data[0]);
      if (data.subarray(64, 72).some(Boolean)) mints.add(toBase58(data.subarray(0, 32)));
    }
    const all = [...mints];
    for (let i = 0; i < all.length; i += 100) {
      const found = await rpc(url, signal, 'getMultipleAccounts', [all.slice(i, i + 100), {commitment:'confirmed', encoding:'base64'}]);
      if (found.some(mint => mint?.owner === TOKEN_2022 && isGenesisMint(fromBase64(mint.data[0])))) return true;
    }
    return false;
  });
}
