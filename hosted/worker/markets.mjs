import { fetchSnapshotCoins, snapshotKey, unavailable } from '../../server/markets.mjs';

function fetchCoins(env, fetchImpl) {
  return fetchSnapshotCoins({
    demoKey:env.COINGECKO_DEMO_API_KEY, proKey:env.COINGECKO_PRO_API_KEY, fetchImpl,
  });
}

export async function diagnostic(env, fetchImpl = fetch, db, clock = () => new Date().toISOString()) {
  if (env.CAP_DUEL_FEED_TOKEN) {
    const snapshot = await db.prepare('SELECT json_array_length(coins) AS coinCount FROM snapshots WHERE day=?')
      .bind(snapshotKey(clock())).first();
    return snapshot ? {ok:true,coinCount:snapshot.coinCount} : {ok:false,upstreamStatus:null};
  }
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
    if (env.CAP_DUEL_FEED_TOKEN) throw unavailable();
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
