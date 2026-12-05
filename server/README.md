# Cap Duel server

Cap Duel runs on Node.js 22.13 or later and uses the built-in HTTP, SQLite and Ed25519 implementations. The only npm dependencies are the Solana Mobile .skr resolver and its Solana RPC client.

## Start locally

From the server directory, copy `.env.example` to `.env`, set your application's identity origin in `PUBLIC_ORIGIN` and run:

```sh
npm ci --omit=dev --ignore-scripts
node --env-file=.env index.mjs
```

The default listener is `127.0.0.1:8787`. A TLS reverse proxy can forward public requests to it. The SQLite database defaults to `data/game.sqlite`. Persist this directory across restarts and deployments. Set `DB_PATH` to use a separate absolute location. The network defaults to Solana devnet. Wallet authentication signs a message and never requests a transfer.

Each UTC day the server requests CoinGecko’s global top 100 by USD market cap and the original Solana token list from `/coins/markets`. It combines the lists by CoinGecko ID and excludes missing or zero caps. The first usable daily snapshot stays fixed for games started on that version of the pool. Existing games and reviews retain the snapshot and question sequence they originally received. The first matchup favors a 2× or larger gap. The fifth is chosen from viable pairs within 15% of each other, measured against the smaller cap. If none are available, the server chooses the closest playable pair. Set `COINGECKO_DEMO_API_KEY` or `COINGECKO_PRO_API_KEY` to use your account quota. `GET /health` returns the server time and most recent snapshot date. A new game can start when the snapshot date matches the current UTC day.

The production Seeker APK uses the hosted Worker and its managed database. [Public service and deployment](../hosted/README.md)

## HTTP contract

Requests and responses use JSON. All endpoints below use the `/v1` prefix. The LAN server accepts `Authorization: Bearer <token>`. The hosted Worker accepts `X-Cap-Duel-Session: Bearer <token>`. Errors use `{"error":{"code":"…","message":"…"}}`. All dates use UTC ISO 8601.

| Method and route | Interaction |
| --- | --- |
| POST /auth/challenge | Send `{}` for wallet-selected SIWS. Returns `challengeId` and standard `signInInput`. Send optional base58 `address` to also receive the exact UTF-8 `message` for sign-message wallets. |
| POST /auth/verify | Send `challengeId`, base58 `address`, base64 `signature` and base64 `signedMessage`. The server checks the exact SIWS bytes, Ed25519 signature, address, unused nonce and expiration. Returns `token`, `address`, `expiresAt`. |
| POST /auth/logout | Revoke this bearer token. |
| POST /visit | Record a foreground visit. Returns `{profile, weekly, activeGame}`. |
| POST /me/name | Set your own display name with `{"displayName":"Cooper"}`, `{"displayName":"your-name.skr"}` or an empty string to use your wallet address. Returns your updated profile. |
| GET /me | Read home state. Background reads do not extend a streak. |
| POST /games | Send a stable `requestId` for each start action. A retry restores the same game. An open game resumes without fetching new data. |
| GET /games/:id | Read your current game state. |
| POST /games/:id/answer | Send a one-based `index` and `tokenId`. A retry returns current state and preserves the original choice. |
| POST /games/:id/next | Send the revealed question's one-based `index`. The fifth reveal advances to the result screen. |
| GET /games/:id/review | Read completed answers, original USD values, choices and snapshot time. Today's reviews of other players unlock after the viewer completes a game today. |
| GET /leaderboard?period=week | Use `week` or `all`. Returns `rows`, `own`, `total`, `nextOffset`. Equal scores share rank. |
| GET /profiles/:address | Read profile and stats. `accuracy` is a percentage or null before a completed game. |
| GET /profiles/:address/games | Read recent games, newest first. Only an owner can see a pending game. |

Both list endpoints accept a zero-based `offset` and `limit` from 1 through 100. Game state contains `status` (active/completed), `phase` (question/reveal/result), `question` (public token metadata), `index`, `score`, previously confirmed `answers`, and the owner's current `weekly` standing. On the fifth accepted answer the server records completion and points atomically, while retaining the reveal until an explicit Next. Clients should call `POST /visit` on foreground and at the first foreground interaction after the UTC date changes.

## Player names

A wallet can choose one public display name. Nicknames are case-insensitively unique, 2–20 ASCII letters, numbers, underscores or hyphens, starting with a letter or number. The authenticated endpoint always edits the bearer wallet. Profiles and leaderboard rows return nullable `displayName` alongside the permanent wallet address.

To save a `.skr` domain, the server verifies its current owner with Solana Mobile’s resolver on mainnet. The game wallet can still sign in on devnet. Set `SOLANA_MAINNET_RPC_URL` to change the RPC from the public mainnet endpoint. An unavailable RPC returns HTTP 503 and preserves the previous name. A maintenance task rechecks domains every six hours. Public reads fall back to the wallet when the domain expires or its last successful verification is over 24 hours old. A confirmed ownership change removes the old wallet’s label. [Solana Mobile Seeker ID](https://docs.solanamobile.com/solana-mobile-stack/seeker-id)

## Verify

```sh
node --test
```

The integration tests start an ephemeral loopback HTTP listener and create disposable SQLite databases. They exercise wallet signing, session invalidation, answer replay, restart recovery, UTC boundaries, market outages, cross-account history permissions and tied leaderboard ranks.
