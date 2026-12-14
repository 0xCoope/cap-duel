import { ApiError, dayOf } from './util.mjs';

// Popular Solana tokens that join the pool even when they rank below the
// CoinGecko categories we load. Liquid-staking copies of SOL are left out.
export const tokenIds = [
  'solana','seeker','jupiter-exchange-solana','jito-governance-token','bonk','pyth-network',
  'raydium','helium','render-token','dogwifcoin','official-trump','drift-protocol','kamino',
  'metaplex','marinade','tensor','helium-mobile','orca','popcat','cat-in-a-dogs-world','fartcoin',
  'pudgy-penguins','sanctum-2','grass','wormhole','magic-eden'
];

// Pool sources: the global top 200 plus the largest Solana ecosystem tokens and memes.
const poolLists = [
  {params:{order:'market_cap_desc', per_page:'200', page:'1'}, solana:false},
  {params:{category:'solana-ecosystem', order:'market_cap_desc', per_page:'100', page:'1'}, solana:true},
  {params:{category:'solana-meme-coins', order:'market_cap_desc', per_page:'50', page:'1'}, solana:true},
  {params:{ids:tokenIds.join(','), per_page:'250'}, solana:true},
];
// Stablecoins, wrapped, bridged, staked and tokenized real-world assets mirror
// another asset's value, so they would make dull or confusing matchups.
export const excludedCategories = ['stablecoins','wrapped-tokens','bridged-tokens','liquid-staking-tokens',
  'liquid-restaking-tokens','yield-bearing-stablecoins','tokenized-products','tokenized-stock','tokenized-btc',
  'tokenized-commodities','yield-bearing-tokens'];
const mirrorName = /\b(wrapped|bridged|staked|restaked)\b/i;
const mirrorSymbol = /USD|EUR|^.+(BTC|ETH)$/i;

function displayCap(value) {
  for (const [size,suffix] of [[1e12,'T'],[1e9,'B'],[1e6,'M'],[1e3,'K']]) {
    if (value >= size) return (value / size).toFixed(2) + suffix;
  }
  return value.toFixed(2);
}

// Round n may use ratios inside BANDS[n-1] (bigger cap / smaller cap). The game
// teaches before it tests: the opening question is 3-10 times apart, the final duel 5-15%.
// Until 0.9.2 the opening was only 25-50% apart and players scored barely above a coin flip.
export const BANDS = [[3,10],[2,3],[1.4,2],[1.15,1.4],[1.05,1.15]];
// Endless walks the same gaps but holds each for three questions, then stays at 2-8% apart. Until the final
// round of 2026 it dealt the five classic rounds and then 5-15% from the sixth question on: 94 of 216 runs
// ended on the first question and the best run ever was 11.
export const ENDLESS_STEP = 3;
const ENDLESS_LEVELS = [...BANDS, [1.02,1.08]];
export const bandFor = (round, kind = 'classic') => kind === 'endless'
  ? ENDLESS_LEVELS[Math.min(Math.floor(round / ENDLESS_STEP), ENDLESS_LEVELS.length - 1)]
  : BANDS[Math.min(round, BANDS.length - 1)];

// Deterministic generator so every player gets the same Daily Duel.
export function seededRandom(seed) {
  let h = 1779033703 ^ seed.length;
  for (let i = 0; i < seed.length; i++) {
    h = Math.imul(h ^ seed.charCodeAt(i), 3432918353);
    h = h << 13 | h >>> 19;
  }
  let a = h >>> 0;
  return () => {
    a = a + 0x6D2B79F5 | 0;
    let t = Math.imul(a ^ a >>> 15, 1 | a);
    t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t;
    return ((t ^ t >>> 14) >>> 0) / 4294967296;
  };
}

