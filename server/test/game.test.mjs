import assert from 'node:assert/strict';
import test from 'node:test';
import { generateKeyPairSync, sign, randomUUID } from 'node:crypto';
import { once } from 'node:events';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { api } from '../app.mjs';
import { openDB } from '../database.mjs';
import { chainLists, excludedCategories, makePairs, marketData, tagLists } from '../markets.mjs';
import { messageFor } from '../auth.mjs';

const ids=['solana','jupiter-exchange-solana','jito-governance-token','bonk','pyth-network','raydium','helium','render-token',
  'dogwifcoin','orca','tensor','kamino'];
const mirrors=excludedCategories;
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
    const markets=marketData(db,{clock, fetchImpl:async url=>{
      calls++;
      if (!available) return Response.json([],{status:503});
      return Response.json(mirrors.includes(url.searchParams.get('category'))?[]:marketsResponse);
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
  const start=(token,id=randomUUID(),mode)=>request('/games',token,{requestId:id,...(mode?{mode}:{})});
  const answer=(g,token,correct=true)=>{
    const {left,right}=g.question;
    const id=(caps.get(left.id)>caps.get(right.id))===correct?left.id:right.id;
    return request('/games/'+g.id+'/answer',token,{index:g.index,tokenId:id});
  };
  const next=(g,token)=>request('/games/'+g.id+'/next',token,{index:g.index});
  async function complete(token,score,mode){
    let g=await start(token,randomUUID(),mode);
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
  assert.deepEqual(Object.keys(first.question.left).sort(),['chain','id','image','name','symbol','tag']);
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
  const history=await s.request('/profiles/'+a.address+'/games',a.token);
  assert.equal(history.total,2);
  assert.deepEqual(history.games.map(x=>x.marks),[[false,false,false,false,false],[true,true,true,true,true]]);
  const me=await s.request('/me',a.token);
  assert.equal(me.daily.players,0);
  assert.equal(s.calls(),5+excludedCategories.length+chainLists.length+tagLists.length);
});

test('day-boundary snapshot, weekly scoring, visits without a streak, data outage and previous-day review access',async t=>{
  const s=await setup(t);
  const a=await s.auth(), b=await s.auth();
  s.at('2026-12-06T23:58:00.000Z'); // Sunday
  let g=await s.start(a.token);
  for(let i=1;i<5;i++){
    g=await s.answer(g,a.token,true);
    if(i===4) s.at('2026-12-06T23:59:55.000Z');
    g=await s.next(g,a.token);
  }
  const finishedBefore=await s.complete(b.token,2);
  s.at('2026-12-07T00:00:01.000Z'); // Monday, six seconds into the last question
  s.offline();
  g=await s.answer(g,a.token,true);
  assert.equal(g.snapshotAt.slice(0,10),'2026-12-06');
  assert.equal(g.answers[4].elapsedMs,6000);
  // Combo: the third and fourth right answers in a row score x1.5, the fifth x2.
  assert.deepEqual(g.answers.map(x=>x.multiplier),[1,1,1.5,1.5,2]);
  assert.equal(g.answers[4].points,240);
  assert.equal(g.weekly.points,150+150+225+225+240);
  assert.equal(g.combo,true);
  assert.equal(g.kind,'classic');
  assert.equal(g.score,5);
  await s.next(g,a.token);
  // Since 0.9.2 only Daily Duels make a streak: a free game and daily visits do not.
  assert.equal((await s.request('/visit',a.token,{})).profile.currentStreak,0);
  const w=await s.request('/leaderboard?period=week',b.token);
  assert.equal(w.own.rank,null);
  assert.equal(w.rows.length,1);
  assert.equal((await s.request('/games/'+finishedBefore.id+'/review',a.token)).score,2);
  // No market on the new day: the Daily Duel waits for it, a free game is dealt from the last snapshot.
  const noMarket=await s.request('/games',a.token,{requestId:'new-day',mode:'daily'},'POST',503);
  assert.equal(noMarket.error.code,'market_updating');
  assert.equal((await s.request('/profiles/'+a.address+'/games',a.token)).total,1);
  const onLast=await s.request('/games',a.token,{requestId:'new-day-free'},'POST');
  assert.equal(onLast.snapshotAt.slice(0,10),'2026-12-06');
  assert.equal(onLast.status,'active');
  s.at('2026-12-09T08:00:00.000Z');
  assert.equal((await s.request('/profiles/'+a.address,b.token)).currentStreak,0);
  const reopened=await s.request('/visit',a.token,{});
  assert.equal(reopened.profile.currentStreak,0);
  assert.equal(reopened.profile.bestStreak,0);
});

test('from Monday 14 Dec the points boards add only Daily Duels; earlier games stay, and the streak counts Daily Duels',async t=>{
  const s=await setup(t);
  const a=await s.auth(), b=await s.auth();
  const play=async(token,score,mode)=>s.next(await s.complete(token,score,mode),token); // through to the result
  s.at('2026-12-13T10:00:00.000Z'); // Sunday, before the switch: every five-round game counts
  await play(a.token,5);
  await play(b.token,1,'daily');
  s.at('2026-12-14T10:00:00.000Z'); // Monday: a new week, and the switch
  await play(a.token,5);           // free game after the switch: practice, not on the points boards
  await play(b.token,2,'daily');
  s.at('2026-12-15T10:00:00.000Z');
  await play(b.token,3,'daily');
  const board=async period=>Object.fromEntries((await s.request('/leaderboard?period='+period,a.token)).rows.map(r=>[r.address,[r.points,r.correct,r.games]]));
  const all=await board('all');
  assert.equal(all[a.address][2],1);   // only the game from 13 Dec
  assert.deepEqual(all[b.address].slice(1),[6,3]); // all three Daily Duels
  const week=await board('week');      // 14-20 Dec: Daily Duels only
  assert.equal(week[a.address],undefined);
  assert.deepEqual(week[b.address].slice(1),[5,2]);
  const pb=await s.request('/profiles/'+b.address,a.token);
  assert.equal(pb.currentStreak,3);
  assert.equal(pb.bestStreak,3);
  assert.equal((await s.request('/profiles/'+a.address,b.token)).currentStreak,0);
  s.at('2026-12-17T10:00:00.000Z');       // a missed day ends the streak; the best stays
  const later=await s.request('/profiles/'+b.address,a.token);
  assert.deepEqual([later.currentStreak,later.bestStreak],[0,3]);
});

test('five distinct pairs over ten tokens and compact-value tie exclusion',()=>{
  const coins=[...caps].map(([id,cap])=>({id,cap}));
  for(let i=0;i<100;i++){
    const pairs=makePairs(coins);
    assert.equal(pairs.length,5);
    assert.equal(new Set(pairs.flat()).size,10);
  }
  assert.equal(makePairs(coins.map((c,i)=>({...c,cap:1e9+i}))),null);
});

test('ten-second timer: speed bonus, server-side lateness, explicit timeout and remaining time',async t=>{
  const s=await setup(t), a=await s.auth();
  s.at('2026-12-05T12:00:00.000Z');
  let g=await s.start(a.token);
  assert.equal(g.question.timeLimitMs,10000);
  assert.equal(g.question.remainingMs,10000);
  s.at('2026-12-05T12:00:04.000Z');
  assert.equal((await s.request('/games/'+g.id,a.token)).question.remainingMs,6000);
  s.at('2026-12-05T12:00:05.000Z');
  g=await s.answer(g,a.token,true);
  assert.deepEqual([g.answers[0].correct,g.answers[0].elapsedMs,g.answers[0].points,g.points],[true,5000,125,125]);
  assert.equal(g.question.remainingMs,null);
  const {leftStats}=g.answers[0];
  assert.deepEqual(Object.keys(leftStats).sort(),['change24h','price','rank']);
  g=await s.next(g,a.token);
  s.at('2026-12-05T12:00:16.000Z'); // 11 s: inside the network grace, no bonus
  g=await s.answer(g,a.token,true);
  assert.deepEqual([g.answers[1].correct,g.answers[1].points],[true,100]);
  g=await s.next(g,a.token);
  s.at('2026-12-05T12:00:29.000Z'); // 13 s: too late even with the right token
  g=await s.answer(g,a.token,true);
  assert.deepEqual([g.answers[2].selectedId,g.answers[2].timedOut,g.answers[2].correct,g.answers[2].points],[null,true,false,0]);
  g=await s.next(g,a.token);
  g=await s.request('/games/'+g.id+'/answer',a.token,{index:4,tokenId:null});
  assert.deepEqual([g.answers[3].timedOut,g.answers[3].points],[true,0]);
  await s.request('/games/'+g.id+'/answer',a.token,{index:5,tokenId:42},'POST',400);
  assert.equal(g.score,2);
  assert.equal(g.points,225);
});

test('Daily Duel: same five pairs for everyone, one attempt per day, own daily board',async t=>{
  const s=await setup(t), a=await s.auth(), b=await s.auth(), c=await s.auth();
  const home=await s.request('/me',a.token);
  assert.equal(home.daily.status,'available');
  assert.ok(home.showcase.length===0 || home.showcase[0].id);
  const da=await s.complete(a.token,4,'daily');
  assert.equal(da.mode,'daily');
  let db=await s.start(b.token,randomUUID(),'daily');
  assert.deepEqual(db.question,da.answers[0].left.id===db.question.left.id||da.answers[0].right.id===db.question.left.id?db.question:null);
  await s.next(await s.answer(db,b.token,true),b.token);
  const resumed=await s.start(b.token,randomUUID(),'free');
  assert.equal(resumed.id,db.id); // one unfinished game per wallet
  for(let i=2;i<=5;i++){
    db=await s.answer(resumed.index===i?resumed:db,b.token,true);
    if(i<5) db=await s.next(db,b.token);
  }
  await s.next(db,b.token);
  const pairs=g=>g.answers.map(x=>[x.left.id,x.right.id].sort().join('/'));
  assert.deepEqual(pairs(db),pairs(da));
  const again=await s.start(a.token,randomUUID(),'daily');
  assert.equal(again.id,da.id);
  assert.equal((await s.request('/me',a.token)).daily.status,'completed');
  await s.complete(c.token,5,'free');
  const day=await s.request('/leaderboard?period=day',c.token);
  assert.deepEqual(day.rows.map(r=>r.address),[b.address,a.address]);
  assert.equal(day.own.rank,null);
  assert.equal(day.total,2);
  const meA=await s.request('/me',a.token);
  assert.deepEqual([meA.daily.status,meA.daily.score,meA.daily.rank],['completed',4,2]);
  assert.equal((await s.request('/leaderboard?period=week',c.token)).total,3);
  await s.request('/games',a.token,{requestId:'x',mode:'blitz'},'POST',400);
  assert.ok((await s.request('/me',a.token)).showcase.length>0);
});

test('home hand leads with Solana, Seeker, Ethereum, Bitcoin and Pepe', async () => {
  const {showcaseFrom} = await import('../game.mjs');
  const coin = (id, cap, sol=false) => ({id, symbol:id.slice(0,3).toUpperCase(), name:id, cap, image:`https://img/${id}.png`, sol});
  const row = {coins: JSON.stringify([coin('bitcoin',9e11), coin('ethereum',2e11), coin('pepe',2e9), coin('solana',4e10,true),
    coin('seeker',6e7,true), coin('jupiter-exchange-solana',1e9,true)])};
  assert.deepEqual(showcaseFrom(row).slice(0,5).map(c => c.id), ['solana','seeker','ethereum','bitcoin','pepe']);
});
