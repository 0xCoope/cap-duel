import { fileURLToPath } from 'node:url';
import { openDB } from './database.mjs';
import { marketData } from './markets.mjs';
import { api } from './app.mjs';
import { nameService } from './names.mjs';

const port=Number(process.env.PORT||8787);
const host=process.env.HOST||'127.0.0.1';
const identity=new URL(process.env.PUBLIC_ORIGIN||('http://localhost:'+port));
if (process.env.NODE_ENV==='production' &&
    (identity.protocol!=='https:' || identity.username || identity.password || identity.pathname!=='/' || identity.search || identity.hash)) {
  throw new Error('Set PUBLIC_ORIGIN to the public HTTPS origin used by the Android app.');
}
const origin=identity.origin;
const chain=process.env.SOLANA_CHAIN||'devnet';
process.umask(0o077);
const db=openDB(process.env.DB_PATH||fileURLToPath(new URL('./data/game.sqlite',import.meta.url)));
const clock=()=>new Date().toISOString();
const markets=marketData(db,{clock,proKey:process.env.COINGECKO_PRO_API_KEY,demoKey:process.env.COINGECKO_DEMO_API_KEY});
const names=nameService(db,clock);
const app=api({db,markets,origin,chain,clock,names});
function warm() {
  void markets.ensure().catch(()=>{});
  void names.refreshDue().catch(error=>console.warn('Seeker name refresh failed:',error.message));
}
app.listen(port,host,()=>{
  console.log('Cap Duel listening on '+host+':'+port);
  void warm();
});
const timer=setInterval(warm,60000);
timer.unref();
let stopping=false;
function shutdown() {
  if (stopping) return;
  stopping=true;
  clearInterval(timer);
  app.close(()=>{
    db.close();
    process.exit(0);
  });
  setTimeout(()=>app.closeAllConnections(),15000).unref();
}
process.on('SIGTERM',shutdown);
process.on('SIGINT',shutdown);