// The first rounds use well-known tokens: both sides rank in CoinGecko's top 100 and trade at least
// $10M a day. Rank alone let in exchange and niche tokens with a large cap that nobody recognises (LEO, GT,
// XDC), and the "easy" opening question was missed three times in ten. Snapshots taken before the volume
// was stored have none, and for them rank alone decides, so a day already dealt stays as it was.
export const KNOWN_RANK = 100, KNOWN_ROUNDS = 2, KNOWN_VOLUME = 10_000_000;
// An Endless run opens with six questions between well-known tokens.
export const ENDLESS_KNOWN_ROUNDS = 6;
const ranked = c => Number.isInteger(c.rank) && c.rank <= KNOWN_RANK;
/** The well-known tokens of a pool (see KNOWN_VOLUME). */
export function knownTokens(coins) {
  const top = coins.filter(ranked);
  return coins.some(c => Number.isFinite(c.volume)) ? top.filter(c => c.volume >= KNOWN_VOLUME) : top;
}

// Deals matchups from one pool, never the same token twice. Round r (0-based) uses
// bandFor(r, kind); when a band has no free pair the closest remaining neighbours are used instead.
function dealer(coins, random, kind = 'classic') {
  const sorted = coins.filter(c => Number.isFinite(c.cap) && c.cap > 0)
    .sort((a,b) => b.cap - a.cap || (a.id < b.id ? -1 : 1));
  const label = new Map(sorted.map(c => [c.id, displayCap(c.cap)]));
  const used = new Set();
  const pick = list => list[Math.floor(random() * list.length)];
  const bandOptions = (list, lo, hi) => {
    const options = [];
    for (let i = 0; i < list.length; i++) {
      const a = list[i];
      if (used.has(a.id)) continue;
      for (let j = i + 1; j < list.length; j++) {
        const b = list[j], ratio = a.cap / b.cap;
        if (ratio <= lo) continue;
        if (ratio > hi) break;
        if (!used.has(b.id) && label.get(a.id) !== label.get(b.id)) options.push([a,b]);
      }
    }
    return options;
  };
  const top = sorted.filter(ranked), famous = knownTokens(sorted);
  const knownRounds = kind === 'endless' ? ENDLESS_KNOWN_ROUNDS : KNOWN_ROUNDS;
  function deal(round) {
    const [lo,hi] = bandFor(round, kind);
    // Well-known first; then the whole top 100 (what "known" meant before); then any token.
    let options = round < knownRounds ? bandOptions(famous, lo, hi) : [];
    if (!options.length && round < knownRounds && famous.length < top.length) options = bandOptions(top, lo, hi);
    if (!options.length) options = bandOptions(sorted, lo, hi);
    let chosen;
    if (options.length) {
      const solana = options.filter(([a,b]) => a.sol || b.sol);
      chosen = pick(solana.length && random() < 0.5 ? solana : options);
    } else {
      const free = sorted.filter(c => !used.has(c.id));
      let best = Infinity;
      for (let i = 0; i + 1 < free.length; i++) {
        const [a,b] = [free[i], free[i+1]], ratio = a.cap / b.cap;
        if (label.get(a.id) === label.get(b.id)) continue;
        const distance = ratio <= lo ? lo - ratio : ratio > hi ? ratio - hi : 0;
        if (distance < best) { best = distance; chosen = [a,b]; }
      }
      if (!chosen) return null;
    }
    chosen.forEach(c => used.add(c.id));
    return random() < 0.5 ? [chosen[0].id, chosen[1].id] : [chosen[1].id, chosen[0].id];
  }
  return {size:sorted.length, used, deal};
}

// Five matchups, no token twice, each closer than the one before (an Endless run opens easier, see bandFor).
export function makePairs(coins, random = Math.random, kind = 'classic') {
  const d = dealer(coins, random, kind);
  if (d.size < 10) return null;
  const pairs = [];
  for (let round = 0; round < BANDS.length; round++) {
    const pair = d.deal(round);
    if (!pair) return null;
    pairs.push(pair);
  }
  return pairs;
}

// One easy matchup (the first round's band, well-known tokens) from a pool: the trial duel before sign-in.
export function openingPair(coins, random = Math.random) {
  const d = dealer(coins, random);
  return d.size >= 2 ? d.deal(0) : null;
}

// Endless mode: one more matchup from tokens not dealt yet, in the band bandFor gives
// its round. Null when the pool runs out.
export function nextPair(coins, pairs, random = Math.random) {
  const d = dealer(coins, random, 'endless');
  pairs.flat().forEach(id => d.used.add(id));
  return d.deal(pairs.length);
}

