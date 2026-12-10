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

// Round n may use ratios inside BANDS[n-1] (bigger cap / smaller cap): the
// opening question is roughly 25-50% apart, the last one 2-8%.
export const BANDS = [[1.25,1.5],[1.15,1.35],[1.1,1.25],[1.05,1.15],[1.02,1.08]];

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

// Five matchups, no token twice, each closer than the one before. When a band
// has no free pair the closest remaining neighbours are used instead.
export function makePairs(coins, random = Math.random) {
  const sorted = coins.filter(c => Number.isFinite(c.cap) && c.cap > 0)
    .sort((a,b) => b.cap - a.cap || (a.id < b.id ? -1 : 1));
  if (sorted.length < 10) return null;
  const label = new Map(sorted.map(c => [c.id, displayCap(c.cap)]));
  const used = new Set();
  const pick = list => list[Math.floor(random() * list.length)];
  const pairs = [];
  for (const [lo,hi] of BANDS) {
    const options = [];
    for (let i = 0; i < sorted.length; i++) {
      const a = sorted[i];
      if (used.has(a.id)) continue;
      for (let j = i + 1; j < sorted.length; j++) {
        const b = sorted[j], ratio = a.cap / b.cap;
        if (ratio <= lo) continue;
        if (ratio > hi) break;
        if (!used.has(b.id) && label.get(a.id) !== label.get(b.id)) options.push([a,b]);
      }
    }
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
    pairs.push(random() < 0.5 ? [chosen[0].id, chosen[1].id] : [chosen[1].id, chosen[0].id]);
  }
  return pairs;
}

export const unavailable = () => new ApiError(503, 'market_updating', 'Updating market data. Please try again shortly.');

// Keep previous pool versions addressable by games that started before an upgrade.
export const snapshotKey = time => dayOf(time) + '/pool-v2';

const finiteOrNull = value => Number.isFinite(value) ? value : null;

export function normalizeSnapshotCoins(lists, excludedIds = []) {
  const excluded = new Set(excludedIds);
  const coinsById = new Map();
  for (const {rows, solana} of lists) {
    for (const c of rows) {
      if (!c || !Number.isSafeInteger(c.market_cap) || c.market_cap <= 0 || typeof c.id !== 'string' || !c.id ||
          typeof c.name !== 'string' || typeof c.symbol !== 'string' || excluded.has(c.id) ||
          mirrorName.test(c.name) || mirrorSymbol.test(c.symbol)) continue;
      const known = coinsById.get(c.id);
      if (known) { if (solana) known.sol = true; continue; }
      coinsById.set(c.id, {id:c.id, name:c.name, symbol:c.symbol.toUpperCase(),
        image:typeof c.image === 'string' && c.image.startsWith('https://') ? c.image : null, cap:c.market_cap,
        price:finiteOrNull(c.current_price), change24h:finiteOrNull(c.price_change_percentage_24h),
        rank:Number.isSafeInteger(c.market_cap_rank) ? c.market_cap_rank : null, sol:solana});
    }
  }
  const coins = [...coinsById.values()];
  if (!makePairs(coins)) throw new Error('CoinGecko returned too few usable pairs');
  return coins;
}

export async function fetchSnapshotCoins({demoKey,proKey,fetchImpl=fetch}) {
  async function loadMarkets(params) {
    const url = new URL(proKey ? 'https://pro-api.coingecko.com/api/v3/coins/markets' :
      'https://api.coingecko.com/api/v3/coins/markets');
    url.search = new URLSearchParams({vs_currency:'usd', sparkline:'false', ...params});
    const headers = {accept:'application/json','user-agent':'Cap Duel/0.6 (Seeker market-cap game)'};
    if (proKey) headers['x-cg-pro-api-key'] = proKey;
    else if (demoKey) headers['x-cg-demo-api-key'] = demoKey;
    const response = await fetchImpl(url,{headers,signal:AbortSignal.timeout(12000)});
    if (!response.ok) throw new Error('CoinGecko HTTP ' + response.status);
    const rows = await response.json();
    if (!Array.isArray(rows)) throw new Error('CoinGecko returned an invalid market list');
    return rows;
  }
  const [pools, excluded] = await Promise.all([
    Promise.all(poolLists.map(async list => ({rows:await loadMarkets(list.params), solana:list.solana}))),
    Promise.all(excludedCategories.map(category =>
      loadMarkets({category, order:'market_cap_desc', per_page:'250', page:'1'}))),
  ]);
  if (!pools[0].rows.length) throw new Error('CoinGecko returned an empty top list');
  return normalizeSnapshotCoins(pools, excluded.flat().map(c => c?.id));
}

export function marketData(db, {demoKey,proKey,clock,fetchImpl=fetch}) {
  let inflight = null;
  let lastFailure = 0;
  const row = day => db.prepare('SELECT * FROM snapshots WHERE day=?').get(day);
  async function refresh() {
    const coins = await fetchSnapshotCoins({demoKey,proKey,fetchImpl});
    const now = clock();
    const key = snapshotKey(now);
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
  return {ensure};
}
