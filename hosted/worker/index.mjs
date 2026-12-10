import {ApiError, pagination} from '../../server/util.mjs';
import {authenticate, session, newChallenge, visit, logout, updateName, refreshNames} from './identity.mjs';
import {home, getGame, startGame, nextQuestion, answerGame, review, profile, leaderboard, history} from './game.mjs';
import {marketSource} from './markets.mjs';
import {cutover} from './cutover.mjs';
import {receiveMarketFeed} from './feed.mjs';
import {readBody} from './request.mjs';

const release = '0.5.1';
// The public origin is bound into every Sign In With Solana message, so it comes from config.
const originOf = (env, url) => (env.PUBLIC_ORIGIN || url.origin).replace(/\/$/,'');
const clock = () => new Date().toISOString();
const notFound = () => new ApiError(404,'not_found','Route not found.');
const json = (value, status = 200) => Response.json(value,{status,headers:{'cache-control':'no-store','x-content-type-options':'nosniff'}});
const primary = db => db.withSession ? db.withSession('first-primary') : db;
let lastRefresh = 0;

async function jsonBody(request) {
  const bytes = await readBody(request,16384);
  if (!bytes) throw new ApiError(413,'request_too_large','Request too large.');
  if (!bytes.length) return {};
  try {
    const value = JSON.parse(new TextDecoder().decode(bytes));
    if (value && typeof value === 'object' && !Array.isArray(value)) return value;
  } catch {}
  throw new ApiError(400,'invalid_json','Expected a JSON object.');
}

async function api(request, env, ctx, url, db) {
  const path = url.pathname;
  const parts = path.split('/').filter(Boolean);
  const method = request.method;
  const now = clock();
  if (method === 'GET' && (path === '/health' || path === '/v1/health')) {
    const row = await db.prepare('SELECT taken FROM snapshots ORDER BY taken DESC,day DESC LIMIT 1').first();
    return {ok:true,release,time:now,snapshotDay:row?.taken.slice(0,10) ?? null,snapshotAt:row?.taken ?? null};
  }
  if (parts[0] !== 'v1') throw notFound();
  if (path === '/v1/auth/challenge' && method === 'POST') return newChallenge(db,(await jsonBody(request)).address,now,originOf(env,url),'devnet');
  if (path === '/v1/auth/verify' && method === 'POST') return authenticate(db,await jsonBody(request),clock());

  const authorization = request.headers.get('x-cap-duel-session');
  const {address} = await session(db,authorization,now);
  if (path === '/v1/auth/logout' && method === 'POST') return logout(db,authorization);
  if (path === '/v1/visit' && method === 'POST') {
    await visit(db,address,now);
    if (Date.now() - lastRefresh > 60000) {
      lastRefresh = Date.now();
      ctx.waitUntil(refreshNames(primary(env.DB),now,env.SOLANA_RPC_URL).catch(() => console.warn('Seeker name refresh unavailable.')));
    }
    return home(db,address,now);
  }
  if (path === '/v1/me/name' && method === 'POST') {
    await updateName(db,address,(await jsonBody(request)).displayName,now,env.SOLANA_RPC_URL);
    return profile(db,address,clock());
  }
  if (path === '/v1/me' && method === 'GET') return home(db,address,now);
  if (path === '/v1/leaderboard' && method === 'GET') return leaderboard(db,address,url.searchParams.get('period') ?? 'week',now,pagination(url.searchParams));
  if (parts[1] === 'profiles' && method === 'GET') {
    if (parts.length === 3) return profile(db,parts[2],now);
    if (parts.length === 4 && parts[3] === 'games') return history(db,parts[2],address,now,pagination(url.searchParams));
  }
  if (parts[1] === 'games') {
    const [, , id, action] = parts;
    if (method === 'GET') {
      if (parts.length === 3) return getGame(db,id,address,now);
      if (parts.length === 4 && action === 'review') return review(db,id,address,now);
    }
    if (method === 'POST') {
      const body = await jsonBody(request);
      const at = clock();
      await visit(db,address,at);
      if (parts.length === 2) return startGame(db,marketSource(db,env,clock),address,body.requestId,clock);
      if (parts.length === 4 && action === 'answer') return answerGame(db,id,address,body,at);
      if (parts.length === 4 && action === 'next') return nextQuestion(db,id,address,body.index,at);
    }
  }
  throw notFound();
}

