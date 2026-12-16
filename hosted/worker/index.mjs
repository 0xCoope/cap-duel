import {landingPage,privacyPage,termsPage,iconResponse,pageShell} from './site.mjs';
import {OG_JPG} from './og.mjs';
import {SHOTS} from './shots.mjs';
import {ApiError, pagination} from '../../server/util.mjs';
import {authenticate, session, newChallenge, visit, logout, updateName, refreshNames, refreshGenesis, lookup} from './identity.mjs';
import {limitedLookup, tidyLimits} from './limits.mjs';
import {closeStaleDailies, demo, home, getGame, startGame, nextQuestion, answerGame, review, profile, ownProfile, leaderboard, history, tidyRequests} from './game.mjs';
import {keepMarket, marketSource} from './markets.mjs';
import {cutover} from './cutover.mjs';
import {challengePage, challengeView, createChallenge, declineChallenge, friendFor, inbox, inviteFriend, myChallenges} from './challenges.mjs';
import {gathered} from './gather.mjs';
import {readBody} from './request.mjs';
import {cardImage, CARD_MAX_BYTES, sharePage, shareGame, tidyCards} from './shares.mjs';
import {enrich, setAvatar} from './avatars.mjs';

const release = '0.9.6';
const HINTS_CRON = '*/15 * * * *';
const NAMES_CRON = '2-59/5 * * * *';
// The public origin is bound into every Sign In With Solana message, so it comes from config.
const originOf = (env, url) => (env.PUBLIC_ORIGIN || url.origin).replace(/\/$/,'');
const clock = () => new Date().toISOString();
const notFound = () => new ApiError(404,'not_found','Route not found.');
const json = (value, status = 200) => Response.json(value,{status,headers:{'cache-control':'no-store','x-content-type-options':'nosniff'}});
// Pages carry no scripts and load nothing from other sites; the policy keeps it that way if a name or a
// picture ever slipped past the escaping, and stops the pages from being framed.
const PAGE_HEADERS = {'content-type':'text/html; charset=utf-8','x-content-type-options':'nosniff',
  'referrer-policy':'strict-origin-when-cross-origin',
  'content-security-policy':"default-src 'none'; img-src 'self' data:; style-src 'unsafe-inline'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'"};
const html = (request, body, cache, status = 200) => new Response(request.method === 'HEAD' ? null : body,
  {status, headers:{...PAGE_HEADERS, 'cache-control':cache}});
