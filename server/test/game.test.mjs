import assert from 'node:assert/strict';
import test from 'node:test';
import { generateKeyPairSync, sign, randomUUID } from 'node:crypto';
import { once } from 'node:events';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { api } from '../app.mjs';
import { openDB } from '../database.mjs';
import { makePairs, marketData } from '../markets.mjs';
import { messageFor } from '../auth.mjs';

const ids=['solana','jupiter-exchange-solana','jito-governance-token','bonk','pyth-network','raydium','helium','render-token'];
const marketsResponse=ids.map((id,i)=>({id,name:'Token '+i,symbol:'t'+i,image:null,market_cap:(i+1)*1234567}));
const caps=new Map(marketsResponse.map(r=>[r.id,r.market_cap]));

function keypair() {
  const {publicKey,privateKey}=generateKeyPairSync('ed25519');
  const raw=publicKey.export({format:'der',type:'spki'}).subarray(-32);
  const alphabet='123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz';
  let n=BigInt('0x'+raw.toString('hex'));
  let address='';
  while (n) { address=alphabet[Number(n%58n)]+address; n/=58n; }
  for (const b of raw) { if (b!==0) break; address='1'+address; }
  return {address,privateKey};
}

async function setup(t) {
  let now='2026-12-05T12:00:00.000Z';
  let available=true, calls=0;
  const dir=mkdtempSync(join(tmpdir(),'cap-game-'));
  const file=join(dir,'test.sqlite');
  let db, server, origin;
  const clock=()=>now;
  async function open() {
    db=openDB(file);
    const markets=marketData(db,{clock, fetchImpl:async ()=>{
      calls++;
      return Response.json(available?marketsResponse:[],{status:available?200:503});
    }});
    server=api({db,markets,clock,origin:'https://cap.example',chain:'devnet'});
    server.listen(0,'127.0.0.1');
    await once(server,'listening');
    origin='http://127.0.0.1:'+server.address().port;
  }
  async function close() {
    await new Promise(resolve=>server.close(resolve));
    db.close();
  }
  await open();
  t.after(async()=>{ await close(); rmSync(dir,{recursive:true,force:true}); });
  async function request(path,token,body,method=body===undefined?'GET':'POST',expected=200) {
    const res=await fetch(origin+'/v1'+path,{method,headers:{'content-type':'application/json',...(token?{authorization:'Bearer '+token}:{})},
      ...(body===undefined?{}:{body:JSON.stringify(body)})});
    const out=await res.json();
    assert.equal(res.status,expected,JSON.stringify(out));
    return out;
  }
  async function auth(key=keypair(),named=false) {
    const challenge=await request('/auth/challenge',null,named?{address:key.address}:{});
    const bytes=Buffer.from(messageFor(challenge.signInInput,key.address));
    if (named) assert.equal(challenge.message,bytes.toString());
    const body={address:key.address,challengeId:challenge.challengeId,signature:sign(null,bytes,key.privateKey).toString('base64'),signedMessage:bytes.toString('base64')};
    return {...await request('/auth/verify',null,body),key,body};
  }
  const start=(token,id=randomUUID())=>request('/games',token,{requestId:id});
  const answer=(g,token,correct=true)=>{
    const {left,right}=g.question;
    const id=(caps.get(left.id)>caps.get(right.id))===correct?left.id:right.id;
    return request('/games/'+g.id+'/answer',token,{index:g.index,tokenId:id});
  };
  const next=(g,token)=>request('/games/'+g.id+'/next',token,{index:g.index});
  async function complete(token,score){
    let g=await start(token);
    for(let i=1;i<=5;i++){
      g=await answer(g,token,i<=score);
      if(i<5) g=await next(g,token);
    }
    return g;
  }
  return {request,auth,start,answer,next,complete,at:v=>{now=v;},offline:()=>{available=false;},
    calls:()=>calls,restart:async()=>{await close();await open();}};
}

test('real Ed25519 SIWS, one-time challenge, alteration rejected, logout and expiry',async t=>{
  const s=await setup(t), {token,address,key,body}=await s.auth(undefined,true);
  assert.equal((await s.request('/me',token)).profile.address,address);
  await s.request('/auth/verify',null,body,'POST',401);
  const challenge=await s.request('/auth/challenge',null,{address});
  const bytes=Buffer.from(challenge.message+'!');
  await s.request('/auth/verify',null,{...body,challengeId:challenge.challengeId,signedMessage:bytes.toString('base64'),signature:sign(null,bytes,key.privateKey).toString('base64')},'POST',401);
  await s.request('/auth/logout',token,{});
  await s.request('/me',token,undefined,'GET',401);
  s.at('2026-12-06T12:00:00.000Z');
  await s.request('/auth/verify',null,{...body,challengeId:challenge.challengeId},'POST',401);
  const renewed=await s.auth(key);
  s.at('2027-02-01T00:00:00.000Z');
  await s.request('/me',renewed.token,undefined,'GET',401);
});

