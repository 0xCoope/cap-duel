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
  const coins=[1,2,4,8,16,32,36,100].map((m,i)=>({id:String(i),symbol:'T'+i,name:'Token '+i,image:null,cap:m*1_000_000}));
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