async function apk(request,env) {
  // Without an R2 bucket the APK lives in the GitHub release named by APK_URL.
  if (!env.BUCKET) {
    if (!env.APK_URL) throw notFound();
    return Response.redirect(env.APK_URL,302);
  }
  const bucket = env.BUCKET;
  const head = request.method === 'HEAD';
  const file = head ? await bucket.head('cap-duel.apk') : await bucket.get('cap-duel.apk');
  if (!file) throw notFound();
  return new Response(head ? null : file.body,{headers:{
    'content-type':'application/vnd.android.package-archive','content-length':String(file.size),
    etag:file.httpEtag,'content-disposition':'attachment; filename="cap-duel.apk"',
    'cache-control':'public,max-age=0,must-revalidate','x-content-type-options':'nosniff'
  }});
}

export default {
  async fetch(request,env,ctx) {
    try {
      const url = new URL(request.url);
      const read = request.method === 'GET' || request.method === 'HEAD';
      if (url.pathname === '/cap-duel.apk' && read) return await apk(request,env);
      if (url.pathname === '/' && read) return new Response(request.method === 'HEAD' ? null : installPage,{headers:{'content-type':'text/html; charset=utf-8'}});
      if (url.pathname === '/.well-known/assetlinks.json' && read) return json([{relation:['delegate_permission/common.handle_all_urls'],target:{namespace:'android_app',package_name:'com.cooper.seekermarketcap',sha256_cert_fingerprints:['42:B1:11:F7:36:3A:78:8A:DB:65:A0:13:20:6F:4E:53:57:75:69:81:83:E9:FB:39:7A:B8:D3:1D:E3:84:C3:53']}}]);
      const db = primary(env.DB);
      if (url.pathname === '/feeds/coingecko' && request.method === 'POST') return await receiveMarketFeed(request,env,db,clock);
      if (__CAP_DUEL_MAINTENANCE__ && url.pathname.startsWith('/_ops/')) return await cutover(request,env,db,url.pathname);
      return json(await api(request,env,ctx,url,db));
    } catch (error) {
      if (Number.isInteger(error.status) && error.status >= 400 && error.status < 600 && error.code) {
        return json({error:{code:error.code,message:error.message}},error.status);
      }
      console.error('Cap Duel request failed',error.name);
      return json({error:{code:'server_error',message:'Server error.'}},500);
    }
  },
  // Cron Trigger: take the UTC day's CoinGecko snapshot before the first game asks for it.
  async scheduled(event,env,ctx) {
    if (env.CAP_DUEL_FEED_TOKEN) return;
    ctx.waitUntil(marketSource(primary(env.DB),env,clock).ensure()
      .then(row => console.log('CoinGecko snapshot ready for',row.day))
      .catch(error => console.warn('Scheduled CoinGecko snapshot failed:',error.code ?? error.message)));
  }
};

const installPage = `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="theme-color" content="#100c1d"><title>Cap Duel for Seeker</title><style>*{box-sizing:border-box}body{margin:0;min-height:100svh;display:grid;align-items:center;background:radial-gradient(ellipse at 100% 5%,#392352,transparent 66%),#100c1d;color:#faf8ff;font:18px/1.5 system-ui,sans-serif}main{max-width:34rem;padding:2rem;margin:auto}h1{font-size:clamp(3rem,15vw,6rem);line-height:1;letter-spacing:-.06em;margin:0}p{color:#d9d1e5}a{display:inline-block;background:#c5ff74;color:#161a10;text-decoration:none;font-weight:750;padding:.8rem 1.3rem;border-radius:.85rem}small{display:block;margin-top:1rem;color:#bfb3ce}</style></head><body><main><h1>Cap Duel</h1><p>Two tokens. Which has the bigger market cap? Pick your winner across five rounds using CoinGecko market data.</p><a href="/cap-duel.apk" download>Download for Seeker</a><small>Android APK · v${release} · Data provided by <a style="all:unset;text-decoration:underline;cursor:pointer" href="https://www.coingecko.com/?utm_source=cap-duel&utm_medium=referral">CoinGecko</a></small></main></body></html>`;
