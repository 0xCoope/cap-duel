# Hosted Cap Duel

The public Android release uses https://cap-duel-seeker.affiliatewebclub.chatgpt.site. Its Worker serves the game API and the release download. D1 stores profiles, sign-in sessions, games, daily market snapshots and rankings. R2 stores the signed APK. The hosted game reads the UTC day’s CoinGecko snapshot from D1. Games and past reviews keep their original snapshots.

## Build and publish an update

Run `npm ci --prefix hosted` and `node hosted/build.mjs` from the game repository using Node 22. The Worker output is `dist/server/index.js`. Run `node --test server/test/*.test.mjs hosted/test/*.test.mjs` to check game behavior, concurrent writes and the import guard.

Prepare a dedicated private Sites source checkout with `python3 hosted/scripts/stage.py dist/site-source`. This copies the Worker, common game logic, dependency lock, schema-only Drizzle migrations and binding manifest. Use the Sites source and packaging workflow on that checkout with `npm ci --prefix hosted` and `node hosted/build.mjs`. Save and deploy the resulting archive to the project in `hosted/hosting.json`. The permanent bindings are `DB` and `BUCKET`.

## Daily CoinGecko updates

A private cron job on the HOSTiQ account collects CoinGecko’s global top 100 and the curated Solana list once per UTC day. The collector runs under the account’s home directory, outside the web roots. It submits the two fixed feeds to `POST /feeds/coingecko`, using a dedicated sender credential held by HOSTiQ and the Worker secret `CAP_DUEL_FEED_TOKEN`. That credential can submit market data for the current day. The first accepted snapshot is immutable. The collector tracks successful deliveries and observes provider backoff. With this feed configured, gameplay reads the stored snapshot without making per-game requests to CoinGecko.

## APK updates and original LAN cutover

Build the public Android package with the original signing key. The normal build omits operator routes from the production bundle. For a maintenance release, build with `node hosted/build.mjs --enable-cutover`, set a fresh secret `CAP_DUEL_DEPLOY_TOKEN` and the expected file digest in `CAP_DUEL_APK_SHA`, then deploy. The operator CLI reads its credential from a hidden terminal prompt. The initial `migrate` action creates a private SQLite backup, copies six tables into an empty cloud database and verifies the counts and APK digest. Challenges expire on the original server. The one-time marker prevents replacing existing cloud data. For later Android releases, upload the signed binary to the authenticated `PUT /_ops/apk` route after setting the new checksum. Remove the operator token and publish the normal build again to close maintenance access.

The original Mac database and local signing material are in `~/Library/Application Support/CapDuelBeta/`. The legacy launch agent is `com.cooper.capduel.beta`. Its archived database represents the moment of migration. Subsequent games are recorded in D1.
