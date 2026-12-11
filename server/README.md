# Cap Duel server

Cap Duel runs on Node.js 22.13 or later and uses the built-in HTTP, SQLite and Ed25519 implementations. The only npm dependencies are the Solana Mobile .skr resolver and its Solana RPC client.

## Start locally

From the server directory, copy `.env.example` to `.env`, set your application's identity origin in `PUBLIC_ORIGIN` and run:

```sh
npm ci --omit=dev --ignore-scripts
node --env-file=.env index.mjs
```

The default listener is `127.0.0.1:8787`. A TLS reverse proxy can forward public requests to it. The SQLite database defaults to `data/game.sqlite`. Persist this directory across restarts and deployments. Set `DB_PATH` to use a separate absolute location. The network defaults to Solana devnet. Wallet authentication signs a message and never requests a transfer.

Each UTC day the server requests from `/coins/markets` the global top 200 by USD market cap, the top 100 of `solana-ecosystem`, the top 50 of `solana-meme-coins` and a curated Solana list (`tokenIds` in `markets.mjs`). It combines the lists by CoinGecko ID, excludes missing or zero caps, and removes members of the categories in `excludedCategories` (stablecoins, wrapped, bridged, liquid-staking, yield-bearing and tokenized assets) plus names and symbols that look like mirrors. The first usable daily snapshot stays fixed for games started that day (`<day>/pool-v2`); existing games and reviews keep the snapshot they started with. Each game is five disjoint pairs; round *n* pairs the tokens whose cap ratio falls in `BANDS[n]` (round 1: 1.25–1.5×, round 5: 1.02–1.08×), preferring a Solana token half of the time, and falls back to the closest free neighbours. Rounds 1–2 first try only tokens ranked in the top 100 (`KNOWN_RANK`, `KNOWN_ROUNDS`). Each token also carries two public card hints, `chain` and `tag` (`hintsFrom`/`withHints`, built from the `chainLists` and `tagLists` category lists; null when unknown). The Node server fetches them with the snapshot; the Worker adds them to the day's snapshot in a second cron that runs every 15 minutes until they are there. `/asset_platforms` marks each chain's own coin, which gets no chain hint. The Daily Duel draws its pairs with a random seeded by the date and stores them in `daily_duels`, so every player gets the same five duels.

Each question has a 10-second limit (`question.timeLimitMs`, `question.remainingMs`), plus 2 seconds of grace for the network. A right answer scores 100 points plus up to 50 for speed; a wrong answer, a `null` choice or a late answer scores 0. Revealed answers include `leftStats`/`rightStats` (`price`, `change24h`, `rank`), `elapsedMs`, `timedOut` and `points`. Set `COINGECKO_DEMO_API_KEY` or `COINGECKO_PRO_API_KEY` to use your account quota. `GET /health` returns the server time and most recent snapshot date. A new game can start when the snapshot date matches the current UTC day.

The production Seeker APK uses the hosted Worker and its managed database. [Public service and deployment](../hosted/README.md)

## HTTP contract

Requests and responses use JSON. All endpoints below use the `/v1` prefix. The LAN server accepts `Authorization: Bearer <token>`. The hosted Worker accepts `X-Cap-Duel-Session: Bearer <token>`. Errors use `{"error":{"code":"…","message":"…"}}`. All dates use UTC ISO 8601.

