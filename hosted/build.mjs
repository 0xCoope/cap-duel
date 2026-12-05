import { build } from 'esbuild';
import { fileURLToPath } from 'node:url';
const fromHere = path => fileURLToPath(new URL(path, import.meta.url));
await build({
  entryPoints: [fromHere('./worker/index.mjs')],
  outfile: fromHere('../dist/server/index.js'),
  platform: 'browser', target: 'es2022', format: 'esm', bundle: true,
  define: {
    'globalThis.isSecureContext':'true',
    '__CAP_DUEL_MAINTENANCE__':String(process.argv.includes('--enable-cutover'))
  },
  minify: true, legalComments: 'none'
});
