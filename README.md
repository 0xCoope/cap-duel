# Cap Duel for Solana Seeker

Pick the cryptocurrency with the higher market cap. Each game has five matchups drawn from a daily CoinGecko snapshot. A correct pick earns one point. Sign in with a Solana wallet to play as often as you like, review past games, and see your weekly and all-time rankings. Your daily streak counts visits, even on days you don't play. [Original game specification](SPEC.md)

## Install or update on Seeker

1. Connect your phone to the same Wi-Fi network as the Mac running the game server. Keep the Mac awake while playing.
2. Open the [local APK download](http://192.168.1.126:9480/cap-duel.apk) on the phone, scan the QR code in `dist/install-on-seeker.png`, or copy `dist/cap-duel.apk` over USB. Open the APK and choose **Install** or **Update**. If Android asks, allow installation from the app you used to open the file. Install over the previous version to keep your signed-in session.
3. Open **Cap Duel**. Grant local network access if Android asks. Sign in with your Seeker wallet and approve the one-time sign-in message. The local build uses Solana devnet and the game requires no SOL. Wallets may display the local app identity as unverified.
4. Start a game, pick a token in each of the five matchups, then open your result. The leaderboard and your profile show the points you earned and your match history.

Open your own profile to set a public nickname or enter a Seeker ID such as `yourname.skr`. The server checks a .skr domain against your connected wallet on Solana mainnet. Clear the name to show your wallet address again. [Solana Mobile Seeker ID](https://docs.solanamobile.com/solana-mobile-stack/seeker-id)

The English game interface centers both token choices around a VS divider. After the server confirms a pick, a correct answer triggers a brief firework and a missed pick shakes the selected card. Android’s animation setting controls the effects. Both outcomes also appear as static text and icons. The wallet and Android manage their own confirmation and installation screens.

This APK connects to the Mac's LAN IP over HTTPS. The app trusts the local CA only for that specific host. The phone needs direct access to the Mac. Cellular connections and guest networks that isolate Wi-Fi clients won't work with the LAN build.

## Project layout

- `android/` contains the Kotlin Compose app, based on the official Solana Mobile template, with wallet sign-in through Seeker Connect.
- `server/` contains the Node.js and SQLite API, game rules, daily market snapshots and wallet authentication. [API contract and tests](server/README.md)
- `ops/` and `scripts/` contain the LAN HTTPS gateway, macOS login service and signed release build.

**Market data.** The server combines the global top 100 by USD market cap with the original Solana collection once per UTC day, removes duplicate listing IDs, and keeps historical snapshots for games in progress and past results. New games preferentially open with a twofold or larger gap and end with a pair within 15% when the snapshot allows. Gaps of 2× or more display as a multiple. Smaller gaps display as a percentage of the smaller cap. The client receives the values after each pick. The backend can use the public API or a key supplied through the variables in `server/.env.example`. For the Mac service, put the key in `~/Library/Application Support/CapDuelBeta/server.env` and rerun the install command. [CoinGecko market data](https://docs.coingecko.com/reference/coins-markets)

**Token logos.** This build bundles the CoinGecko artwork for the 126 distinct listings in its release snapshot. The app can load and cache logos for new entrants from CoinGecko. Cards and game reviews use the listing ID to choose the logo, including separate artwork for staking tokens. [Artwork sources by token](android/token-artwork.csv)

**Interface assets.** The home screen features an original coin-duel illustration. The tab bar and player screens use Lucide icons, and display headings use Barlow Condensed. The APK includes their [license notices](android/app/src/main/assets/licenses/).

**Wallet sign-in.** The server issues a one-time Sign In With Solana challenge, verifies the Ed25519 signature and creates a session for that wallet address. Game actions use that session. [Seeker Connect](https://docs.solanamobile.com/solana-mobile-stack/seeker-connect-quickstart)

## Build and run on macOS

Install Node.js with `node:sqlite` (tested on 22.23), the Android SDK, JDK 21, OpenSSL 3 and Python 3. Set `ANDROID_HOME` if your SDK is installed in a custom location. The build uses Android Studio's JDK when available. Run these commands in the project root.

```sh
python3 scripts/local-beta.py --install
./scripts/build-local-apk.sh
```

For a specific IPv4 address, pass `--ip <address>` to the Python script and the same address as the first argument to the build script. If the Mac changes IP, rerun both commands and update the app on the phone. Future updates must use the same signing key.

The service starts when the macOS user logs in. The SQLite database, APK signing key, TLS keys and service log live under `~/Library/Application Support/CapDuelBeta/`. Back up this directory when moving the project to a different Mac.

```sh
# Check this installation.
curl --cacert "$HOME/Library/Application Support/CapDuelBeta/tls/ca.pem" https://192.168.1.126:9443/health
# Stop the login service.
launchctl bootout "gui/$(id -u)/com.cooper.capduel.beta"
```

For a publicly accessible deployment, host the API and its persistent database behind HTTPS. Pass `-PapiBaseUrl` and `-PauthOrigin` to Gradle when building for that host, and set the server's `PUBLIC_ORIGIN` to match the app identity origin.
