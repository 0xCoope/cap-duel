# Cap Duel for Solana Seeker

**Two tokens. Which market cap is bigger?** Cap Duel is a native Android game for the Solana Seeker. Each game is five head-to-head matchups drawn from a daily CoinGecko market snapshot. Sign in with your Solana wallet, make your picks, and climb the weekly and all-time leaderboards.

- **Download APK:** [latest release](https://github.com/0xCoope/cap-duel/releases/latest) (`cap-duel.apk`, Android 8.0+)
- **Demo video:** _link added after upload_
- **Live API:** [health check](https://cap-duel.cap-duel-hosted.workers.dev/health)
- **Network:** wallet sign-in uses **Solana devnet** (`solana:devnet`). Signing in and playing never sends a transaction and costs no SOL. Seeker ID (`.skr`) names are read from Solana **mainnet**.

<p>
  <img src="docs/screenshots/1-home.png" width="200" alt="Home screen after wallet sign-in">
  <img src="docs/screenshots/2-matchup.png" width="200" alt="Matchup revealed with both market caps and CoinGecko attribution">
  <img src="docs/screenshots/3-result.png" width="200" alt="Game result with points and weekly rank">
  <img src="docs/screenshots/4-leaderboard.png" width="200" alt="Weekly leaderboard">
</p>

Built for the [Long Tail hackathon](https://superteam.fun/earn/listing/long-tail-seeker-mobile-apps-with-coingecko-data) (CoinGecko API × Superteam), Seeker Mobile Apps track. This is a new project: everything here was built during the hackathon, starting 1 Dec 2026, from the official Solana Mobile Kotlin template.

## How to play

1. Install the APK and open **Cap Duel**.
2. Tap **Sign in with Seeker** and approve the sign-in message in your wallet.
3. Start a game. For each matchup, tap the token you think has the higher market cap. After each pick you see both caps and the gap between them.
4. Five matchups, one point per correct pick. The first matchup usually has a wide gap; the last one is a close call within 15%.
5. Open **Leaderboard** for this week and all time, and **Profile** for your history, accuracy and daily streak. Set a public nickname or claim your Seeker ID such as `yourname.skr`.

## How Solana Mobile is used

- **Official template.** The app is a native Kotlin + Jetpack Compose app scaffolded from the Solana Mobile Kotlin template (`npx solana-mobile create`). No web views or wrappers.
- **Seeker Connect / Mobile Wallet Adapter.** Sign-in uses the Seeker Connect SDK (`com.solanamobile:seeker-connect` 0.2.0). On a Seeker it targets the device's certified wallet; on any other Android phone or emulator it falls back to Mobile Wallet Adapter, so it also works with [Fake Wallet](https://github.com/solana-mobile/mobile-wallet-adapter/releases).
- **Sign In With Solana.** The server issues a one-time SIWS challenge bound to its domain. The wallet signs it, the server checks the exact message bytes, the Ed25519 signature, the nonce and the expiry, and only then opens a session for that wallet address. Game actions use that session.
- **App identity.** The server publishes Digital Asset Links at `/.well-known/assetlinks.json`, so wallets can verify that the sign-in request really comes from this app.
- **Seeker ID.** Players can show a `.skr` name. The server resolves it on Solana mainnet with `@solana-mobile/skr-domain` and accepts it only if it belongs to the signed-in wallet, then re-checks it periodically.

## How CoinGecko API is used

- **Endpoint:** [`/coins/markets`](https://docs.coingecko.com/reference/coins-markets). Once per UTC day the server takes the global top 100 by USD market cap plus a fixed list of Solana ecosystem tokens, merges them by CoinGecko ID and drops missing or zero caps.
- **Daily snapshot.** A Cloudflare Cron Trigger takes the snapshot at 00:05 UTC and stores it in D1. Every game that day uses the same snapshot, so all players get a fair, comparable pool. Past games keep their original snapshot for reviews.
- **Matchmaking from the data.** The server picks pairs from the snapshot: it prefers a 2× or larger gap for the opener and a pair within 15% for the final. Gaps of 2× or more are shown as a multiple, smaller gaps as a percentage.
- **Token logos** come from CoinGecko's image CDN. The release bundles the artwork for the snapshot's tokens and caches new entrants. [Artwork sources](android/token-artwork.csv)
- **The API key never ships in the APK.** The app talks only to our backend. The backend calls CoinGecko with a key stored as a Cloudflare Worker secret. No key is in this repository.
- **Attribution.** "Data provided by CoinGecko", linked to coingecko.com, appears next to the market data on the game and review screens and on the download page.

## Architecture

| Folder | What it is |
|---|---|
| `android/` | Kotlin Compose app: wallet sign-in, game, leaderboard, profile |
| `hosted/` | Production API: Cloudflare Worker + D1 database, migrations, daily cron. [Deployment notes](hosted/README.md) |
| `server/` | The same API as a Node.js + SQLite server for local development, with the shared game rules and tests. [API contract](server/README.md) |
| `scripts/`, `ops/` | APK build and signing script, optional LAN development setup |

## Run it yourself

### Judges: try the APK on an emulator

1. Start an Android emulator (API 26+).
2. Install Fake Wallet and Cap Duel:
   ```sh
   adb install fakewallet-v1-release.apk   # from the solana-mobile/mobile-wallet-adapter releases
   adb install cap-duel.apk                # from this repo's latest release
   ```
3. Open Cap Duel, tap **Sign in with Seeker**, then **Sign in** in Fake Wallet. Start a game.

### Deploy your own backend (Cloudflare free plan)

Requires Node.js 22 and a Cloudflare account.

```sh
npm ci --prefix hosted
cd hosted
npx wrangler d1 create cap-duel                     # put the database_id into wrangler.jsonc
npx wrangler d1 migrations apply cap-duel --remote
npx wrangler secret put COINGECKO_DEMO_API_KEY      # or COINGECKO_PRO_API_KEY
npx wrangler deploy                                 # set PUBLIC_ORIGIN in wrangler.jsonc to your Worker URL
```

### Run the API locally (Node.js)

```sh
cd server
cp .env.example .env        # add your CoinGecko key; no real keys are committed
npm ci --omit=dev --ignore-scripts
node --env-file=.env index.mjs
```

See [`server/.env.example`](server/.env.example) for all variables.

### Build the APK

Install the Android SDK and JDK 21 (Android Studio's bundled JDK works), then build against your API:

```sh
cd android
./gradlew :app:assembleDebug -PapiBaseUrl=https://your-worker.workers.dev
```

The release build is signed with `./scripts/build-apk.sh https://your-api-host`, which expects the project's signing key.

### Tests

```sh
node --test server/test/*.test.mjs hosted/test/*.test.mjs
```

## Credits

Market data provided by [CoinGecko](https://www.coingecko.com/?utm_source=cap-duel&utm_medium=referral). Icons by Lucide and Feather, display font Barlow Condensed; license notices ship in the APK under [`assets/licenses`](android/app/src/main/assets/licenses/). The original game specification is in [SPEC.md](SPEC.md) (in Russian).
