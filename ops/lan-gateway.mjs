// Local beta only: TLS API on the Wi-Fi address and a separate read-only APK download.
import https from 'node:https';
import http from 'node:http';
import { fork } from 'node:child_process';
import { createReadStream, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const dir = fileURLToPath(new URL('.', import.meta.url));
const ip = process.env.LAN_IP;
const apiPort = 18787;
const child = fork(join(dir, 'server', 'index.mjs'), [], {
  env: { ...process.env, HOST: '127.0.0.1', PORT: String(apiPort) },
  stdio: 'inherit',
});
child.on('exit', (code) => process.exit(code ?? 1));
for (const sig of ['SIGINT', 'SIGTERM']) process.once(sig, () => child.kill(sig));
process.on('exit', () => child.kill());

const api = https.createServer({
  key: readFileSync(join(dir, 'tls', 'server-key.pem')),
  cert: readFileSync(join(dir, 'tls', 'server.pem')),
  minVersion: 'TLSv1.2',
}, (req, res) => {
  const upstream = http.request({
    hostname: '127.0.0.1', port: apiPort, method: req.method, path: req.url,
    headers: { ...req.headers, host: '127.0.0.1:' + apiPort },
  }, (reply) => {
    res.writeHead(reply.statusCode, reply.headers);
    reply.pipe(res);
    reply.on('error', () => res.destroy());
  });
  upstream.on('error', () => {
    if (!res.headersSent) res.writeHead(503, { 'content-type': 'application/json' });
    res.end('{"error":"service_unavailable"}');
  });
  req.on('aborted', () => upstream.destroy());
  req.pipe(upstream);
});
api.listen(9443, ip);

const downloads = http.createServer((req, res) => {
  if (!['GET', 'HEAD'].includes(req.method) || req.url !== '/cap-duel.apk') {
    res.writeHead(404).end();
    return;
  }
  const file = join(dir, 'cap-duel.apk');
  let size;
  try { size = statSync(file).size; } catch { res.writeHead(404).end(); return; }
  res.writeHead(200, {
    'Content-Type': 'application/vnd.android.package-archive',
    'Content-Disposition': 'attachment; filename="cap-duel.apk"',
    'Content-Length': size,
    'Cache-Control': 'no-store',
  });
  if (req.method === 'HEAD') { res.end(); return; }
  const stream = createReadStream(file);
  stream.on('error', () => res.destroy());
  stream.pipe(res);
});
downloads.listen(9480, ip);
