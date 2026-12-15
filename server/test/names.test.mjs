import test from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { createHash, randomBytes } from 'node:crypto';
import { once } from 'node:events';
import { mkdtempSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { openDB } from '../database.mjs';
import { api } from '../app.mjs';
import { nameService } from '../names.mjs';

test('existing profiles can edit only their own public name, including a verified .skr', async t => {
  const folder=mkdtempSync(join(tmpdir(),'cap-duel-names-'));
  const file=join(folder,'v2.sqlite');
  let now='2026-12-05T12:00:00.000Z';
  const owner='2c43Cag8oYcLKdSDKde9dj632LpejDAXB6DF32z9Ef7P', other='11111111111111111111111111111111';
  const old=new DatabaseSync(file);
  old.exec('CREATE TABLE profiles(address TEXT PRIMARY KEY,last_day TEXT NOT NULL,streak INTEGER NOT NULL,best_streak INTEGER NOT NULL)');
  const insert=old.prepare("INSERT INTO profiles(address,last_day,streak,best_streak) VALUES(?,'2026-12-05',3,5)");
  for (const a of [owner,other]) insert.run(a);
  old.close();

  const db=openDB(file);
  const clock=()=>now;
  let proof={owner,expiresAt:null}, offline=false;
  const names=nameService(db,clock,async name=>{
    assert.match(name,/\.skr$/);
    if (offline) throw new Error('RPC unavailable');
    return proof;
  });
  const app=api({db,clock,names,origin:'https://cap.example'});
  app.listen(0,'127.0.0.1');
  await once(app,'listening');
  t.after(async()=>{await new Promise(resolve=>app.close(resolve));db.close();rmSync(folder,{force:true,recursive:true});});
  function token(address) {
    const bearer=randomBytes(32).toString('base64url');
    db.prepare('INSERT INTO sessions VALUES(?,?,?)').run(createHash('sha256').update(bearer).digest('hex'),address,'2027-12-01');
    return bearer;
  }
  const a=token(owner),b=token(other);
  db.prepare('INSERT INTO snapshots(day,taken,coins) VALUES(?,?,?)').run('2026-12-05',now,'[]');
  for (const [id,address,score] of [['one',owner,4],['two',other,3]]) {
    db.prepare("INSERT INTO games(id,address,day,started,finished,position,phase,pairs,answers,score,points) VALUES(?,?,'2026-12-05',?,?,5,'result','[]','[]',?,?)").run(id,address,now,now,score,score*100);
  }
  async function request(path,bearer,body,status=200) {
    const res=await fetch('http://127.0.0.1:'+app.address().port+'/v1'+path,{method:body?'POST':'GET',
      headers:{'Content-Type':'application/json',...(bearer?{Authorization:'Bearer '+bearer}:{})},body:body?JSON.stringify(body):undefined});
    const json=await res.json();
    assert.equal(res.status,status,JSON.stringify(json));
    return json;
  }
  const get=async()=>request('/profiles/'+owner,b);
  const save=(bearer,displayName,status)=>request('/me/name',bearer,{displayName},status);
  assert.equal((await get()).displayName,null);
  await request('/me/name',null,{displayName:'Random'},401);
  await request('/profiles/'+owner+'/name',b,{displayName:'Invalid change'},404);
  await request('/me/name',b,{address:owner,displayName:'Tester'});
  assert.equal((await get()).displayName,null);
  // The old sign-in streak no longer shows as current (no Daily Duels), but the best of 5 is kept.
  assert.equal((await save(a,'DUElist')).currentStreak,0);
  await save(b,'duelist',409);
  assert.equal((await get()).displayName,'DUElist');
  for (const period of ['week','all']) {
    const board=await request('/leaderboard?period='+period,a);
    assert.deepEqual(board.rows.map(r=>[r.rank,r.displayName,r.points]),[[1,'DUElist',400],[2,'Tester',300]]);
    assert.equal(board.own.displayName,'DUElist');
  }
  for (const bad of ['a','foo.com','x\ny','not.a.skr','@pretend']) await save(a,bad,400);
  await save(b,'beeman.skr',422);
  offline=true;
  await save(a,'beeman.skr',503);
  assert.equal((await get()).displayName,'DUElist');
  offline=false;
  assert.equal((await save(a,' Beeman.SKR ')).displayName,'beeman.skr');
  offline=true;
  now='2026-12-06T13:00:00.000Z';
  await names.refreshDue();
  assert.equal((await get()).displayName,null);
  offline=false;
  now='2026-12-06T13:06:00.000Z';
  await names.refreshDue();
  assert.equal((await get()).displayName,'beeman.skr');
  proof={owner:other,expiresAt:BigInt(Date.parse('2026-12-06T14:01:00Z')/1000)};
  assert.equal((await save(b,'beeman.skr')).displayName,'beeman.skr');
  assert.equal((await get()).displayName,null);
  now='2026-12-06T14:02:00.000Z';
  await names.refreshDue();
  assert.equal((await request('/profiles/'+other,a)).displayName,null);
  await save(a,'Coop');
  assert.equal((await save(a,'  ')).displayName,null);
  assert.equal((await get()).games,1);
  assert.equal((await get()).bestStreak,5);
});