const primary = db => db.withSession ? db.withSession('first-primary') : db;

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
    const row = await db.prepare('SELECT taken FROM snapshots ORDER BY day DESC LIMIT 1').first();
    return {ok:true,release,time:now,snapshotDay:row?.taken.slice(0,10) ?? null,snapshotAt:row?.taken ?? null};
  }
  if (parts[0] !== 'v1') throw notFound();
  // The trial duel is played before signing in.
  if (path === '/v1/demo' && method === 'GET') return demo(db);
  if (path === '/v1/auth/challenge' && method === 'POST') return newChallenge(db,(await jsonBody(request)).address,now,originOf(env,url),'devnet');
  if (path === '/v1/auth/verify' && method === 'POST') return authenticate(db,await jsonBody(request),clock(),originOf(env,url),'devnet');

  const authorization = request.headers.get('x-cap-duel-session');
  const {address} = await session(db,authorization,now);
  if (path === '/v1/auth/logout' && method === 'POST') return logout(db,authorization);
  if (path === '/v1/visit' && method === 'POST') {
    await visit(db,address,now);
    return home(gathered(db),address,now);
  }
  if (path === '/v1/me/name' && method === 'POST') {
    await updateName(db,address,(await jsonBody(request)).displayName,now,env.SOLANA_RPC_URL,limitedLookup(db,address,now,lookup));
    return ownProfile(db,address,clock());
  }
  if (path === '/v1/me/avatar' && method === 'POST') {
    await setAvatar(db,address,await jsonBody(request),async () => (await profile(db,address,now)).badges);
    return ownProfile(db,address,clock());
  }
  if (path === '/v1/me' && method === 'GET') return home(gathered(db),address,now);
  if (path === '/v1/inbox' && method === 'GET') return inbox(db,address,now,url.searchParams.get('rivals') === '1');
  if (path === '/v1/friends/find' && method === 'POST') return friendFor(db,address,await jsonBody(request),now,env.SOLANA_RPC_URL,limitedLookup(db,address,now,lookup));
  if (path === '/v1/leaderboard' && method === 'GET') {
    return leaderboard(db,address,url.searchParams.get('period') ?? 'week',now,pagination(url.searchParams),url.searchParams.get('genesis') === '1');
  }
  if (parts[1] === 'challenges' && method === 'GET') {
    if (parts.length === 2) return myChallenges(db,address,now,originOf(env,url));
    if (parts.length === 3) return challengeView(db,parts[2],address,now,originOf(env,url));
  }
  if (parts[1] === 'challenges' && method === 'POST' && parts.length === 4 && parts[3] === 'decline') {
    return declineChallenge(db,parts[2],address,clock());
  }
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
    if (method === 'POST' && parts.length === 4 && action === 'share') {
      // Carries the preview picture, so it may be bigger than other requests.
      const bytes = await readBody(request,Math.ceil(CARD_MAX_BYTES*4/3)+1024);
      if (bytes === null) throw new ApiError(413,'too_large','The preview picture is too big.');
      let body;
      try { body = bytes.length ? JSON.parse(new TextDecoder().decode(bytes)) : {}; }
      catch { throw new ApiError(400,'invalid_json','Invalid JSON.'); }
      return shareGame(db,id,address,body,clock(),originOf(env,url));
    }
    if (method === 'POST') {
      const body = await jsonBody(request);
      const at = clock();
      await visit(db,address,at);
      if (parts.length === 2) return startGame(db,marketSource(db,env,clock,fetch,work => ctx.waitUntil(work)),address,body.requestId,clock,body.mode,body.kind,body.challenge);
      if (parts.length === 4 && action === 'challenge') {
        // {to:"name.skr"} or {toAddress} sends it to a friend; an empty body only makes the link.
        if (body.to != null || body.toAddress != null) return inviteFriend(db,id,address,body,at,originOf(env,url),env.SOLANA_RPC_URL,limitedLookup(db,address,at,lookup));
        return createChallenge(db,id,address,at,originOf(env,url));
      }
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
      if (read && (url.pathname === '/icon.png' || url.pathname === '/favicon.ico')) return iconResponse(request.method === 'HEAD');
      // /privacy/ is the same page as /privacy: a link with a trailing slash used to get the API's JSON 404.
      const sitePage = read && sitePages[url.pathname.length > 1 ? url.pathname.replace(/\/+$/,'') : url.pathname];
      if (sitePage) return html(request, sitePage(originOf(env,url)), 'public, max-age=300');
      if (url.pathname === '/.well-known/assetlinks.json' && read) return json(appLinks);
      const card = read && url.pathname.match(/^\/([cs])\/([^/]+)\/card\.jpg$/);
      if (card) {
        const image = await cardImage(primary(env.DB),card[1],card[2]);
        if (!image) throw notFound();
        return new Response(request.method === 'HEAD' ? null : image,{headers:{'content-type':'image/jpeg',
          'cache-control':'public, max-age=3600','x-content-type-options':'nosniff'}});
      }
      const shot = read && url.pathname.match(/^\/shots\/(question|reveal|result)\.webp$/);
      if (shot) return new Response(request.method === 'HEAD' ? null : Uint8Array.from(atob(SHOTS[shot[1]]), c => c.charCodeAt(0)),
        {headers:{'content-type':'image/webp','cache-control':'public, max-age=86400'}});
      if (read && url.pathname === '/og.jpg') return new Response(request.method === 'HEAD' ? null : Uint8Array.from(atob(OG_JPG), c => c.charCodeAt(0)),
        {headers:{'content-type':'image/jpeg','cache-control':'public, max-age=86400'}});
      if (read && /^\/s\/[^/]+$/.test(url.pathname)) {
        const page = await sharePage(primary(env.DB),url.pathname.slice(3),clock(),release,originOf(env,url));
        return html(request, page.html, 'no-store', page.status);
      }
      if (read && /^\/c\/[^/]+$/.test(url.pathname)) {
        const page = await challengePage(primary(env.DB),url.pathname.slice(3),clock(),release,originOf(env,url));
        return html(request, page.html, 'no-store', page.status);
      }
      // A person who mistypes an address gets a page, not the API's JSON. API clients ask under /v1/ (and /health).
      if (read && !/^\/(v1|_ops)(\/|$)|^\/health$/.test(url.pathname)) {
        return html(request, pageShell('Cap Duel — page not found', `<h1>Page not found</h1>
<p class="lead">There is nothing at this address.</p><a class="btn" href="/">Cap Duel home</a>`, 'Cap Duel'), 'no-store', 404);
      }
      const db = primary(env.DB);
      if (__CAP_DUEL_MAINTENANCE__ && url.pathname.startsWith('/_ops/')) return await cutover(request,env,db,url.pathname);
      const answer = await api(request,env,ctx,url,db);
      // Sign-in answers have no players to draw, and asking to sign in must not cost a query: anyone can ask.
      if (url.pathname.startsWith('/v1/auth/')) return json(answer);
      return json(await enrich(db,answer,{client:Number(request.headers.get('x-cap-duel-client')) || 0}));
    } catch (error) {
      if (Number.isInteger(error.status) && error.status >= 400 && error.status < 600 && error.code) {
        return json({error:{code:error.code,message:error.message}},error.status);
      }
      console.error('Cap Duel request failed',error.name);
      return json({error:{code:'server_error',message:'Server error.'}},500);
    }
  },
  // Cron Trigger: take the UTC day's CoinGecko snapshot before the first game asks for it.
  // The second cron (every 15 minutes) takes it if it is still missing and finishes its card hints (keepMarket).
  // The third (every five minutes, between the others) looks at .skr names again (refreshNames) and asks about
  // one player's Seeker Genesis Token (refreshGenesis), so that opening the app never waits on mainnet.
  async scheduled(event,env,ctx) {
    if (event.cron === NAMES_CRON) {
      ctx.waitUntil(refreshNames(primary(env.DB),clock(),env.SOLANA_RPC_URL).catch(() => console.warn('Seeker name refresh unavailable.')));
      ctx.waitUntil(refreshGenesis(primary(env.DB),Date.parse(clock()),env.SOLANA_RPC_URL).catch(() => console.warn('Seeker Genesis refresh failed.')));
      return;
    }
    if (event.cron === HINTS_CRON) {
      // The hour after the Daily Duel's deadline (01:00 UTC): close the duels left unfinished.
      if (new Date(clock()).getUTCHours() === 1) {
        ctx.waitUntil(closeStaleDailies(primary(env.DB),clock())
          .then(closed => { if (closed) console.log('Daily Duels closed at the deadline:',closed); })
          .catch(error => console.warn('Closing Daily Duels failed:',error.code ?? error.message)));
      }
      ctx.waitUntil(keepMarket(primary(env.DB),env,clock)
        .then(({day, added, taken}) => { if (added || taken) console.log(taken ? 'CoinGecko snapshot taken for' : 'Card hints added for',day); })
        .catch(error => console.warn('Market upkeep failed:',error.code ?? error.message)));
      return;
    }
    ctx.waitUntil(marketSource(primary(env.DB),env,clock).ensure()
      .then(row => console.log('CoinGecko snapshot ready for',row.day))
      .catch(error => console.warn('Scheduled CoinGecko snapshot failed:',error.code ?? error.message)));
    // Once a day: what nothing needs any longer (see each function).
    ctx.waitUntil(Promise.all([tidyLimits(primary(env.DB),clock()), tidyCards(primary(env.DB),clock()), tidyRequests(primary(env.DB),clock())])
      .catch(error => console.warn('Daily tidy-up failed:',error.code ?? error.message)));
  }
};

// Wallets verify the app against this list. com.cooper.capduel is the store build (store key);
// the old beta package stays listed for copies installed before the rename.
const appLinks = [
  {relation:['delegate_permission/common.handle_all_urls'],target:{namespace:'android_app',package_name:'com.cooper.capduel',sha256_cert_fingerprints:['31:6A:25:76:00:88:47:AC:F3:BA:ED:A6:3A:C8:34:3C:82:0D:9C:C7:57:AD:05:C7:9F:BF:67:54:DD:25:7D:C5']}},
  {relation:['delegate_permission/common.handle_all_urls'],target:{namespace:'android_app',package_name:'com.cooper.seekermarketcap',sha256_cert_fingerprints:['42:B1:11:F7:36:3A:78:8A:DB:65:A0:13:20:6F:4E:53:57:75:69:81:83:E9:FB:39:7A:B8:D3:1D:E3:84:C3:53']}}
];
const sitePages = {'/':origin => landingPage(release,origin),'/privacy':() => privacyPage,'/terms':() => termsPage};
