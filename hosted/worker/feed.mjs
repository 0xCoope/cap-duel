import { normalizeSnapshotCoins, snapshotKey } from '../../server/markets.mjs';
import { dayOf } from '../../server/util.mjs';
import { matchesToken, readBody } from './request.mjs';

const tokenFormat = /^[0-9a-f]{64}$/i;
const timestampFormat = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/;
const reply = (status, value) => Response.json(value,{status,headers:{'cache-control':'no-store'}});

function currentTimestamp(taken, now) {
  if (typeof taken !== 'string' || !timestampFormat.test(taken) || dayOf(taken) !== dayOf(now)) return false;
  const time = Date.parse(taken);
  return Number.isFinite(time) && new Date(time).toISOString() === taken && time <= Date.parse(now) + 60000;
}

export async function receiveMarketFeed(request, env, db, clock = () => new Date().toISOString()) {
  const candidate = request.headers.get('x-cap-duel-feed');
  const expected = env.CAP_DUEL_FEED_TOKEN;
  if (request.method !== 'POST' || !tokenFormat.test(expected ?? '') || !tokenFormat.test(candidate ?? '') ||
      !await matchesToken(candidate,expected,'Cap Duel daily CoinGecko feed')) return reply(404,{error:'not_found'});

  const raw = await readBody(request,1024*1024);
  if (!raw) return reply(413,{error:'feed_too_large'});
  let taken, coins;
  try {
    const data = JSON.parse(new TextDecoder().decode(raw));
    taken = data.taken;
    if (!currentTimestamp(taken,clock())) return reply(400,{error:'invalid_feed_time'});
    if (!Array.isArray(data.ranked) || data.ranked.length !== 100 ||
        !Array.isArray(data.solana) || data.solana.length < 1 || data.solana.length > 29) {
      return reply(400,{error:'invalid_market_lists'});
    }
    coins = normalizeSnapshotCoins(data.ranked,data.solana,{requireComplete:true});
  } catch {
    return reply(400,{error:'invalid_market_feed'});
  }
  if (!currentTimestamp(taken,clock())) return reply(400,{error:'invalid_feed_time'});
  const result = await db.prepare('INSERT OR IGNORE INTO snapshots(day,taken,coins) VALUES(?,?,?)')
    .bind(snapshotKey(taken),taken,JSON.stringify(coins)).run();
  return reply(200,{ok:true,day:dayOf(taken),coinCount:coins.length,inserted:result.meta.changes === 1});
}
