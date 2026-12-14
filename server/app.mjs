import { createServer } from 'node:http';
import { nameService } from './names.mjs';
import { ApiError, pagination } from './util.mjs';
import { newChallenge, authenticate, session, visit } from './auth.mjs';
import { demo, home, getGame, startGame, nextQuestion, answerGame, review, profile, leaderboard, history } from './game.mjs';

async function jsonBody(req) {
  const chunks=[];
  let length=0;
  for await (const chunk of req) {
    length+=chunk.length;
    if (length>16384) throw new ApiError(413,'request_too_large','Request too large.');
    chunks.push(chunk);
  }
  if (!chunks.length) return {};
  try {
    const value=JSON.parse(Buffer.concat(chunks).toString());
    if (value && !Array.isArray(value) && typeof value==='object') return value;
  } catch {}
  throw new ApiError(400,'invalid_json','Expected a JSON object.');
}

export function api({db,markets,origin,chain='devnet',clock=()=>new Date().toISOString(),names=nameService(db,clock)}) {
  async function handle(req,res) {
    const url=new URL(req.url,'http://localhost');
    const parts=url.pathname.split('/').filter(Boolean);
    const path=parts.join('/');
    const method=req.method;
    const now=clock();
    if ((path==='health'||path==='v1/health') && method==='GET') {
      const snapshot=db.prepare('SELECT substr(taken,1,10) AS day,taken FROM snapshots ORDER BY taken DESC,day DESC LIMIT 1').get();
      return {ok:true,time:now,snapshotDay:snapshot?.day??null,snapshotAt:snapshot?.taken??null};
    }
    if (parts[0]!=='v1') throw new ApiError(404,'not_found','Route not found.');
    // The trial duel is played before signing in.
    if (path==='v1/demo' && method==='GET') return demo(db);
    if (path==='v1/auth/challenge' && method==='POST') return newChallenge(db,(await jsonBody(req)).address,now,origin,chain);
    if (path==='v1/auth/verify' && method==='POST') return authenticate(db,await jsonBody(req),clock());
    const auth=session(db,req.headers.authorization,now);
    const address=auth.address;
    if (path==='v1/auth/logout' && method==='POST') {
      db.prepare('DELETE FROM sessions WHERE digest=?').run(auth.digest);
      return {ok:true};
    }
    if (path==='v1/visit' && method==='POST') {
      visit(db,address,now);
      return home(db,address,now);
    }
    if (path==='v1/me/name' && method==='POST') {
      const body=await jsonBody(req);
      await names.update(address,body.displayName);
      return profile(db,address,clock());
    }
    if (path==='v1/me' && method==='GET') return home(db,address,now);
    if (path==='v1/leaderboard' && method==='GET') {
      return leaderboard(db,address,url.searchParams.get('period')??'week',now,pagination(url.searchParams),url.searchParams.get('genesis')==='1');
    }
    if (parts[1]==='profiles' && method==='GET') {
      if (parts.length===3) return profile(db,parts[2],now);
      if (parts.length===4 && parts[3]==='games') return history(db,parts[2],address,now,pagination(url.searchParams));
    }
    if (parts[1]==='games') {
      if (parts.length===3 && method==='GET') return getGame(db,parts[2],address,now);
      if (parts.length===4 && parts[3]==='review' && method==='GET') return review(db,parts[2],address,now);
      if (method==='POST') {
        const body=await jsonBody(req);
        const actionAt=clock();
        visit(db,address,actionAt);
        if (parts.length===2) return startGame(db,markets,address,body.requestId,clock,body.mode,body.kind);
        if (parts.length===4 && parts[3]==='answer') return answerGame(db,parts[2],address,body,actionAt);
        if (parts.length===4 && parts[3]==='next') return nextQuestion(db,parts[2],address,body.index,actionAt);
      }
    }
    throw new ApiError(404,'not_found','Route not found.');
  }
  return createServer({headersTimeout:10000,requestTimeout:15000},async (req,res)=>{
    let status=200;
    let payload;
    try {
      payload=await handle(req,res);
    } catch (e) {
      if (!(e instanceof ApiError)) console.error('Request failed:',e.message);
      status=e instanceof ApiError ? e.status : 500;
      payload={error:{code:e instanceof ApiError?e.code:'server_error',message:e instanceof ApiError?e.message:'Server error.'}};
    }
    res.writeHead(status,{'content-type':'application/json; charset=utf-8','cache-control':'no-store','x-content-type-options':'nosniff'});
    res.end(JSON.stringify(payload));
  });
}
