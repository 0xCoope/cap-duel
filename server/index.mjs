import { fileURLToPath } from 'node:url';
import { openDB } from './database.mjs';
import { marketData } from './markets.mjs';
import { api } from './app.mjs';
import { nameService } from './names.mjs';

const port=Number(process.env.PORT||8787);
const host=process.env.HOST||'127.0.0.1';
const origin=new URL(process.env.PUBLIC_ORIGIN||('http://localhost:'+port)).origin;
const chain=process.env.SOLANA_CHAIN||'devnet';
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
function shutdown() {
  clearInterval(timer);
  app.close(()=>process.exit(0));
}
process.on('SIGTERM',shutdown);
process.on('SIGINT',shutdown);