test('persistent idempotent five-question cycle, summaries, private reviews and worldwide ranks',async t=>{
  const s=await setup(t), a=await s.auth(), b=await s.auth(), c=await s.auth();
  const id=randomUUID();
  const [first,repeated]=await Promise.all([s.start(a.token,id),s.start(a.token,id)]);
  assert.equal(first.id,repeated.id);
  assert.equal(first.phase,'question');
  assert.equal(first.answers.length,0);
  assert.deepEqual(Object.keys(first.question.left).sort(),['id','image','name','symbol']);
  assert.equal((await s.request('/profiles/'+a.address+'/games',b.token)).total,0);
  let g=await s.answer(first,a.token,true);
  assert.equal(g.phase,'reveal');
  const a2=await s.auth(a.key);
  await s.restart();
  assert.equal((await s.request('/me',a2.token)).activeGame.answers[0].selectedId,g.answers[0].selectedId);
  g=await s.next(g,a2.token);
  assert.equal((await s.request('/games/'+g.id+'/next',a.token,{index:1})).index,2);
  for(let i=2;i<=5;i++){
    g=await s.answer(g,a.token,true);
    if(i<5) g=await s.next(g,a.token);
  }
  assert.equal(g.phase,'reveal');
  assert.equal(g.status,'completed');
  assert.equal((await s.request('/me',a.token)).activeGame.index,5);
  const fifth=g.answers[4];
  const retry=await s.request('/games/'+g.id+'/answer',a.token,{index:5,tokenId:fifth.left.id===fifth.selectedId?fifth.right.id:fifth.left.id});
  assert.deepEqual(retry.answers,g.answers);
  assert.equal((await s.request('/games/'+g.id+'/review',a.token)).answers.length,5);
  assert.equal((await s.request('/profiles/'+a.address+'/games',b.token)).games[0].canReview,false);
  await s.request('/games/'+g.id+'/review',b.token,undefined,'GET',403);
  await s.request('/games/'+g.id,b.token,undefined,'GET',404);
  assert.equal((await s.next(g,a.token)).phase,'result');
  assert.equal((await s.request('/me',a.token)).activeGame,null);
  assert.equal((await s.start(a.token,id)).id,g.id);
  const zero=await s.complete(a.token,0);
  await s.next(zero,a.token);
  const pa=await s.request('/profiles/'+a.address,a.token);
  assert.equal(pa.games,2);
  assert.equal(pa.perfectGames,1);
  assert.equal(pa.accuracy,50);
  await s.complete(b.token,5);
  await s.complete(c.token,0);
  assert.equal((await s.request('/games/'+g.id+'/review',b.token)).score,5);
  const page=await s.request('/leaderboard?period=all&limit=2',c.token);
  assert.deepEqual(page.rows.map(r=>r.rank),[1,1]);
  assert.equal(page.own.rank,3);
  assert.equal(page.nextOffset,2);
  assert.equal((await s.request('/leaderboard?offset=2',a.token)).rows[0].address,c.address);
  assert.equal((await s.request('/profiles/'+a.address+'/games',a.token)).total,2);
  assert.equal(s.calls(),1);
});

test('day-boundary snapshot, weekly scoring, login streak reset, data outage and previous-day review access',async t=>{
  const s=await setup(t);
  const a=await s.auth(), b=await s.auth();
  s.at('2026-12-06T23:58:00.000Z'); // Sunday
  let g=await s.start(a.token);
  for(let i=1;i<5;i++){g=await s.answer(g,a.token,true);g=await s.next(g,a.token);}
  const finishedBefore=await s.complete(b.token,2);
  s.at('2026-12-07T00:01:00.000Z'); // Monday
  s.offline();
  g=await s.answer(g,a.token,true);
  assert.equal(g.snapshotAt.slice(0,10),'2026-12-06');
  assert.equal(g.weekly.points,5);
  await s.next(g,a.token);
  assert.equal((await s.request('/visit',a.token,{})).profile.currentStreak,3);
  const w=await s.request('/leaderboard?period=week',b.token);
  assert.equal(w.own.rank,null);
  assert.equal(w.rows.length,1);
  assert.equal((await s.request('/games/'+finishedBefore.id+'/review',a.token)).score,2);
  const noMarket=await s.request('/games',a.token,{requestId:'new-day'},'POST',503);
  assert.equal(noMarket.error.code,'market_updating');
  assert.equal((await s.request('/profiles/'+a.address+'/games',a.token)).total,1);
  s.at('2026-12-09T08:00:00.000Z');
  assert.equal((await s.request('/profiles/'+a.address,b.token)).currentStreak,0);
  const reopened=await s.request('/visit',a.token,{});
  assert.equal(reopened.profile.currentStreak,1);
  assert.equal(reopened.profile.bestStreak,3);
});

test('five distinct pairs, actual champion rotation, compact-value tie exclusion',()=>{
  const coins=[...caps].map(([id,cap])=>({id,cap}));
  for(let i=0;i<100;i++){
    const pairs=makePairs(coins);
    assert.equal(new Set(pairs.map(pair=>[...pair].sort().join(','))).size,5);
    let previous=null,streak=0,last=null;
    for(const pair of pairs) {
      if(previous) assert.ok(pair.includes(previous));
      else if(last) assert.ok(pair.every(id=>!last.includes(id)));
      const winner=caps.get(pair[0])>caps.get(pair[1])?pair[0]:pair[1];
      streak=previous===winner?streak+1:1;
      previous=streak===2?null:winner;
      last=pair;
    }
  }
  assert.equal(makePairs(coins.map((c,i)=>({...c,cap:1e9+i}))),null);
});
