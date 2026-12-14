import { daysWithout, dealsMode, fetchHints, fetchSnapshotCoins, snapshotKey, strictSnapshot, unavailable, withHints } from '../../server/markets.mjs';

const keys = (env, fetchImpl) => ({demoKey:env.COINGECKO_DEMO_API_KEY, proKey:env.COINGECKO_PRO_API_KEY, fetchImpl});
// more: {strict, previousIds}, see fetchSnapshotCoins. The diagnostic asks for a whole pool.
const fetchCoins = (env, fetchImpl, more = {strict:true}) => fetchSnapshotCoins({...keys(env,fetchImpl), ...more});

export async function diagnostic(env, fetchImpl = fetch, db, clock = () => new Date().toISOString()) {
  try {
    const coins = await fetchCoins(env,fetchImpl);
    return {ok:true, coinCount:coins.length};
  } catch (error) {
    const httpStatus = /^CoinGecko HTTP (\d{3})$/.exec(error.message)?.[1];
    return {ok:false, upstreamStatus:httpStatus ? Number(httpStatus) : null};
  }
}

// After a failed attempt nobody asks CoinGecko again for this long: its limit is counted per minute, so the
// next attempt starts with a full allowance (the lease is 30 s only while an attempt is running).
export const RETRY_MS = 90_000;

// Each request owns its network operations. D1 serializes the refresh lease
// across isolates; a failed fetch expires so subsequent requests can retry.
// defer (ctx.waitUntil) lets a player's request return as soon as the snapshot is stored, while the card
// hints are fetched behind it; without it ensure() waits for them.
export function marketSource(db, env, clock = () => new Date().toISOString(), fetchImpl = fetch, defer = null) {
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
      const coins = await fetchCoins(env,fetchImpl,{strict:strictSnapshot(started), previousIds:async () => JSON.parse(
        (await db.prepare('SELECT coins FROM snapshots WHERE day<? ORDER BY day DESC LIMIT 1').bind(day).first())?.coins ?? '[]').map(c => c.id)});
      const taken = clock();
      // A request crossing midnight retries for the new UTC day.
      if (snapshotKey(taken) !== day) throw unavailable();
      const last = await db.prepare('SELECT day FROM snapshots WHERE day<? ORDER BY day DESC LIMIT 1').bind(day).first();
      await db.batch([
        db.prepare(`INSERT OR IGNORE INTO snapshots(day,taken,coins) SELECT ?,?,?
          FROM market_refresh WHERE day=? AND owner=?`).bind(day,taken,JSON.stringify(coins),day,owner),
        // The days since the last snapshot had no market and no Daily Duel: they do not break a streak.
        ...daysWithout(last?.day,day).map(missed => db.prepare('INSERT OR IGNORE INTO void_days(day) VALUES(?)').bind(missed)),
        db.prepare('DELETE FROM market_refresh WHERE day<=? AND (day<>? OR owner=?)').bind(day,day,owner),
      ]);
      const current = await row(day);
      if (!current || snapshotKey(clock()) !== day) throw unavailable();
      // The card hints follow at once: until 0.9.6 they waited for a cron up to 15 minutes later, and Meme only
      // (dealt from the tokens tagged Meme) answered "Updating market data" until then.
      const hinted = enrichSnapshot(db,env,clock,fetchImpl).catch(error => console.warn('Card hints failed:',error.message));
      if (defer) { defer(hinted); return current; }
      await hinted;
      return await row(day) ?? current;
    } catch (error) {
      if (error.code !== 'market_updating') console.warn('CoinGecko snapshot refresh failed:',error.message);
      await db.prepare('UPDATE market_refresh SET retry_after=? WHERE day=? AND owner=?')
        .bind(Date.parse(clock())+RETRY_MS,day,owner).run().catch(() => {});
      throw unavailable();
    }
  }
  /** Today's snapshot, or when the market cannot be read the latest one that deals this mode (not for the Daily Duel). */
  async function playable(kind) {
    try {
      const today = await ensure();
      if (dealsMode(today,kind)) return today;
    } catch (error) {
      if (error.code !== 'market_updating') throw error;
    }
    const {results} = await db.prepare('SELECT day,taken,coins FROM snapshots ORDER BY day DESC LIMIT 3').all();
    const found = results.find(r => dealsMode(r,kind));
    if (!found) throw unavailable();
    return found;
  }
  return {ensure, playable};
}

