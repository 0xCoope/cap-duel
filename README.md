# Cap Duel for Solana Seeker

**Two tokens. Which market cap is bigger?** Cap Duel is a native Android game for the Solana Seeker. Each game deals five head-to-head duels between real tokens from a daily CoinGecko snapshot, paired by the closest market caps. You get ten seconds per duel, faster right answers score more, and a Daily Duel gives every player the same five duels once a day. Sign in with your Solana wallet and climb today's, this week's and the all-time boards.

- **Download APK:** [latest release](https://github.com/0xCoope/cap-duel/releases/latest) (`cap-duel.apk`, Android 8.0+)
- **Solana dApp Store:** live since 10 Dec 2026 as `com.cooper.capduel`. On a Seeker, search **Cap Duel** in the dApp Store or open `solanadappstore://details?id=com.cooper.capduel`.
- **Website:** [cap-duel.cap-duel-hosted.workers.dev](https://cap-duel.cap-duel-hosted.workers.dev) · [Privacy Policy](https://cap-duel.cap-duel-hosted.workers.dev/privacy) · [Terms of Use](https://cap-duel.cap-duel-hosted.workers.dev/terms)
- **Demo video (2:51, build 0.9.6; the wallet approval is recorded on a Seeker):** https://youtu.be/85mRJuWzMCM
- **Live API:** [health check](https://cap-duel.cap-duel-hosted.workers.dev/health)
- **Network:** wallet sign-in uses **Solana devnet** (`solana:devnet`). Signing in and playing never sends a transaction and costs no SOL. Seeker ID (`.skr`) names and Seeker Genesis Token ownership are read from Solana **mainnet**.

<p>
  <img src="docs/screenshots/1-home.png" width="200" alt="Home screen: today's Daily Duel card, Free play, Meme only and Endless, and Challenge a friend">
  <img src="docs/screenshots/2-combo.png" width="200" alt="Duel revealed: chain and category hints, both cards flipped, the winner stamped TRUMPS and a ×2 combo">
  <img src="docs/screenshots/4-challenge.png" width="200" alt="Challenges tab: two challenges waiting with Decline and Play, and the ones you sent">
  <img src="docs/screenshots/6-badges.png" width="200" alt="Badges: 14 of 24 earned, each with the share of players who hold it">
</p>

Built for the [Long Tail hackathon](https://superteam.fun/earn/listing/long-tail-seeker-mobile-apps-with-coingecko-data) (CoinGecko API × Superteam), Seeker Mobile Apps track. This is a new project: everything here was built during the hackathon, starting 1 Dec 2026, from the official Solana Mobile Kotlin template.

## How to play

1. Install the APK and open **Cap Duel**. It opens on one real duel that you can play before signing in.
2. Tap **Sign in with Seeker** and approve the sign-in message in your wallet.
3. Play the **Daily Duel** (same five duels for every player, once per UTC day), **Free play** (as many games as you like), **Meme only** (five duels between meme tokens) or **Endless** (keep going until your first miss).
4. Two token cards are dealt side by side with their stats face down. Each card shows up to two hints: the token's home chain (Solana, Ethereum, Base, BNB Chain) and its CoinGecko category (Meme, AI, DeFi, L1, …). Tap the one you think has the bigger market cap before the 10-second fuse runs out. Both cards flip: market cap, price, 24h change and rank. The bigger cap is stamped **TRUMPS**.
5. A right pick scores 100 points plus up to 50 for speed; a miss or a timeout scores 0. **Combo:** the third and fourth right answer in a row score ×1.5, the fifth ×2, so a perfect game is worth up to 1,050. The first two duels use well-known top-100 tokens, then duels get closer as the game goes on: the first is 3–10× apart, the final duel 5–15%.
6. Home opens on today's **Daily Duel #N** card with your Daily streak and how yesterday went ("Yesterday: #4 of 21 · 4/5 · best 5/5"). After the Daily Duel the card shows your score, where you stand ("Better than 80% of players today") and a countdown to the next deal at 00:00 UTC. A Daily Duel you started has to be finished by 01:00 UTC the next day. The result screen follows your score: a strong game leads with **Share**, a weak one with **Play again** and the duels you missed, with how far apart each pair was. Open the review to see every token's price, 24h change and rank, with a link to its CoinGecko page.
7. **Challenge a friend:** tap **Challenge a friend** on the home screen and type their Seeker ID (`friend.skr`), or tap a player on the leaderboard, then play five duels and send them your score to beat. After any free game you can send it the same way, and after a challenge one tap starts a **Rematch**. Every row on the leaderboard has a challenge button, and recent rivals are one tap away in the challenge dialog. The challenge appears on their **Challenges** tab (with **Play** and **Decline**) and in a notification; when they play, you get one back with their score. The same tab keeps the challenges you sent and how each one ended. Anyone else gets a link: it opens the app directly, or a web page with the score to beat and the download. Either way your friend plays the same five duels, once, and both of you see who won.
8. **Share** your result: the post carries a link to your game, which unfurls on X and Telegram as a picture of your score card (your name, Genesis badge, the mode, and the hardest call you got right); a link to a free game is a challenge to play the same five duels. Check **Leaderboard** (opens on Today; Week and All time count Daily Duel points from 14 Dec 2026, and points from earlier games stay; plus all-time Memes and Endless boards for your best Meme only game and best Endless run; up to three badges under each name; gold, silver and bronze for the top three, and a challenge button while the board is young) and **Profile** (Daily streak, which grows with each day you play the Daily Duel, accuracy, 24 badges such as Perfect 5, On fire, Meme lord and Rival, each showing how many players hold it, a coin you pick for your player card, a history with ✓/✗ for each round, and **Share my profile**: a player card with your streak, points and badges for X). On a Seeker your Seeker ID such as `yourname.skr` becomes your name when you sign in. For privacy you can show a nickname instead (**Use a nickname instead** on your profile) and switch back with **Use my Seeker ID name**; other wallets can claim a nickname. Seeker Genesis Token holders get a foil badge. Sound, vibration, the daily reminder, challenge alerts and sign-out live under the gear, next to the Privacy Policy, the Terms of Use, **Delete my data** and a support contact; a player's card has **Report this player**.
9. Add the **Cap Duel widget** to your home screen to see your streak, today's Daily Duel and the time to the next one.

## How Solana Mobile is used

- **Official template.** The app is a native Kotlin + Jetpack Compose app scaffolded from the Solana Mobile Kotlin template (`npx solana-mobile create`). No web views or wrappers.
- **Seeker Connect / Mobile Wallet Adapter.** Sign-in uses the Seeker Connect SDK (`com.solanamobile:seeker-connect` 0.2.0). On a Seeker it targets the device's certified wallet; on any other Android phone or emulator it falls back to Mobile Wallet Adapter, so it also works with [Fake Wallet](https://github.com/solana-mobile/mobile-wallet-adapter/releases).
- **Sign In With Solana.** The server issues a one-time SIWS challenge bound to its domain. The wallet signs it, the server checks the exact message bytes, the Ed25519 signature, the nonce and the expiry, and only then opens a session for that wallet address. Game actions use that session.
- **App identity.** The server publishes Digital Asset Links at `/.well-known/assetlinks.json`, so wallets can verify that the sign-in request really comes from this app.
- **Seeker ID.** At sign-in the app reads the account label that Seeker Wallet shares through Seeker Connect; when it is a `.skr` name, it becomes the player's name. The server resolves every `.skr` on Solana mainnet with `@solana-mobile/skr-domain`, accepts it only if it belongs to the signed-in wallet, re-checks it periodically, and remembers it as the player's Seeker ID. A Seeker has one Seeker ID, so no other `.skr` can replace it, but the player can hide it behind a nickname and switch back at any time (0.9.1). Friends are challenged by their `.skr`, resolved the same way; a player who hides their `.skr` can't be found by it.
- **Seeker Genesis Token.** Within minutes of a player opening the app, then once a day per wallet (once a week for a wallet known to hold one), the server checks Solana mainnet for the token (Token-2022 group membership). A short read confirms a holder; the badge is refused or taken away only on the full check of `@solana-mobile/skr-genesis-token`. Holders get a foil "Seeker Genesis" badge on their profile and on the leaderboards.
- **Phone-native touches.** Haptics on every pick and reveal, synthesized sound effects, a home-screen widget, an optional daily reminder notification and the Android share sheet with a rendered score card.

## How CoinGecko API is used

- **Endpoint:** [`/coins/markets`](https://docs.coingecko.com/reference/coins-markets). Once per UTC day the server builds a pool from the global top 200 by market cap, the top 100 of `solana-ecosystem`, the top 50 of `solana-meme-coins` and a short list of Solana favourites (SOL, SKR, JUP, BONK, …). It merges them by CoinGecko ID and drops missing or zero caps.
- **Only real tokens.** Mirrors of other assets would make duels trivial, so the server also reads the `stablecoins`, wrapped, bridged, liquid-staking, yield-bearing and tokenized-asset categories and removes their members. A typical day leaves about 200 tokens, roughly half of them on Solana.
- **Daily snapshot.** A Cloudflare Cron Trigger takes the snapshot at 00:05 UTC and stores it in D1. Every game that day uses the same snapshot. Past games keep their original snapshot for reviews.
- **Card hints.** A second cron (every 15 minutes until the day's snapshot has them) reads 12 more `/coins/markets` category lists (`solana-meme-coins`, `ethereum-ecosystem`, `base-ecosystem`, `binance-smart-chain`, `meme-token`, `artificial-intelligence`, `gaming`, `real-world-assets-rwa`, `decentralized-finance-defi`, `exchange-based-tokens`, `layer-2`, `layer-1`) and tags each token in the snapshot with a home chain and one category. Layer-1 coins and the native coin of every chain in `/asset_platforms` (ATOM, TON, DOT) get no chain, since they are their own; a native coin with no category is tagged L1. The hints never include the cap, price or rank.
- **Matchmaking from the data.** Each duel pairs tokens whose caps sit inside the round's band: round 1 is 3–10× apart, round 2 2–3×, round 3 1.4–2×, round 4 15–40%, round 5 5–15%. Endless stays at 5–15% up to round 9, then 2–8%. Rounds 1 and 2 only use tokens ranked in CoinGecko's top 100 by market cap. The Daily Duel draws its five pairs from a seed of the date, so every player gets the same game.
- **The reveal** shows market cap, price, 24h change and market-cap rank from the same `/coins/markets` response. Gaps of 2× or more are described as a multiple, smaller gaps as a percentage.
- **Token logos** come from CoinGecko's image CDN. The release bundles artwork for common tokens and loads the rest from the CDN. [Artwork sources](android/token-artwork.csv)
- **The API key never ships in the APK.** The app talks only to our backend. The backend calls CoinGecko with a key stored as a Cloudflare Worker secret. No key is in this repository.
- **Attribution.** Following CoinGecko's attribution guide, every screen with market data shows "Data powered by" with the official CoinGecko logo from their Brand Kit (unmodified, linked to coingecko.com). The shared score image prints "Market data provided by CoinGecko".

## Architecture

| Folder | What it is |
|---|---|
| `android/` | Kotlin Compose app: wallet sign-in, game, leaderboard, profile, challenges, widget, reminder and challenge alerts |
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

Market data provided by [CoinGecko](https://www.coingecko.com/?utm_source=cap-duel&utm_medium=referral); the CoinGecko logo is used for attribution as their [brand guidelines](https://brand.coingecko.com/resources/attribution-guide) describe. Icons by Lucide and Feather, typeface Archivo (SIL OFL); sound effects are synthesized by [`tools/make_sounds.py`](tools/make_sounds.py). License notices ship in the APK under [`assets/licenses`](android/app/src/main/assets/licenses/). The original game specification is in [SPEC.md](SPEC.md) (in Russian).
