# Hosted Cap Duel (Cloudflare Workers + D1)

Production runs at https://cap-duel.cap-duel-hosted.workers.dev on the Cloudflare free plan. The Worker in `worker/` serves the game API, the download page, challenge pages at `/c/CODE` and `/.well-known/assetlinks.json`. The app claims `/c/` links (Android App Links, verified against `assetlinks.json`), so a challenge link opens Cap Duel directly when it is installed; otherwise the page shows the score to beat, an "Open in Cap Duel" button and the download link. Challenges exist only in the hosted API. D1 stores profiles, sign-in sessions, games, daily market snapshots and rankings. `/cap-duel.apk` redirects to the latest GitHub release.

## Configuration

`wrangler.jsonc` holds the non-secret settings:

- `PUBLIC_ORIGIN`: the public URL. It is written into every Sign In With Solana message, so it must match the `apiBaseUrl` the APK was built with.
- `APK_URL`: where `/cap-duel.apk` redirects.
- `DB`: the D1 binding. Migrations are in `drizzle/`.
- Cron Trigger `5 0 * * *`: takes the UTC day's CoinGecko snapshot.
- Cron Trigger `*/15 * * * *`: adds the card hints (home chain and category) to that snapshot if it has none yet. It reads one row and stops once the hints are there, so a failed attempt is retried within 15 minutes. A failure here never blocks games; cards just show no hints.

Secrets are set with `wrangler secret put` and never committed:

- `COINGECKO_PRO_API_KEY` or `COINGECKO_DEMO_API_KEY`: CoinGecko rejects keyless requests from Cloudflare's shared IPs with HTTP 429, so the hosted Worker needs one of these.
- `SOLANA_RPC_URL` (optional): mainnet RPC for `.skr` and Seeker Genesis Token checks. Tried first, then the keyless Pocket Network and PublicNode endpoints. `api.mainnet-beta.solana.com` refuses requests from Cloudflare Workers.

## Deploy

```sh
npm ci --prefix hosted
cd hosted
npx wrangler d1 migrations apply cap-duel --remote
npx wrangler deploy
curl https://cap-duel.cap-duel-hosted.workers.dev/health
```

`/health` reports the release and the snapshot in use. Run `node --test server/test/*.test.mjs hosted/test/*.test.mjs` from the repository root before deploying.

## Optional market feed and maintenance routes

The Worker can also accept a daily snapshot pushed to `POST /feeds/coingecko` by an external collector instead of fetching it itself. Setting the secret `CAP_DUEL_FEED_TOKEN` switches to that mode. The `_ops` routes for importing an existing SQLite database exist only in a build made with `node hosted/build.mjs --enable-cutover` and require `CAP_DUEL_DEPLOY_TOKEN`. The normal deploy above leaves both off.
