# Hosted Cap Duel (Cloudflare Workers + D1)

Production runs at https://cap-duel.cap-duel-hosted.workers.dev on the Cloudflare free plan. The Worker in `worker/` serves the game API, the download page, challenge pages at `/c/CODE` and `/.well-known/assetlinks.json`. The app claims `/c/` links (Android App Links, verified against `assetlinks.json`), so a challenge link opens Cap Duel directly when it is installed; otherwise the page shows the score to beat, an "Open in Cap Duel" button and the download link. Challenges exist only in the hosted API. D1 stores profiles, sign-in sessions, games, daily market snapshots and rankings. `/cap-duel.apk` redirects to the latest GitHub release.

## Configuration

`wrangler.jsonc` holds the non-secret settings:

- `PUBLIC_ORIGIN`: the public URL. It is written into every Sign In With Solana message, so it must match the `apiBaseUrl` the APK was built with.
- `APK_URL`: where `/cap-duel.apk` redirects.
- `DB`: the D1 binding. Migrations are in `drizzle/`.
- Cron Trigger `5 0 * * *`: takes the UTC day's CoinGecko snapshot.
- Cron Trigger `*/15 * * * *`: market upkeep. It takes the day's snapshot if the midnight run failed, and adds the card hints (home chain and category) while the snapshot has none; a later attempt adds to what loaded before. A failure here never blocks games; cards just show fewer hints. In the hour after 01:00 UTC the same trigger closes the Daily Duels left unfinished at the deadline.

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

Before a migration, export the database: `npx wrangler d1 export cap-duel --remote --output <file>.sql`.

## The site

The landing page, privacy policy and terms are built in `worker/site.mjs`; `node hosted/scripts/site-preview.mjs` serves them on http://localhost:8778 without a database. The version on the download button and in `/health` is the `release` constant in `worker/index.mjs`: change it when a release is published. The landing page's three game captures come from `python tools/make_site_shots.py <question.png> <reveal.png> <result.png>`.

## Free plan budget

D1's free plan allows 5 million rows read a day for the whole account; past that every request fails until 00:00 UTC. `npx wrangler d1 insights cap-duel --timePeriod 1h --sort-type sum --sort-by reads --json` shows which statements read the most. The week's points, the all-time, Endless and Meme only boards and the day's player counts are kept as totals (`week_points`, `daily_counts`, maintained by triggers on `games`), and badge rarity is counted once an hour into one row (`badge_rarity`). `daily_limits` caps what one day can cost: new share pictures, `.skr` look-ups per wallet and challenges sent by name.

## Maintenance routes

The `_ops` routes for importing an existing SQLite database exist only in a build made with `node hosted/build.mjs --enable-cutover` and require `CAP_DUEL_DEPLOY_TOKEN`. The normal deploy above leaves them off.
