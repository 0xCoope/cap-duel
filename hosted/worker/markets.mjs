import { fetchHints, fetchSnapshotCoins, snapshotKey, unavailable, withHints } from '../../server/markets.mjs';

function fetchCoins(env, fetchImpl) {
  return fetchSnapshotCoins({
    demoKey:env.COINGECKO_DEMO_API_KEY, proKey:env.COINGECKO_PRO_API_KEY, fetchImpl,
  });
}

export async function diagnostic(env, fetchImpl = fetch, db, clock = () => new Date().toISOString()) {
  try {
    const coins = await fetchCoins(env,fetchImpl);
    return {ok:true, coinCount:coins.length};
  } catch (error) {
    const httpStatus = /^CoinGecko HTTP (\d{3})$/.exec(error.message)?.[1];
    return {ok:false, upstreamStatus:httpStatus ? Number(httpStatus) : null};
  }
}

// Each request owns its network operations. D1 serializes the refresh lease
// across isolates; a failed fetch expires so subsequent requests can retry.
export function marketSource(db, env, clock = () => new Date().toISOString(), fetchImpl = fetch) {
  const row = day => db.prepare('SELECT day,taken,coins FROM snapshots WHERE day=?').bind(day).first();
  async function ensure() {
    const started = clock();
    const day = snapshotKey(started);
    const stored = await row(day);
    if (stored && snapshotKey(clock()) === day) return stored;
    const now = Date.parse(started);
    const owner = crypto.randomUUID();
    const lease = await db.prepare(`INSERT INTO market_refresh(day,retry_after,owner) VALUES(?,?,?)
      ON CONFLICT(day) DO UPDATE SET retry_after=excluded.retry_after,owner=excluded.owner
      WHERE market_refresh.retry_after<=?`).bind(day,now+30000,owner,now).run();

    if (!lease.meta.changes) {
      const completed = await row(day);
      if (completed && snapshotKey(clock()) === day) return completed;
      throw unavailable();
    }
    try {
      const coins = await fetchCoins(env,fetchImpl);
      const taken = clock();
      // A request crossing midnight retries for the new UTC day.
      if (snapshotKey(taken) !== day) throw unavailable();
      await db.batch([
        db.prepare(`INSERT OR IGNORE INTO snapshots(day,taken,coins) SELECT ?,?,?
          FROM market_refresh WHERE day=? AND owner=?`).bind(day,taken,JSON.stringify(coins),day,owner),
        db.prepare('DELETE FROM market_refresh WHERE day<=? AND (day<>? OR owner=?)').bind(day,day,owner),
      ]);
      const current = await row(day);
      if (!current || snapshotKey(clock()) !== day) throw unavailable();
      return current;
    } catch (error) {
      if (error.code !== 'market_updating') console.warn('CoinGecko snapshot refresh failed:',error.message);
      throw unavailable();
    }
  }
  return {ensure};
}

// A second cron adds the card hints (chain and category) to today's snapshot.
// It runs on its own so the extra CoinGecko lists can never delay or break the snapshot itself,
// and every 15 minutes, so a failed attempt is retried and a replaced snapshot gets its hints back.
// Returns {day, added}; day is null before the day's snapshot exists.
export async function enrichSnapshot(db, env, clock = () => new Date().toISOString(), fetchImpl = fetch) {
  const day = snapshotKey(clock());
  const row = await db.prepare('SELECT coins FROM snapshots WHERE day=?').bind(day).first();
  if (!row) return {day:null, added:false};
  const coins = JSON.parse(row.coins);
  if (coins.some(c => c.tag !== undefined)) return {day, added:false};
  const hints = await fetchHints({demoKey:env.COINGECKO_DEMO_API_KEY, proKey:env.COINGECKO_PRO_API_KEY, fetchImpl});
  if (!hints.size) throw new Error('CoinGecko hint lists unavailable');
  await db.prepare('UPDATE snapshots SET coins=? WHERE day=?').bind(JSON.stringify(withHints(coins,hints)),day).run();
  return {day, added:true};
}
