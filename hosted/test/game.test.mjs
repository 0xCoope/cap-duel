import assert from 'node:assert/strict';
import test from 'node:test';
import { openDB } from '../../server/database.mjs';
import { visit } from '../../server/auth.mjs';
import * as local from '../../server/game.mjs';
import * as hosted from '../worker/game.mjs';

import { d1 } from './d1-fixture.mjs';
const json = value => JSON.parse(JSON.stringify(value));
const same = (a,b) => assert.deepEqual(json(a),json(b));

test('legacy data and API parity, concurrent starts, conflicting answers, next replays and private reviews',async t=>{
  const sqlite=openDB(':memory:');
  t.after(()=>sqlite.close());
  const db=d1(sqlite);
  const day='2026-12-05/global100-v1', now='2026-12-05T13:00:00.000Z';
  const clock=()=>now;
  const coins=[1,2,4,8,16,32,36,100,130,170,260,300].map((m,i)=>({id:String(i),symbol:'T'+i,name:'Token '+i,image:null,cap:m*1_000_000}));
  const snap={day,taken:now,coins:JSON.stringify(coins)};
  const market={ensure:async()=>snap};
  sqlite.prepare('INSERT INTO snapshots VALUES(?,?,?)').run(day,now,snap.coins);
  visit(sqlite,'wallet-A',now); visit(sqlite,'wallet-B',now);
  sqlite.prepare('INSERT INTO player_names VALUES(?,?,NULL,NULL)').run('wallet-A','PlayerA');
  const game=await local.startGame(sqlite,market,'wallet-A','old-sdk',clock);
  same(await hosted.getGame(db,game.id,'wallet-A',now),game);
  const existing=await hosted.startGame(db,{ensure(){throw Error('must resume offline');}},'wallet-A','retry-from-android',clock);
  assert.equal(existing.id,game.id);
  await assert.rejects(hosted.getGame(db,game.id,'wallet-B',now),e=>e.status===404);
  await assert.rejects(hosted.nextQuestion(db,game.id,'wallet-A',1,now),e=>e.status===409);

  for(let q=1;q<=5;q++){
    const state=await hosted.getGame(db,game.id,'wallet-A',now);
    const choices=[state.question.left.id,state.question.right.id];
    const [first,second]=await Promise.all(choices.map(tokenId=>hosted.answerGame(db,game.id,'wallet-A',{index:q,tokenId},now)));
    assert.equal(first.answers.length,q);
    assert.equal(first.score,second.score);
    same(first,second);
    same(first,local.getGame(sqlite,game.id,'wallet-A',now));
    assert.equal(first.score,first.answers.filter(a=>a.correct).length);
    const [advanced,replay]=await Promise.all([
      hosted.nextQuestion(db,game.id,'wallet-A',q,now), hosted.nextQuestion(db,game.id,'wallet-A',q,now)
    ]);
    same(advanced,replay);
    same(advanced,local.getGame(sqlite,game.id,'wallet-A',now));
  }
  assert.equal((await hosted.startGame(db,market,'wallet-A','retry-from-android',clock)).id,game.id);
  await assert.rejects(hosted.review(db,game.id,'wallet-B',now),e=>e.status===403);
  const page={offset:0,limit:25};
  same(await hosted.home(db,'wallet-A',now),local.home(sqlite,'wallet-A',now));
  same(await hosted.leaderboard(db,'wallet-A','week',now,page),local.leaderboard(sqlite,'wallet-A','week',now,page));
  same(await hosted.history(db,'wallet-A','wallet-B',now,page),local.history(sqlite,'wallet-A','wallet-B',now,page));
  same(await hosted.review(db,game.id,'wallet-A',now),local.review(sqlite,game.id,'wallet-A',now));
  const fresh=await Promise.all(['new1','new2','new1'].map(key=>hosted.startGame(db,market,'wallet-A',key,clock)));
  assert.notEqual(fresh[0].id,game.id);
  assert.ok(fresh.every(g=>g.id===fresh[0].id));
  assert.equal(sqlite.prepare('SELECT COUNT(*) AS n FROM games').get().n,2);
  same(await hosted.home(db,'wallet-A',now),local.home(sqlite,'wallet-A',now));
});

