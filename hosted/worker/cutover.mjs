// Temporary operator endpoints. Removing the deployment secret disables all of them.
import { diagnostic } from './markets.mjs';
import { matchesToken, readBody } from './request.mjs';

const marker = 'cap-duel-lan-v1';
const qaWallet = '9kNVr2m2X5FzE4L3Nde5KgrR4ZDWUuztc8qzS56Z1wES';
const tables = {
  profiles: ['address','last_day','streak','best_streak'],
  player_names: ['address','label','valid_until','next_check'],
  snapshots: ['day','taken','coins'],
  games: ['id','address','day','started','finished','position','phase','pairs','answers','score'],
  game_requests: ['address','request_key','game_id'],
  sessions: ['digest','address','expires']
};
const appType = 'application/vnd.android.package-archive';
const response = (status, data) => Response.json(data, {status,headers:{'cache-control':'no-store'}});
const fail = (status,error) => response(status,{error});

async function authorized(request, expected) {
  if (!expected) return false;
  const candidate = /^Bearer ([^\s]{1,512})$/.exec(request.headers.get('x-cap-duel-operator') || '')?.[1];
  if (!candidate) return false;
  return matchesToken(candidate,expected,'Cap Duel cutover');
}

async function importBackup(request,db) {
  const raw=await readBody(request,3*1024*1024);
  if (!raw) return fail(413,'backup_too_large');
  let data;
  try {data=JSON.parse(new TextDecoder().decode(raw)).tables;} catch {return fail(400,'invalid_backup');}
  if (!data || typeof data!=='object' || Array.isArray(data) ||
      Object.keys(data).length!==Object.keys(tables).length) return fail(400,'invalid_tables');
  for (const [table,columns] of Object.entries(tables)) {
    const rows=data[table];
    if (!Array.isArray(rows) || rows.some(r=>!r || typeof r!=='object' || Array.isArray(r)
        || Object.keys(r).length!==columns.length || columns.some(c=>!Object.hasOwn(r,c)
          || !(r[c]===null || typeof r[c]==='string' || Number.isSafeInteger(r[c]))))) return fail(400,'invalid_rows');
  }
  const claim='import-'+crypto.randomUUID();
  const empty = Object.keys(tables).map(table=>'NOT EXISTS(SELECT 1 FROM '+table+')').join(' AND ');
  const statements=[db.prepare('INSERT INTO cutover_state(id) SELECT ? WHERE NOT EXISTS(SELECT 1 FROM cutover_state) AND '+empty).bind(claim)];
  for (const [table,columns] of Object.entries(tables)) {
    if (!data[table].length) continue;
    const values=columns.map(column=>"json_extract(value,'$."+column+"')").join(',');
    statements.push(db.prepare('INSERT INTO '+table+' ('+columns.join(',')+') SELECT '+values+
      ' FROM json_each(?) WHERE EXISTS(SELECT 1 FROM cutover_state WHERE id=?)').bind(JSON.stringify(data[table]),claim));
  }
  statements.push(db.prepare('UPDATE cutover_state SET id=? WHERE id=?').bind(marker,claim),
    db.prepare('SELECT id FROM cutover_state WHERE id=?').bind(marker));
  let result;
  try { result=await db.batch(statements); } catch { return fail(409,'import_rejected'); }
  if (!result.at(-1).results.length) return fail(409,'target_not_empty');
  return response(200,{imported:result[0].meta.changes===1,marker});
}

async function uploadApk(request,env) {
  const expected=(env.CAP_DUEL_APK_SHA || '').toLowerCase();
  if (!/^[0-9a-f]{64}$/.test(expected) || !env.BUCKET) return fail(503,'apk_storage_unconfigured');
  const body=await readBody(request,16*1024*1024);
  if (!body) return fail(413,'apk_too_large');
  const sha256=Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',body)),b=>b.toString(16).padStart(2,'0')).join('');
  if (sha256!==expected || body.length<4 || body[0]!==0x50 || body[1]!==0x4b) return fail(400,'invalid_apk');
  await env.BUCKET.put('cap-duel.apk',body,{
    httpMetadata:{contentType:appType,contentDisposition:'attachment; filename="cap-duel.apk"',cacheControl:'public,max-age=0,must-revalidate'},
    customMetadata:{sha256}
  });
  return response(200,{key:'cap-duel.apk',size:body.length,sha256});
}

async function status(env,db) {
  const select=Object.keys(tables).map(table=>'(SELECT COUNT(*) FROM '+table+') AS '+table).join(',');
  const [counts,mark,asset]=await Promise.all([db.prepare('SELECT '+select).first(),
    db.prepare('SELECT id FROM cutover_state WHERE id=?').bind(marker).first(),env.BUCKET?.head('cap-duel.apk')]);
  return response(200,{counts,marker:mark?.id??null,apk:asset ? {size:asset.size,sha256:asset.customMetadata?.sha256??null} : null});
}

export async function cutover(request, env, db, pathname) {
  if (!await authorized(request,env.CAP_DUEL_DEPLOY_TOKEN)) return fail(404,'not_found');
  if (pathname==='/_ops/import' && request.method==='POST') return importBackup(request,db);
  if (pathname==='/_ops/apk' && request.method==='PUT') return uploadApk(request,env);
  if (pathname==='/_ops/status' && request.method==='GET') return status(env,db);
  if (pathname==='/_ops/markets' && request.method==='GET') return response(200,await diagnostic(env,fetch,db));
  if (pathname==='/_ops/qa-clean' && request.method==='POST') {
    // Only this disposable emulator wallet can be affected, with no address
    // parameter. Order respects all existing foreign keys; snapshots are shared.
    const targets=['game_requests','games','sessions','challenges','player_names','profiles'];
    await db.batch(targets.map(table=>db.prepare('DELETE FROM '+table+' WHERE address=?').bind(qaWallet)));
    return response(200,{cleaned:true});
  }
  return fail(404,'not_found');
}