// The card hints (chain and category) of today's snapshot. They are asked for right after the snapshot is
// stored and, while a CoinGecko list is still missing, again by the 15-minute cron: after 15 minutes, then
// 30, an hour, each wait twice the last. That is seven attempts in a day at most (CoinGecko's free key allows
// 10,000 calls a month and one attempt is 13).
// What loaded is shown at once; the hints are whole when every list has loaded, and then hint_refresh has no row.
// Until then the row keeps the lists that did load, so a later attempt asks only for the rest and adds to them.
export const HINT_RETRY_MS = 15 * 60_000;
// Returns {day, added, complete}; day is null before the day's snapshot exists.
export async function enrichSnapshot(db, env, clock = () => new Date().toISOString(), fetchImpl = fetch) {
  const now = Date.parse(clock()), day = snapshotKey(clock());
  const [row, state] = await Promise.all([db.prepare('SELECT coins FROM snapshots WHERE day=?').bind(day).first(),
    db.prepare('SELECT tries,loaded,retry_after,lists FROM hint_refresh WHERE day=?').bind(day).first()]);
  if (!row) return {day:null, added:false};
  const coins = JSON.parse(row.coins);
  // No row in hint_refresh and hints on the cards: every list loaded.
  if (!state && coins.some(c => c.tag !== undefined)) return {day, added:false, complete:true};
  if (state && state.retry_after > now) return {day, added:false, complete:false};
  const {hints, lists, loaded, total} = await fetchHints(keys(env,fetchImpl), state?.lists ? JSON.parse(state.lists) : []);
  const tries = (state?.tries ?? 0) + 1, added = loaded > (state?.loaded ?? 0);
  // Only the pool's tokens are kept from each list: nothing else can get a hint.
  const pool = new Set(coins.map(c => c.id));
  const kept = JSON.stringify(lists.map(list => list && list.filter(id => pool.has(id))));
  await db.batch([
    ...(added ? [db.prepare('UPDATE snapshots SET coins=? WHERE day=?').bind(JSON.stringify(withHints(coins,hints)),day)] : []),
    loaded === total ? db.prepare('DELETE FROM hint_refresh WHERE day<=?').bind(day)
      : db.prepare(`INSERT INTO hint_refresh(day,tries,loaded,retry_after,lists) VALUES(?,?,?,?,?) ON CONFLICT(day) DO UPDATE
          SET tries=excluded.tries, retry_after=excluded.retry_after,
            lists=CASE WHEN excluded.loaded>=loaded THEN excluded.lists ELSE lists END, loaded=max(loaded,excluded.loaded)`)
        .bind(day,tries,loaded,now + HINT_RETRY_MS * 2 ** (tries - 1) - 60_000,kept),
    db.prepare('DELETE FROM hint_refresh WHERE day<?').bind(day),
  ]);
  if (!loaded) throw new Error('CoinGecko hint lists unavailable');
  return {day, added, complete:loaded === total};
}

// The 15-minute cron: take today's snapshot if there is none yet (a failed attempt used to be repeated only
// when a player asked for a game), otherwise finish its card hints.
export async function keepMarket(db, env, clock = () => new Date().toISOString(), fetchImpl = fetch) {
  const day = snapshotKey(clock());
  if (await db.prepare('SELECT 1 FROM snapshots WHERE day=?').bind(day).first()) return enrichSnapshot(db,env,clock,fetchImpl);
  await marketSource(db,env,clock,fetchImpl).ensure();
  return {day, taken:true};
}