// Meme only mode deals from the tokens tagged Meme by the card hints.
export const memePool = coins => coins.filter(c => c.tag === 'Meme');

// Card hints shown before the reveal: the token's home chain and one CoinGecko
// category. Neither gives the answer away. Earlier lists win when a token is in several.
// Ecosystem lists include bridged copies, so the home chain is picked in this order:
// our hand-picked Solana tokens, no chain for layer-1 coins (they are their own chain),
// Solana memes, Ethereum, Base, BNB Chain, then the rest of the Solana pool.
export const chainLists = [['solana-meme-coins','Solana'],['ethereum-ecosystem','Ethereum'],['base-ecosystem','Base'],
  ['binance-smart-chain','BNB Chain']];
export const tagLists = [['meme-token','Meme'],['artificial-intelligence','AI'],['gaming','Gaming'],
  ['real-world-assets-rwa','RWA'],['decentralized-finance-defi','DeFi'],['exchange-based-tokens','Exchange'],
  ['layer-2','L2'],['layer-1','L1']];

/**
 * Builds id -> {chain, tag} from market lists in chainLists and tagLists order. A list is its rows or just
 * its token ids; one that failed is null.
 */
export function hintsFrom(chainRows, tagRows, nativeIds = []) {
  const hints = new Map();
  const mark = (rows, key, value) => {
    for (const c of Array.isArray(rows) ? rows : []) {
      const id = typeof c === 'string' ? c : c?.id;
      if (typeof id !== 'string') continue;
      const hint = hints.get(id) ?? {};
      hint[key] ??= value;
      hints.set(id, hint);
    }
  };
  chainLists.forEach(([,label], i) => mark(chainRows[i], 'chain', label));
  tagLists.forEach(([,label], i) => mark(tagRows[i], 'tag', label));
  // A layer-1 coin is its own chain: BNB or TON also sit in the Ethereum list as bridged
  // contracts, so their chain hint would mislead.
  // The same goes for the native coin of any chain CoinGecko lists (/asset_platforms: ATOM, TON, AVAX…).
  const l1 = tagLists.findIndex(([category]) => category === 'layer-1');
  mark(tagRows[l1], 'native', true);
  mark(nativeIds.filter(id => typeof id === 'string' && id).map(id => ({id})), 'native', true);
  return hints;
}

const solanaIds = new Set(tokenIds);

export function withHints(coins, hints) {
  return coins.map(c => {
    const hint = hints.get(c.id) ?? {};
    const chain = solanaIds.has(c.id) ? 'Solana' : hint.native ? null : hint.chain ?? (c.sol ? 'Solana' : null);
    // A chain's own coin with no category (ATOM, DOT) is still a base layer.
    return {...c, chain, tag:hint.tag ?? (hint.native ? 'L1' : null)};
  });
}

export const unavailable = () => new ApiError(503, 'market_updating', 'Updating market data. Please try again shortly.');

// Keep previous pool versions addressable by games that started before an upgrade.
export const snapshotKey = time => dayOf(time) + '/pool-v2';

const finiteOrNull = value => Number.isFinite(value) ? value : null;

/** onlyIds, when given, keeps the pool to those tokens (see fetchSnapshotCoins). */
export function normalizeSnapshotCoins(lists, excludedIds = [], onlyIds = null) {
  const excluded = new Set(excludedIds), only = onlyIds && new Set(onlyIds);
  const coinsById = new Map();
  for (const {rows, solana} of lists) {
    for (const c of rows) {
      if (!c || !Number.isSafeInteger(c.market_cap) || c.market_cap <= 0 || typeof c.id !== 'string' || !c.id ||
          typeof c.name !== 'string' || typeof c.symbol !== 'string' || excluded.has(c.id) || (only && !only.has(c.id)) ||
          mirrorName.test(c.name) || mirrorSymbol.test(c.symbol)) continue;
      const known = coinsById.get(c.id);
      if (known) { if (solana) known.sol = true; continue; }
      coinsById.set(c.id, {id:c.id, name:c.name, symbol:c.symbol.toUpperCase(),
        image:typeof c.image === 'string' && c.image.startsWith('https://') ? c.image : null, cap:c.market_cap,
        price:finiteOrNull(c.current_price), change24h:finiteOrNull(c.price_change_percentage_24h),
        rank:Number.isSafeInteger(c.market_cap_rank) ? c.market_cap_rank : null, volume:finiteOrNull(c.total_volume), sol:solana});
    }
  }
  const coins = [...coinsById.values()];
  if (!makePairs(coins)) throw new Error('CoinGecko returned too few usable pairs');
  return coins;
}

