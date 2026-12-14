// Serves the Worker's site pages (landing, privacy, terms, pictures) on localhost to look at them before a deploy.
// Nothing here touches a database: API paths answer with an error. Run: node hosted/scripts/site-preview.mjs [port]
import http from 'node:http';
globalThis.__CAP_DUEL_MAINTENANCE__ = false;
const {default: worker} = await import('../worker/index.mjs');
const port = Number(process.argv[2]) || 8778, origin = `http://localhost:${port}`;
http.createServer(async (req, res) => {
  const answer = await worker.fetch(new Request(origin + req.url, {method:req.method}), {PUBLIC_ORIGIN:origin}, {waitUntil() {}});
  res.writeHead(answer.status, Object.fromEntries(answer.headers));
  res.end(Buffer.from(await answer.arrayBuffer()));
}).listen(port, '127.0.0.1', () => console.log(`Cap Duel site preview: ${origin}`));
