# Product

<!-- impeccable:product-schema 1 -->

## Platform

android

## Users
Owners of the Solana Seeker phone: crypto-native Solana users who open the app for one or two minutes a day, often on the move, to keep a daily streak and climb a leaderboard against other wallets. Hackathon judges (CoinGecko × Superteam "Long Tail", Seeker Mobile Apps track) evaluate it through the eyes of that player, usually on an Android emulator with a test wallet.

## Product Purpose
Cap Duel is a market-cap guessing game. Two tokens appear; the player picks the one with the bigger market cap. Five rounds per game, each closer than the last, ten seconds per answer. It turns CoinGecko market data into a quick daily ritual and teaches players where tokens really stand. Success: players come back daily (streak, Daily Duel), share results, and judges see a phone-native app that could only exist on a Solana phone.

## Positioning
Sign-in is a wallet signature (Sign In With Solana via Seeker Connect / Mobile Wallet Adapter), no accounts or transactions. Identity is the player's wallet and optional .skr Seeker ID. Matchups come from a daily CoinGecko snapshot of the long tail: the global top 200 plus the largest Solana ecosystem tokens and memes, with stablecoins and wrapped/staked/tokenized mirrors removed. Everyone plays the same Daily Duel each UTC day.

## Operating Context
- One-handed phone use, short sessions, frequent interruptions; the game must resume exactly where it stopped.
- Daily rhythm: Daily Duel (one attempt, same pairs for everyone, closed at 01:00 UTC the next day). Since 14 Dec 2026 the daily, weekly and all-time boards count Daily Duel points only; points earned before that stay. Free play, Meme only and Endless are unlimited: Memes and Endless have best-game boards, Free play keeps a personal best.
- Scoring: 100 points per correct answer plus up to 50 for speed; a late answer scores nothing; the server keeps time.
- After each answer: both market caps, the difference, price, 24h change and CoinGecko rank.
- Phone features: streak reminder and challenge alert notifications (made on the phone, no push), share-a-result image, home-screen widget, haptics and sound.

## Capabilities and Constraints
- Kotlin + Jetpack Compose, minSdk 26, targetSdk 37, package `com.cooper.seekermarketcap`; backend Cloudflare Worker + D1.
- Every surface that shows market data must carry the attribution "Data provided by CoinGecko" with a link to coingecko.com.
- The CoinGecko API key stays on the server; the app never holds it.
- Token logos come from CoinGecko image URLs at runtime, with bundled artwork as a fallback.
- Network: sign-in on Solana devnet; .skr names and Seeker Genesis Token checks read mainnet.
- UI language: English.

## Brand Commitments
- The name "Cap Duel" stays. The current chevron mark, colors and typography are not binding and may be replaced.
- Launcher icon: two stylized coins facing each other in Solana and Seeker colors, not exact copies of either logo (dApp Store safety).
- Voice: competitive and energetic but clean ("Close one!", "Streak 5"); no heavy crypto slang.

## Evidence on Hand
- Live CoinGecko data through the production Worker (https://cap-duel.cap-duel-hosted.workers.dev).
- No real players, testimonials or usage numbers yet; do not invent any.

## Product Principles
1. The duel is the product: two tokens, one decision, an honest reveal.
2. Native to the phone and to Solana: wallet identity, haptics, notifications, widget, share sheet.
3. Fair and verifiable: the server owns time, pairs and scores; the reveal shows the data behind every answer.
4. Respect a short session: one tap to play, nothing between the player and the next question.
5. Data is credited: CoinGecko attribution wherever market data appears.

## Accessibility & Inclusion
Correct and wrong states must not rely on color alone (icon and text accompany them); sound is optional and off-switchable; text meets contrast on the chosen ground; touch targets at least 48dp.