function marketsLoader({demoKey,proKey,fetchImpl=fetch}, path = 'coins/markets') {
  return async function loadMarkets(params) {
    const url = new URL((proKey ? 'https://pro-api.coingecko.com/api/v3/' : 'https://api.coingecko.com/api/v3/') + path);
    url.search = new URLSearchParams(path === 'coins/markets' ? {vs_currency:'usd', sparkline:'false', ...params} : params);
    const headers = {accept:'application/json','user-agent':'Cap Duel/0.6 (Seeker market-cap game)'};
    if (proKey) headers['x-cg-pro-api-key'] = proKey;
    else if (demoKey) headers['x-cg-demo-api-key'] = demoKey;
    const response = await fetchImpl(url,{headers,signal:AbortSignal.timeout(12000)});
    if (!response.ok) throw new Error('CoinGecko HTTP ' + response.status);
    const rows = await response.json();
    if (!Array.isArray(rows)) throw new Error('CoinGecko returned an invalid market list');
    return rows;
  };
}

// A category CoinGecko no longer has answers 404: there is nothing in it, and asking again will not help.
const gone = error => error.message === 'CoinGecko HTTP 404';

/**
 * Fetches the hint lists. A list that fails is skipped, so hints never block a snapshot.
 * Returns {hints, lists, loaded, total}: the hints are complete only when loaded equals total. Until 0.9.6 any
 * answer counted as done, so a day whose Meme list failed had no Meme only mode at all.
 *
 * lists has one entry per list, in chainLists and tagLists order and then the chains' own coins: the list's
 * token ids, or null while it has not loaded. Given back as `have` on the next attempt, the lists in it are
 * not asked for again and the hints are built from everything loaded so far. (Before this the second attempt
 * replaced the first: one that loaded other lists, without the Meme list, emptied the Meme only pool.)
 */
export async function fetchHints(options, have = []) {
  const loadMarkets = marketsLoader(options);
  const ids = (promise, key) => promise.then(rows => rows.map(row => row?.[key]).filter(id => typeof id === 'string'),
    error => gone(error) ? [] : null);
  const categories = [...chainLists, ...tagLists].map(([category]) => category);
  const lists = await Promise.all([
    ...categories.map((category, i) => have[i] ?? ids(loadMarkets({category, order:'market_cap_desc', per_page:'250', page:'1'}), 'id')),
    have[categories.length] ?? ids(marketsLoader(options, 'asset_platforms')({}), 'native_coin_id'),
  ]);
  return {hints:hintsFrom(lists.slice(0, chainLists.length), lists.slice(chainLists.length, categories.length), lists[categories.length] ?? []),
    lists, loaded:lists.filter(Boolean).length, total:lists.length};
}

/**
 * Fetches the day's pool. The global top list is needed; the other lists may fail unless options.strict:
 * - a Solana list that fails leaves a smaller pool for the day;
 * - when a list of mirror assets (stablecoins, wrapped tokens…) fails, a token new to the pool cannot be
 *   vetted, so the pool keeps to the tokens of the last snapshot (options.previousIds, an async function).
 * Until 0.9.6 one failed request of the fifteen left the game without a market for every mode.
 */
