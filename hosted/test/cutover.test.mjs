import assert from 'node:assert/strict';
import test from 'node:test';
import { createHash } from 'node:crypto';
import { openDB } from '../../server/database.mjs';
import { cutover } from '../worker/cutover.mjs';
import { d1 } from './d1-fixture.mjs';

test('restricted atomic import, checksum-bound artifact and wallet-scoped QA cleanup',async t=>{
  const sqlite=openDB(':memory:');
  t.after(()=>sqlite.close());
  sqlite.exec('CREATE TABLE cutover_state(id TEXT PRIMARY KEY)');
  const db=d1(sqlite);
  const profiles=[{address:'real-user',last_day:'2026-12-05',streak:1,best_streak:2}];
  const tables={profiles,player_names:[],snapshots:[],games:[],game_requests:[],sessions:[]};
  const storage=new Map();
  const bytes=new Uint8Array([80,75,3,4,17]);
  const sha=createHash('sha256').update(bytes).digest('hex');
  const env={CAP_DUEL_DEPLOY_TOKEN:'test-token',CAP_DUEL_APK_SHA:sha,BUCKET:{
    async put(k,b,opts){storage.set(k,{size:b.byteLength,...opts});},async head(k){return storage.get(k);}
  }};
  async function request(path,method,body,token=env.CAP_DUEL_DEPLOY_TOKEN) {
    const req=new Request('https://test.example/_ops/'+path,{method,headers:{'x-cap-duel-operator':'Bearer '+token},body});
    return cutover(req,env,db,'/_ops/'+path);
  }
  assert.equal((await request('status','GET',null,'incorrect')).status,404);
  const invalid={...tables,player_names:[{address:'missing-user',label:'name',valid_until:null,next_check:null}]};
  assert.equal((await request('import','POST',JSON.stringify({tables:invalid}))).status,409);
  assert.equal(sqlite.prepare('SELECT COUNT(*) AS n FROM profiles').get().n,0);
  assert.equal(sqlite.prepare('SELECT COUNT(*) AS n FROM cutover_state').get().n,0);
  sqlite.prepare('INSERT INTO profiles(address,last_day,streak,best_streak) VALUES(?,?,1,1)').run('existing-user','2026-12-05');
  assert.equal((await request('import','POST',JSON.stringify({tables}))).status,409);
  sqlite.prepare('DELETE FROM profiles WHERE address=?').run('existing-user');
  const imports=await Promise.all([1,2].map(()=>request('import','POST',JSON.stringify({tables})).then(r=>r.json())));
  assert.deepEqual(imports.map(i=>i.imported).sort(),[false,true]);
  assert.equal((await request('apk','PUT',new Uint8Array([0]))).status,400);
  assert.equal(storage.size,0);
  assert.equal((await request('apk','PUT',bytes)).status,200);
  const info=await (await request('status','GET')).json();
  assert.equal(info.counts.profiles,1); assert.equal(info.marker,'cap-duel-lan-v1');
  assert.deepEqual(info.apk,{size:bytes.byteLength,sha256:sha});
  sqlite.prepare('INSERT INTO profiles(address,last_day,streak,best_streak) VALUES(?,?,1,1)').run('9kNVr2m2X5FzE4L3Nde5KgrR4ZDWUuztc8qzS56Z1wES','2026-12-05');
  assert.equal((await request('qa-clean','POST',JSON.stringify({address:'real-user'}))).status,200);
  assert.deepEqual(sqlite.prepare('SELECT address FROM profiles').all().map(x=>x.address),['real-user']);
  delete env.CAP_DUEL_DEPLOY_TOKEN;
  assert.equal((await request('status','GET',null,'test-token')).status,404);
});