test('Daily Duel and timer parity: shared pairs, one attempt, timeouts and the daily board',async t=>{
  const sqlite=openDB(':memory:');
  t.after(()=>sqlite.close());
  const db=d1(sqlite);
  let now='2026-12-05T13:00:00.000Z';
  const clock=()=>now, at=seconds=>{now=new Date(Date.parse('2026-12-05T13:00:00.000Z')+seconds*1000).toISOString();};
  const day='2026-12-05/pool-v2';
  const coins=Array.from({length:40},(_,i)=>({id:'c'+i,symbol:'C'+i,name:'Coin '+i,image:'https://img/'+i,cap:Math.round(5e9/1.07**i),
    price:i+1,change24h:-i,rank:i+1,sol:i%2===0}));
  const snap={day,taken:now,coins:JSON.stringify(coins)};
  const market={ensure:async()=>snap};
  sqlite.prepare('INSERT INTO snapshots VALUES(?,?,?)').run(day,now,snap.coins);
  for (const w of ['A','B','C']) visit(sqlite,'wallet-'+w,now);
  const a=await hosted.startGame(db,market,'wallet-A','a1',clock,'daily');
  const b=local.startGame(sqlite,market,'wallet-B','b1',clock,'daily');
  same(a.question.left.id===(await b).question.left.id||a.question.left.id===(await b).question.right.id,true);
  await assert.rejects(hosted.startGame(db,market,'wallet-A','a2',clock,'blitz'),e=>e.status===400);
  same((await hosted.startGame(db,market,'wallet-A','a3',clock,'free')).id,a.id);
  same(a.question.remainingMs,10000);
  for (let q=1;q<=5;q++){
    at(q*20+3);
    const state=await hosted.getGame(db,a.id,'wallet-A',now);
    same(state.question.remainingMs,q===1?0:7000);
    same(state,local.getGame(sqlite,a.id,'wallet-A',now));
    const answered=await hosted.answerGame(db,a.id,'wallet-A',{index:q,tokenId:q===1?state.question.left.id:null},now);
    same(answered,local.getGame(sqlite,a.id,'wallet-A',now));
    at((q+1)*20);
    await hosted.nextQuestion(db,a.id,'wallet-A',q,now);
  }
  const done=await hosted.getGame(db,a.id,'wallet-A',now);
  same([done.points,done.score,done.answers[0].timedOut],[0,0,true]);
  same((await hosted.startGame(db,market,'wallet-A','a4',clock,'daily')).id,a.id);
  const daily=sqlite.prepare("SELECT pairs FROM daily_duels WHERE day=?").get(day).pairs;
  same(JSON.parse(sqlite.prepare('SELECT pairs FROM games WHERE id=?').get(a.id).pairs),JSON.parse(daily));
  const page={offset:0,limit:25};
  same(await hosted.leaderboard(db,'wallet-C','day',now,page),local.leaderboard(sqlite,'wallet-C','day',now,page));
  same((await hosted.leaderboard(db,'wallet-C','day',now,page)).total,1);
  same(await hosted.home(db,'wallet-A',now),local.home(sqlite,'wallet-A',now));
  same((await hosted.home(db,'wallet-A',now)).daily.status,'completed');
  same((await hosted.home(db,'wallet-A',now)).daily.players,1);
  same((await hosted.home(db,'wallet-A',now)).showcase[0].id,'c0');
  same(Object.keys((await hosted.home(db,'wallet-A',now)).showcase[0]).sort(),['id','image','name','symbol']);
  same(await hosted.profile(db,'wallet-A',now),local.profile(sqlite,'wallet-A',now));
  const games=await hosted.history(db,'wallet-A','wallet-A',now,page);
  same(games,local.history(sqlite,'wallet-A','wallet-A',now,page));
  same(games.games[0].marks,[false,false,false,false,false]);
});