export async function fetchSnapshotCoins(options) {
  const loadMarkets = marketsLoader(options);
  // null: failed for now; []: the category is gone.
  const soft = promise => promise.catch(error => {
    if (gone(error)) return [];
    if (options.strict) throw error;
    return null;
  });
  const [pools, excluded] = await Promise.all([
    Promise.all(poolLists.map(async (list, i) =>
      ({rows:await (i ? soft(loadMarkets(list.params)) : loadMarkets(list.params)), solana:list.solana}))),
    Promise.all(excludedCategories.map(category =>
      soft(loadMarkets({category, order:'market_cap_desc', per_page:'250', page:'1'})))),
  ]);
  if (!pools[0].rows.length) throw new Error('CoinGecko returned an empty top list');
  const lost = [pools.filter(p => !p.rows).length, excluded.filter(rows => !rows).length];
  let only = null;
  if (lost[1]) {
    only = await options.previousIds?.();
    if (!only?.length) throw new Error('CoinGecko exclusion lists unavailable');
  }
  if (lost[0] || lost[1]) console.warn(`CoinGecko snapshot is partial: ${lost[0]} pool and ${lost[1]} exclusion lists failed`);
  return normalizeSnapshotCoins(pools.filter(p => p.rows), excluded.filter(Boolean).flat().map(c => c?.id), only);
}

// Until this long after UTC midnight a snapshot must be whole (see fetchSnapshotCoins): a retry a minute and a
// half later usually gets every list, and a partial pool would stay for the whole day.
export const STRICT_SNAPSHOT_MS = 10 * 60_000;
export const strictSnapshot = now => Date.parse(now) - Date.parse(dayOf(now)) < STRICT_SNAPSHOT_MS;
// The UTC days between the last snapshot and this one had no market, so no Daily Duel: they are recorded in
// void_days and do not break a streak (see dailyDaysSql in game.mjs). At most two months back.
export function daysWithout(previousDay, day) {
  const days = [], end = Date.parse(day.slice(0,10));
  if (!previousDay) return days;
  for (let t = Date.parse(previousDay.slice(0,10)) + 86_400_000; t < end && days.length < 62; t += 86_400_000) {
    days.push(new Date(t).toISOString().slice(0,10));
  }
  return days;
}
// Free play, Meme only and Endless do not need today's market. A snapshot will do for a mode when it can deal it.
export const dealsMode = (row, kind) => kind !== 'meme' || memePool(JSON.parse(row.coins)).length >= 10;

export function marketData(db, {demoKey,proKey,clock,fetchImpl=fetch}) {
  let inflight = null;
  let lastFailure = 0;
  const row = day => db.prepare('SELECT * FROM snapshots WHERE day=?').get(day);
  const before = day => db.prepare('SELECT day, coins FROM snapshots WHERE day<? ORDER BY day DESC LIMIT 1').get(day);
  async function refresh() {
    const options = {demoKey,proKey,fetchImpl};
    const started = clock();
    const [found, {hints}] = await Promise.all([fetchSnapshotCoins({...options, strict:strictSnapshot(started),
      previousIds:async () => JSON.parse(before(snapshotKey(started))?.coins ?? '[]').map(c => c.id)}), fetchHints(options)]);
    const coins = withHints(found, hints);
    const now = clock();
    const key = snapshotKey(now);
    for (const day of daysWithout(before(key)?.day, key)) db.prepare('INSERT OR IGNORE INTO void_days(day) VALUES(?)').run(day);
    db.prepare('INSERT OR IGNORE INTO snapshots (day, taken, coins) VALUES(?,?,?)').run(key, now, JSON.stringify(coins));
    return row(key);
  }
  async function ensure() {
    const existing = row(snapshotKey(clock()));
    if (existing) return existing;
    if (inflight) return inflight;
    if (lastFailure && Date.now() - lastFailure < 30000) throw unavailable();
    inflight = refresh().catch(e => {
      lastFailure=Date.now();
      console.warn('Market snapshot unavailable:',e.message);
      throw unavailable();
    }).finally(() => { inflight=null; });
    return inflight;
  }
  /** Today's snapshot, or when the market cannot be read the latest one that deals this mode (not for the Daily Duel). */
  async function playable(kind) {
    try {
      const today = await ensure();
      if (dealsMode(today, kind)) return today;
    } catch (error) {
      if (error.code !== 'market_updating') throw error;
    }
    const found = db.prepare('SELECT * FROM snapshots ORDER BY day DESC LIMIT 3').all().find(r => dealsMode(r, kind));
    if (!found) throw unavailable();
    return found;
  }
  return {ensure, playable};
}