| Method and route | Interaction |
| --- | --- |
| POST /auth/challenge | Send `{}` for wallet-selected SIWS. Returns `challengeId` and standard `signInInput`. Send optional base58 `address` to also receive the exact UTF-8 `message` for sign-message wallets. |
| POST /auth/verify | Send `challengeId`, base58 `address`, base64 `signature` and base64 `signedMessage`. The server checks the exact SIWS bytes, Ed25519 signature, address, unused nonce and expiration. Returns `token`, `address`, `expiresAt`. |
| POST /auth/logout | Revoke this bearer token. |
| POST /visit | Record a foreground visit. Returns `{profile, weekly, activeGame, daily, showcase}`. `daily` is today's Daily Duel status (`available`, `active` or `completed`, with score, points, rank and `players`, the number of wallets that have finished it today). `showcase` is a hand of token cards for the home screen. Also schedules the daily Seeker Genesis Token check for this wallet. |
| POST /me/name | Set your own display name with `{"displayName":"Cooper"}`, `{"displayName":"your-name.skr"}` or an empty string to use your wallet address. Returns your updated profile. Hosted: a verified `.skr` stays; any other name is refused (`409 skr_locked`). |
| GET /me | Read home state. Background reads do not extend a streak. |
| POST /games | Send a stable `requestId`, `mode` (`free` or `daily`) and optional `kind`: `classic` (default), `meme` (five duels between Meme tokens) or `endless` (duels until the first miss, up to 100). The Daily Duel is always `classic`. A retry restores the same game. An open game resumes without fetching new data. One Daily Duel per wallet per UTC day. Hosted only: add `challenge` with a code to play that challenge's five duels. |
| POST /games/:id/challenge | Hosted only. Turns one of your finished free `classic` or `meme` games into a challenge. Returns `code`, `url` (`/c/CODE`) and `expiresAt` (7 days). Repeating it returns the same code. |
| POST /games/:id/challenge with `{to}` or `{toAddress}` | Hosted only. Sends that challenge to a friend by name (`friend.skr`, resolved on mainnet if it is not on the board yet, or a nickname) or by wallet. The friend must have played Cap Duel (`404 friend_not_playing`). Also returns `friend` (`address`, `displayName`). Limits: 10 a day (`429 invite_limit`) and one open challenge per friend (`409 invite_open`). |
| POST /friends/find | Hosted only. Send `{to}` (`friend.skr` or a nickname) to check a friend before playing the game you'll send them. Returns `friend` (`address`, `displayName`), with the same errors and limits as sending. |
| GET /inbox | Hosted only. `incoming`: challenges friends sent you by name that are still open (`from`, `kind`, `gameId` once started). `results`: friends' finished plays of your challenges in the last 7 days, with `ownPoints` and `beat`. The app checks it about once an hour for notifications; `incoming` is also on `/me` and `/visit`. |
| GET /challenges | Hosted only. Your challenges, newest first, each with your `score`, `points` and the friends' `plays`. |
| GET /challenges/:code | Hosted only. The sender (`creator`), `kind`, `expired`, whether it is your own (`own`), your own try (`played`) and everyone's `plays`. Each wallet plays a challenge once; the sender cannot play their own (`409 own_challenge`). |
| GET /games/:id | Read your current game state. |
| POST /games/:id/answer | Send a one-based `index` and `tokenId` (or `null` when the timer ran out). A retry returns current state and preserves the original choice. |
| POST /games/:id/next | Send the revealed question's one-based `index`. The fifth reveal (in Endless, the first miss) advances to the result screen. |
| GET /games/:id/review | Read completed answers, original USD values, choices and snapshot time. Today's reviews of other players unlock after the viewer completes a game today. |
| GET /leaderboard?period=week | Use `day` (today's Daily Duel), `week`, `all`, `endless-week` or `endless-all`. Endless boards rank each wallet's best run; Endless games never count on the other boards. Add `genesis=1` for Seeker Genesis holders only. Returns `rows`, `own`, `total`, `nextOffset`. Rows carry `points`, `genesis` and `badges`. Equal points share rank. |
| GET /profiles/:address | Read profile and stats. `accuracy` is a percentage or null before a completed game. `bestEndless` is the best Endless run; `badges` lists the badges earned so far, computed from the games on every read. |
| GET /profiles/:address/games | Read recent games, newest first. Each game carries `marks`, right (`true`) or wrong (`false`) for every answered round. Only an owner can see a pending game. |

Both list endpoints accept a zero-based `offset` and `limit` from 1 through 100. Game state contains `status` (active/completed), `phase` (question/reveal/result), `question` (public token metadata), `index`, `score`, previously confirmed `answers` (each with its combo `multiplier`), `kind`, `rounds` (5, or null in Endless), `combo`, `run`, and the owner's current `weekly` standing. A challenge game also carries `challenge.rival`, the sender's score. On the result the hosted API adds `challengeCode` and the player's `badges`.

**Combo.** The third and fourth right answer in a row score ×1.5, the fifth ×2; a miss resets the run. Free play uses it from 0.8.0, the Daily Duel from 11 Dec 2026 (00:00 UTC), so a day's duel is scored by one rule for everyone. Endless has no combo: it ranks by run length. On the fifth accepted answer the server records completion and points atomically, while retaining the reveal until an explicit Next. Clients should call `POST /visit` on foreground and at the first foreground interaction after the UTC date changes.

## Player names

A wallet can choose one public display name. Nicknames are case-insensitively unique, 2–20 ASCII letters, numbers, underscores or hyphens, starting with a letter or number. The authenticated endpoint always edits the bearer wallet. Profiles and leaderboard rows return nullable `displayName` alongside the permanent wallet address.

To save a `.skr` domain, the server verifies its current owner with Solana Mobile’s resolver on mainnet. The game wallet can still sign in on devnet. Set `SOLANA_MAINNET_RPC_URL` to change the RPC from the public mainnet endpoint. An unavailable RPC returns HTTP 503 and preserves the previous name. A maintenance task rechecks domains every six hours. Public reads fall back to the wallet when the domain expires or its last successful verification is over 24 hours old. A confirmed ownership change removes the old wallet’s label. [Solana Mobile Seeker ID](https://docs.solanamobile.com/solana-mobile-stack/seeker-id)

## Verify

```sh
node --test
```

The integration tests start an ephemeral loopback HTTP listener and create disposable SQLite databases. They exercise wallet signing, session invalidation, answer replay, restart recovery, UTC boundaries, market outages, cross-account history permissions and tied leaderboard ranks.
