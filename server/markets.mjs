import { ApiError, dayOf, shuffled } from './util.mjs';

const tokenIds = [
  'solana','jupiter-exchange-solana','jito-governance-token','bonk','pyth-network',
  'raydium','helium','render-token','dogwifcoin','official-trump',
  'drift-protocol','kamino','metaplex','marinade','tensor','jito-staked-sol',
  'marinade-staked-sol','helium-mobile','helium-iot','orca','jupiter-staked-sol',
  'popcat','cat-in-a-dogs-world','fartcoin','pudgy-penguins','sanctum-2','grass',
  'wormhole','magic-eden'
];

function displayCap(value) {
  for (const [size,suffix] of [[1e12,'T'],[1e9,'B'],[1e6,'M'],[1e3,'K']]) {
    if (value >= size) return (value / size).toFixed(2) + suffix;
  }
  return value.toFixed(2);
}

// Search the whole five-question path first so an incomplete game is never issued.
export function makePairs(coins) {
  if (coins.length < 4) return null;
  const byId = new Map(coins.map(coin => [coin.id, coin]));
  const all = [];
  for (let i = 0; i < coins.length; i++) {
    for (let j = i + 1; j < coins.length; j++) {
      const a = coins[i], b = coins[j];
      if (displayCap(a.cap) !== displayCap(b.cap)) all.push([a.id,b.id]);
    }
  }
  function walk(path, champion, wins, last) {
    if (path.length === 5) return path;
    for (const pair of shuffled(all)) {
      if (path.includes(pair)) continue;
      if (champion && !pair.includes(champion)) continue;
      if (!champion && last && pair.some(id => last.includes(id))) continue;
      const [a,b] = pair;
      const winner = byId.get(a).cap > byId.get(b).cap ? a : b;
      const streak = winner === champion ? wins + 1 : 1;
      const answer = walk([...path,pair], streak === 2 ? null : winner, streak, pair);
      if (answer) return answer;
    }
    return null;
  }
  return walk([],null,0,null)?.map(pair => shuffled(pair)) ?? null;
}

export const unavailable = () => new ApiError(503, 'market_updating', 'Updating market data. Please try again shortly.');

export function marketData(db, {demoKey,proKey,clock,fetchImpl=fetch}) {
  let inflight = null;
  let lastFailure = 0;
  const row = day => db.prepare('SELECT * FROM snapshots WHERE day=?').get(day);
  async function refresh() {
    const url = new URL(proKey ? 'https://pro-api.coingecko.com/api/v3/coins/markets' :
      'https://api.coingecko.com/api/v3/coins/markets');
    url.search = new URLSearchParams({vs_currency:'usd',ids:tokenIds.join(','),per_page:'100',sparkline:'false'});
    const headers = {accept:'application/json'};
    if (proKey) headers['x-cg-pro-api-key'] = proKey;
    else if (demoKey) headers['x-cg-demo-api-key'] = demoKey;
    const response = await fetchImpl(url,{headers,signal:AbortSignal.timeout(12000)});
    if (!response.ok) throw new Error('CoinGecko HTTP ' + response.status);
    const source = await response.json();
    const now = clock();
    const sets = new Set();
    const coins = source.filter(c => {
      if (!tokenIds.includes(c.id) || !Number.isSafeInteger(c.market_cap) || c.market_cap <= 0 ||
        typeof c.name !== 'string' || typeof c.symbol !== 'string' || sets.has(c.id)) return false;
      sets.add(c.id);
      return true;
    }).map(c => ({id:c.id,name:c.name,symbol:c.symbol.toUpperCase(),image:c.image?.startsWith('https://')?c.image:null,cap:c.market_cap}));
    if (!makePairs(coins)) throw new Error('CoinGecko returned too few usable pairs');
    db.prepare('INSERT OR IGNORE INTO snapshots VALUES(?,?,?)').run(dayOf(now),now,JSON.stringify(coins));
    return row(dayOf(now));
  }
  async function ensure() {
    const existing = row(dayOf(clock()));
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
