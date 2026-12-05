import { ApiError, dayOf, shuffled } from './util.mjs';

export const tokenIds = [
  'solana','jupiter-exchange-solana','jito-governance-token','bonk','pyth-network',
  'raydium','helium','render-token','dogwifcoin','official-trump',
  'drift-protocol','kamino','metaplex','marinade','tensor','jito-staked-sol',
  'msol','helium-mobile','helium-iot','orca','jupiter-staked-sol',
  'popcat','cat-in-a-dogs-world','fartcoin','pudgy-penguins','sanctum-2','grass',
  'wormhole','magic-eden'
];

function displayCap(value) {
  for (const [size,suffix] of [[1e12,'T'],[1e9,'B'],[1e6,'M'],[1e3,'K']]) {
    if (value >= size) return (value / size).toFixed(2) + suffix;
  }
  return value.toFixed(2);
}

// Reserve a close final matchup, then find four legal predecessors. A carried
// champion won its previous round once. A reset means it won twice, so neither
// participant of that round may appear in the following one.
export function makePairs(coins) {
  if (coins.length < 4) return null;
  const pairs = [];
  const labels = coins.map(coin => displayCap(coin.cap));
  for (let i = 0; i < coins.length; i++) {
    for (let j = i + 1; j < coins.length; j++) {
      if (labels[i] === labels[j]) continue;
      const [winner, loser] = coins[i].cap > coins[j].cap ? [coins[i], coins[j]] : [coins[j], coins[i]];
      pairs.push({winner:winner.id, loser:loser.id, ratio:winner.cap / loser.cap});
    }
  }
  if (pairs.length < 5) return null;
  const mixed = shuffled(pairs);
  const byWinner = new Map(coins.map(coin => [coin.id, []]));
  const wideByWinner = new Map(coins.map(coin => [coin.id, []]));
  for (const pair of mixed) {
    byWinner.get(pair.winner).push(pair);
    if (pair.ratio >= 2) wideByWinner.get(pair.winner).push(pair);
  }
  const close = mixed.filter(pair => pair.ratio <= 1.15);
  const others = mixed.filter(pair => pair.ratio > 1.15).sort((a,b) => a.ratio - b.ratio);
  const hasWide = mixed.some(pair => pair.ratio >= 2);
  const used = new Set();
  function prepend(next, carry, remaining, wideOpening) {
    // The opening question has no incoming champion and cannot produce a reset.
    if (remaining === 1 && carry === null) return null;
    const pool = carry === null ? mixed :
      (remaining === 1 && wideOpening ? wideByWinner : byWinner).get(carry);
    for (const prev of pool) {
      if (used.has(prev)) continue;
      if (carry === null && (prev.winner === next.winner || prev.winner === next.loser ||
                            prev.loser === next.winner || prev.loser === next.loser)) continue;
      if (remaining === 1) return [prev];
      used.add(prev);
      // If prev retired its winner, that winner must have carried in. Otherwise
      // prev was a fresh matchup or the challenger defeated the prior champion.
      const incomingOptions = carry === null ? [prev.winner] : shuffled([null, prev.loser]);
      for (const incoming of incomingOptions) {
        const earlier = prepend(prev, incoming, remaining - 1, wideOpening);
        if (earlier) return [...earlier, prev];
      }
      used.delete(prev);
    }
    return null;
  }

  for (const final of [...close, ...others]) {
    used.clear();
    used.add(final);
    const incomingOptions = shuffled([null, final.winner, final.loser]);
    for (const wideOpening of hasWide ? [true, false] : [false]) {
      for (const incoming of incomingOptions) {
        const prefix = prepend(final, incoming, 4, wideOpening);
        if (prefix) return [...prefix, final].map(pair => shuffled([pair.winner, pair.loser]));
      }
    }
  }
  return null;
}

export const unavailable = () => new ApiError(503, 'market_updating', 'Updating market data. Please try again shortly.');

// Keep previous pool versions addressable by games that started before an upgrade.
export const snapshotKey = time => dayOf(time) + '/global100-v1';

export async function fetchSnapshotCoins({demoKey,proKey,fetchImpl=fetch}) {
  async function loadMarkets(params) {
    const url = new URL(proKey ? 'https://pro-api.coingecko.com/api/v3/coins/markets' :
      'https://api.coingecko.com/api/v3/coins/markets');
    url.search = new URLSearchParams({vs_currency:'usd', ...params, per_page:'100', sparkline:'false'});
    const headers = {accept:'application/json','user-agent':'Cap Duel/0.5 (Seeker market-cap game)'};
    if (proKey) headers['x-cg-pro-api-key'] = proKey;
    else if (demoKey) headers['x-cg-demo-api-key'] = demoKey;
    const response = await fetchImpl(url,{headers,signal:AbortSignal.timeout(12000)});
    if (!response.ok) throw new Error('CoinGecko HTTP ' + response.status);
    const rows = await response.json();
    if (!Array.isArray(rows) || !rows.length) throw new Error('CoinGecko returned an empty market list');
    return rows;
  }

  const [ranked, solana] = await Promise.all([
    loadMarkets({order:'market_cap_desc', page:'1'}),
    loadMarkets({ids:tokenIds.join(',')}),
  ]);
  return normalizeSnapshotCoins(ranked, solana);
}

export function normalizeSnapshotCoins(ranked, solana, {requireComplete = false} = {}) {
  const coinsById = new Map();
  function addListing(c) {
    if (!c || !Number.isSafeInteger(c.market_cap) || c.market_cap <= 0 || typeof c.id !== 'string' || !c.id ||
        typeof c.name !== 'string' || typeof c.symbol !== 'string' || coinsById.has(c.id)) return;
    coinsById.set(c.id, {id:c.id, name:c.name, symbol:c.symbol.toUpperCase(),
      image:typeof c.image === 'string' && c.image.startsWith('https://') ? c.image : null, cap:c.market_cap});
  }
  ranked.slice(0, 100).forEach(addListing);
  if (!coinsById.size) throw new Error('No usable CoinGecko top 100 listings');
  if (requireComplete && coinsById.size !== 100) throw new Error('Incomplete CoinGecko top 100');
  const solanaListings = solana.filter(c => tokenIds.includes(c?.id));
  if (requireComplete && !solanaListings.some(c => Number.isSafeInteger(c.market_cap) && c.market_cap > 0 &&
      typeof c.name === 'string' && typeof c.symbol === 'string')) throw new Error('Missing Solana listings');
  solanaListings.forEach(addListing);
  const coins = [...coinsById.values()];
  if (!makePairs(coins)) throw new Error('CoinGecko returned too few usable pairs');
  return coins;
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
