---
name: Cap Duel
description: Market-cap duels dealt as printed stat cards on a graphite play mat.
colors:
  mat: "#2C2D30"
  mat-deep: "#222326"
  mat-shade: "#1B1C1E"
  mat-line: "#44464B"
  on-mat: "#FFFFFF"
  on-mat-soft: "#C9CBCF"
  paper: "#F2F2F0"
  paper-shade: "#E2E4E8"
  ink: "#14161A"
  ink-soft: "#4A505C"
  foil: "#C9CED6"
  signal: "#FFD400"
  red: "#E5322D"
  red-ink: "#C21F1A"
  shadow: "#0A0A0B"
  teal: "#14D3A4"
  pink: "#F2466B"
  bronze: "#D08A4E"
typography:
  display:
    fontFamily: "Archivo Italic"
    fontSize: "88sp"
    fontWeight: 900
    lineHeight: "84sp"
    letterSpacing: "-1sp"
    fontVariation: "'wght' 900, 'wdth' 62"
  headline-large:
    fontFamily: "Archivo Italic"
    fontSize: "44sp"
    fontWeight: 900
    lineHeight: "44sp"
    letterSpacing: "-0.5sp"
    fontVariation: "'wght' 900, 'wdth' 62"
  headline-medium:
    fontFamily: "Archivo Italic"
    fontSize: "34sp"
    fontWeight: 900
    lineHeight: "36sp"
    letterSpacing: "-0.3sp"
    fontVariation: "'wght' 900, 'wdth' 62"
  headline-small:
    fontFamily: "Archivo Italic"
    fontSize: "26sp"
    fontWeight: 900
    lineHeight: "28sp"
    fontVariation: "'wght' 900, 'wdth' 62"
  title-large:
    fontFamily: "Archivo"
    fontSize: "19sp"
    fontWeight: 700
    lineHeight: "25sp"
    fontVariation: "'wght' 700, 'wdth' 100"
  title-medium:
    fontFamily: "Archivo"
    fontSize: "16sp"
    fontWeight: 600
    lineHeight: "22sp"
    fontVariation: "'wght' 600, 'wdth' 100"
  body-large:
    fontFamily: "Archivo"
    fontSize: "16sp"
    fontWeight: 400
    lineHeight: "24sp"
  body-medium:
    fontFamily: "Archivo"
    fontSize: "14sp"
    fontWeight: 400
    lineHeight: "20sp"
  body-small:
    fontFamily: "Archivo"
    fontSize: "12sp"
    fontWeight: 400
    lineHeight: "17sp"
  label-large:
    fontFamily: "Archivo"
    fontSize: "15sp"
    fontWeight: 600
    lineHeight: "20sp"
  label-medium:
    fontFamily: "Archivo"
    fontSize: "12sp"
    fontWeight: 600
    lineHeight: "16sp"
    letterSpacing: "0.2sp"
  label-small:
    fontFamily: "Archivo"
    fontSize: "11sp"
    fontWeight: 500
    lineHeight: "15sp"
    letterSpacing: "0.2sp"
  tag:
    fontFamily: "Archivo"
    fontSize: "11sp"
    fontWeight: 700
    lineHeight: "14sp"
    letterSpacing: "1sp"
    fontVariation: "'wght' 700, 'wdth' 75"
rounded:
  facedown: "3dp"
  genesis: "4dp"
  tag: "5dp"
  stat-row: "6dp"
  chip: "7dp"
  stamp: "8dp"
  mini-card: "10dp"
  window: "12dp"
  button: "14dp"
  card: "18dp"
  score-card: "20dp"
  pill: "50%"
spacing:
  hairline: "1dp"
  xs: "4dp"
  card-gap: "6dp"
  sm: "8dp"
  card-inset: "10dp"
  md: "12dp"
  lg: "16dp"
  gutter: "18dp"
  page-bottom: "24dp"
components:
  button-primary:
    backgroundColor: "{colors.signal}"
    textColor: "{colors.ink}"
    typography: "{typography.headline-small}"
    rounded: "{rounded.button}"
    height: "56dp"
  button-primary-disabled:
    backgroundColor: "{colors.mat-shade}"
    textColor: "{colors.on-mat-soft}"
  button-secondary:
    backgroundColor: "transparent"
    textColor: "{colors.on-mat}"
    typography: "{typography.label-large}"
    rounded: "{rounded.button}"
    height: "52dp"
  button-text:
    textColor: "{colors.on-mat}"
    typography: "{typography.label-large}"
    height: "48dp"
  trading-card:
    backgroundColor: "{colors.paper}"
    textColor: "{colors.ink}"
    rounded: "{rounded.card}"
    padding: "10dp"
  paper-panel:
    backgroundColor: "{colors.paper}"
    textColor: "{colors.ink}"
    rounded: "{rounded.card}"
    padding: "16dp"
  tag:
    backgroundColor: "{colors.signal}"
    textColor: "{colors.ink}"
    typography: "{typography.tag}"
    rounded: "{rounded.tag}"
    padding: "3dp 7dp"
  tag-missed:
    backgroundColor: "{colors.red}"
    textColor: "{colors.on-mat}"
  stamp:
    backgroundColor: "{colors.signal}"
    textColor: "{colors.ink}"
    rounded: "{rounded.stamp}"
    padding: "3dp 12dp"
  vs-seal:
    backgroundColor: "{colors.signal}"
    textColor: "{colors.ink}"
    rounded: "{rounded.pill}"
    size: "54dp"
  card-back:
    backgroundColor: "{colors.mat-deep}"
    textColor: "{colors.signal}"
    rounded: "{rounded.mini-card}"
  nav-bar:
    backgroundColor: "{colors.mat-shade}"
    textColor: "{colors.on-mat-soft}"
    typography: "{typography.label-medium}"
    height: "58dp"
  nav-item-active:
    backgroundColor: "{colors.signal}"
    textColor: "{colors.ink}"
    rounded: "{rounded.pill}"
  segmented-selected:
    backgroundColor: "{colors.signal}"
    textColor: "{colors.ink}"
    rounded: "{rounded.mini-card}"
---

# Design System: Cap Duel

Source of truth: `android/app/src/main/java/com/cooper/seekermarketcap/Theme.kt` (`Ink`, `CardFace`, `LabelFace`, `UiFace`, `gameTypography`). Recorded from the shipped 0.6.0 build. If the code and this file disagree, the code wins, and this file should be updated to match it.

## Overview

**Creative North Star: "Stat Card Showdown"**

Every duel is two collectible stat cards dealt onto a graphite play mat. Things on the mat are physical objects: printed paper cards with a foil-silver edge, card backs with a lattice and a yellow CD monogram, a round VS seal, a rubber TRUMPS stamp. The mat is the screen and never gets covered by a "surface". Anything you read sits either directly on the mat in white, or on paper in ink.

Signal yellow means "your move" or "you won": the primary button, the selected tab, a right pick, the stamp. Red only marks a wrong play or an error. Type has two voices from one variable family. Names, numbers and headlines are printed in Archivo at black weight, extra-condensed width and italic. Everything you read is in Archivo at regular width.

**Key Characteristics:**
- A graphite radial mat (lit at 38% height, darker toward the edges) under every screen, the share card and the widget.
- Paper cards with an 18dp die-cut corner, a 1.5dp foil edge and a soft near-black shadow.
- Signal yellow for exactly one next action per view, plus win states.
- Stats print face down as hatched bars and flip over on reveal.
- Sound and haptics on every decisive beat, and both can be switched off.

## Colors

A neutral graphite field with one hot accent, plus paper and ink for content. (The mat was royal blue #2340FF until 10 Dec 2026; the owner asked for a neutral grey, and graphite was chosen over a mid grey #55585E because paper and yellow stand out most on it.)

### Primary
- **Graphite Mat** (`mat`): the play mat, the score-card header band, the selected reminder hour, focused fields, the notification accent color.
- **Mat Deep** (`mat-deep`): the mat's edge falloff, card backs, face-down stat bars.
- **Mat Shade** (`mat-shade`): the bottom navigation, segmented-control trays, the fuse track, disabled primary buttons.
- **Mat Line** (`mat-line`): hatching on card backs and face-down stats, inactive pager dots, disabled outline borders (2.7:1 on mat-shade, used for disabled states only).

### Secondary
- **Signal Yellow** (`signal`): primary buttons, the active nav pill, the selected segment, the VS seal, the TRUMPS stamp, right-pick chips, the picked-card edge, the fuse fill, the PERFECT/FINAL label on the score card. Ink on signal: 12.7:1.

### Tertiary
- **Foul Red** (`red`): fills only, for a wrong pick: the missed-card edge, missed round chips, the error panel edge, the fuse in its last 3 s. White on red measures 4.35:1, below AA for small text, so white on red is for icons (the Close glyph) only. Text on a red fill uses red-ink (`#C21F1A`, about 6:1 with white), as the missed "Your pick" tag does.
- **Red Ink** (`red-ink`): red text on paper ("Not this time", errors, negative 24h change), 5.35:1 on paper.

### Neutral
- **On Mat** (`on-mat`): headlines and primary text on the mat (6.5:1 on mat, 9.3:1 on mat-deep).
- **On Mat Soft** (`on-mat-soft`): secondary text on the mat, the attribution line, inactive nav labels (4.78:1 on mat).
- **Paper** (`paper`): card stock for trading cards, panels, list rows and dialogs.
- **Paper Shade** (`paper-shade`): the market-cap stat strip, the unplayed round chip, the art-window falloff, avatar tiles.
- **Ink** (`ink`): text on paper and on yellow (16:1 on paper).
- **Ink Soft** (`ink-soft`): secondary text and stat labels on paper (7.2:1).
- **Foil** (`foil`): the card edge, the art-window border and halftone dots, dividers on paper. Decorative only, never text (1.4:1 on paper).
- **Shadow** (`shadow`): ambient and spot color for every elevation, a near-black #0A0A0B one step below the mat.

### Plate colors (0.7)
- **Teal** (`teal`) and **Pink** (`pink`): the two launcher coins. Fills only, always under ink: coin avatar plates, badge plates, the accuracy bar. Never text, never a button.
- **Bronze** (`bronze`): the #3 podium plate. Gold is signal yellow and silver is foil, each as a light-centred gradient with a 1.5dp ink ring.

### Named Rules
**The One Hot Color Rule.** Signal yellow marks the single next action on a view and the win states. Two yellow buttons never share a view: a second action is the outlined white secondary.

**The Red Means Wrong Rule.** Red appears only for a wrong pick, an error or the last three seconds of the fuse. It never decorates. A loss is always shown with a word or an icon alongside the red (Close glyph, "Not this time", "Time's up").

## Typography

**Display Font:** Archivo Italic, variable (`res/font/archivo_italic.ttf`), as `CardFace` at wght 900, wdth 62
**Body Font:** Archivo, variable (`res/font/archivo.ttf`), as `UiFace` at wdth 100, wght 400/500/600/700
**Label Font:** Archivo as `LabelFace` at wdth 75, wght 700/800

**Character:** It reads like a printed trading card. The black, extra-condensed italic is the numbers and names printed on the card face, and the regular-width roman is the rules text on the back.

### Hierarchy
- **Display** (CardFace, 88/84sp): the score on the result card only.
- **Headline** (CardFace, 44, 34 and 26sp): screen titles ("Which cap is bigger?"), the points total, panel titles ("Daily Duel", the verdict). `cardStyle` sizes for inline card printing: token symbol 28sp (auto-shrinks to 14), the market-cap value 19sp, other stats 14sp, button labels 21sp, the wordmark 25sp, the VS seal 22sp, the stamp 24sp.
- **Title** (UiFace 700 19sp, 600 16sp): section headers on paper ("Feel", "Daily reminder") and list-row names.
- **Body** (UiFace 400, 16, 14 and 12sp): explanations, the comparison sentence, the detail lines.
- **Label** (UiFace 600/500, 15, 12 and 11sp): button labels for secondary and text actions, nav labels, the attribution line.
- **Tag** (LabelFace 700, 11sp, +1sp tracking, uppercase): stat labels (MARKET CAP, POINTS) and state tags. On the card face the stat label is 11sp with +0.5sp tracking; values are 16sp CardFace, the market cap 22sp.

### Named Rules
**The Printed Number Rule.** A number that matters (score, points, cap, price, rank, seconds, streak) is set in CardFace. Running text and controls are set in UiFace. Don't set sentences in CardFace beyond one short headline line.

## Layout

The app is a single column, edge to edge, inside `WindowInsets.safeDrawing`. Scroll pages use an 18dp side gutter, 8dp top and 24dp bottom padding, with a 16dp vertical rhythm between blocks. Panels pad 16dp inside with 8dp between lines. The play screen uses a 16dp gutter and fills the viewport (`SpaceBetween`): the header row (round pips left, points right, min 40dp), the fuse, the question, then the two cards side by side with a 12dp gap. The cards are each about 46% wide, with an aspect ratio of 0.5 on viewports taller than 720dp and 0.58 otherwise, tilted +1.5° and -1.5° toward each other. The VS seal sits 64dp down over the gap. The verdict, the next action and the attribution line are pinned to the bottom above the nav. Card interiors pad 10dp with 6dp between rows.

## Elevation & Depth

Depth is physical. Paper objects cast a soft near-black shadow (Compose `shadow`, ambient and spot `shadow`) onto the mat. Nothing is glassy or blurred, and nothing glows. The mat itself has a radial light falloff instead of a shadow.

### Shadow Vocabulary
- **List row** (4dp): leaderboard and history rows (8dp for your own row), the error banner.
- **Button / small object** (6dp): the enabled primary button, the stamp, the token logo inside the art window, mini logo cards.
- **Card at rest** (8dp): trading cards, paper panels, the VS seal.
- **Winner lift** (8 → 18dp): the winning card during the reveal.
- **Score card** (12dp): the result card, tilted -1.2°.
- **Share bitmap**: a dark offset shadow (+8, +22 px, `#0A0A0B` at 40% alpha) under the printed card.

### Named Rules
**The Shadow Rule.** Every shadow uses `Ink.shadow` (#0A0A0B), so cards read as sitting on graphite felt. A disabled primary button drops its shadow to 0.

## Shapes

Everything has die-cut rounded corners and there are no sharp rectangles. The family: 18dp for cards and panels, 20dp for the score card, 14dp for buttons, list rows and segmented trays, 12dp for art windows and error banners, 10dp for mini cards, segments and hour tiles, 7–8dp for round chips and the stamp, 4–5dp for tags and pips, and full pills for the nav highlight, the fuse and the VS seal. Paper always carries a 1.5dp edge (foil at rest, yellow 3dp when picked, red when missed or erroring). Flat yellow and red pieces carry a 1–2.5dp ink stroke (round chips, the stamp, the VS seal). Small tilts (-12° to +10°) are part of the language for dealt objects, never for text blocks or controls.

## Components

### Buttons
- **Primary** (`PrimaryAction`): a full-width signal-yellow slab, 56dp minimum, 14dp corners, a 6dp shadow, with a CardFace 21sp label. Disabled: mat-shade fill, on-mat-soft label, no shadow. Loading uses a disabled state with a progress label ("Waiting for wallet…").
- **Secondary** (`SecondaryAction`): an outlined 1.5dp white border on the mat, transparent, 52dp, with a UiFace label-large label. Disabled: the border turns `mat-line` and the label `on-mat-soft`.
- **Chip** (`ChipAction`, 0.9.4; replaced the underlined `TextAction`): a soft filled chip for the side roads, 48dp minimum, 12dp corners, no border, an 18dp Lucide glyph before a label-large label. On paper it is `paper-shade` with ink; on the mat it is `mat-line` with on-mat. Disabled fades to 60%. A lone chip is centred (`CenteredChip`); two or three share a line in equal widths (`ChipRow`), and three to a line run `compact` (8dp sides, 16dp glyph) so "Play again" fits a 400dp phone. Used for Today's board, From the board / Send app link, Share / Review / Board under a result, Rate it on the dApp Store, How to play on sign-in, Skip in the walkthrough, Use a nickname / Type a name instead, Notify me when they play, Decline, and All N challenges. Dialog buttons (Cancel, Share a link instead) stay Material text buttons.
- **Pressed:** Material ripple on buttons. Trading cards scale to 0.96.

### Trading Card (signature)
A paper card with an 18dp corner. From the top: the token symbol (CardFace 28sp), an art window (12dp, radial white to paper-shade with a foil halftone denser toward the corners) holding the 64dp CoinGecko logo on a 6dp shadow, the token name (label-medium, ink-soft), the hint chips, then four stat rows: MARKET CAP on a paper-shade strip, then PRICE, 24H and RANK.
- **Idle:** stats print face down as mat-deep bars hatched in mat-line (58×15dp for the cap, 40×11dp for the others), with a foil edge 1.5dp.
- **Pressed:** scale 0.96.
- **Picked:** a 3dp signal edge and a "Your pick" tag top-right.
- **Missed:** a red edge and a red-ink "Your pick" tag (white text, about 6:1).
- **Winner:** the TRUMPS stamp lands over the art window, and the card lifts, straightens and comes to the front.
- **Disabled:** not clickable after a pick, while a pick is locking in, or while busy. It looks unchanged and the body line says "Locking in your pick…".
- **Hint chips:** up to two LabelFace 10sp uppercase stamps under the name, visible before the reveal: the home chain outlined in ink-soft (SOLANA, ETHEREUM, BASE, BNB CHAIN) and the CoinGecko category filled paper-shade (MEME, AI, DEFI, L1, …). Each shrinks with an ellipsis rather than wrapping. Nothing is drawn when the snapshot has no hints.
- **Accessibility:** one merged description: name, symbol, hints, cap, "Bigger", "Your pick".

### Reveal Motion
One `Animatable` drives 0 → 1 over 1300ms, linear; each beat applies its own ease-out inside its segment, so every beat is visible at full length. The beats are segments of that progress:
- **Stats flip** (0–0.56): staggered X-axis flips (camera distance 14). MARKET CAP 0–.30, PRICE .10–.40, 24H .18–.48, RANK .26–.56. Each turns face up at its halfway point.
- **Cap count-up** (0–0.55): the displayed cap runs from 35% to 100% of its value with a cubic ease-out.
- **Stamp** (0.5–0.8): rotated -9°, scaling from 1.9 to 1.0 with a cubic ease-out, fading in by its midpoint. It lands along the bottom of the winner's art window, below the logo, so the token stays in view.
- **Foil sheen** (0.55–1): a white-to-foil diagonal band sweeps once across the winning card as the stamp lands.
- **Winner lift** (0.45–0.85): translate -10dp, scale +3%, tilt to 0°, shadow 8 → 18dp, z on top.
- **Reduced motion:** when `ValueAnimator.areAnimatorsEnabled()` is false, the progress snaps to 1. A resumed reveal starts at 1.
- **Elsewhere:** onboarding pages slide in a quarter-width and fade over 320ms, and fade out over 160ms.

### Sound & Haptics (`GameFeel`)
Synthesized WAVs in `res/raw` (made by `tools/make_sounds.py`), played on a SoundPool with game usage:
- **Tap:** a card is played. Haptic: VIRTUAL_KEY.
- **Tick:** at 3, 2 and 1 s left. Haptic: CLOCK_TICK.
- **Correct / Wrong:** when the stamp lands (progress 0.5); immediately when motion is reduced. Haptic: CONFIRM / REJECT on API 30+, VIRTUAL_KEY / LONG_PRESS below.
- **Finish:** once, on the result screen. Haptic: LONG_PRESS.
- **Combo:** a right answer at ×1.5 or ×2 plays the Correct chime pitched up (1.25×) with the Finish sound under it at 55%. Haptic: LONG_PRESS.

Sound and haptics have separate switches in Profile → Feel, persisted.

### Play-Mat Pieces
- **VS Seal:** a 54dp yellow disc, a 2.5dp ink ring, rotated -10°, an 8dp shadow, hidden from accessibility.
- **Fuse Bar:** a 10dp pill on a mat-shade track. The fill is signal and turns red at 3 s or less. The seconds counter is in CardFace 22sp (yellow when urgent). After a pick it freezes at the time you played.
- **Round Pips:** five 19×27dp mini cards. Played rounds are yellow with a Check or red with a Close, the current round is a card back with a yellow frame, and future rounds are card backs at 45% alpha with a mat-line frame.
- **Card Back:** mat-deep with a mat-line lattice, a foil edge, an inset frame (yellow by default) and a CD monogram in CardFace.
- **Endless counter:** replaces the pips in Endless: "ROUND" in LabelFace and the number in CardFace 26sp signal. The points slot shows the run ("3 IN A ROW").
- **Daily Duel card** (Home, first on the page since 0.9.2): a paper card with a mat band "DAILY DUEL #N · DEC 12" and the Streak flame. Not played: the VS burst, "Today's five duels", the yesterday line, then the one yellow "Play Daily Duel". Played: the score in display, points, standing, the Next duel line, the yellow "Share today's result" and the secondary "Today's board". The fanned hand and the title show only while Home loads.
- **Mode tiles** (Home, under the Daily Duel card): since 0.9.2 one compact row of three paper tiles, Free play, Meme only and Endless, each with its cover scaled into a 58dp box and a one-word title. Free play: two paper cards with the VS seal. Meme only: two thick coins with the real BONK and WIF logos from CoinGecko, leaning on each other over a dark shadow (flat color, ink outlines). Endless: a glossy infinity tube, cyan → blue → violet → hot orange, with a highlight and a soft shadow (`ModeArt.kt`).
- **Daily Duel mark** (Home, Daily Duel panel): a comic VS burst. Red/orange/yellow jagged blast, halftone dots, speed lines, two shooting stars, the letters V (red) and S (blue into red) in CardFace with an ink outline and drop.
- **Fanned Hand:** five 78×108dp mini logo cards fanned at 8° steps from a bottom pivot, with the middle card on top. The line-up is fixed by the server (`showcaseIds`): SOL, SKR, ETH (centre), BTC, PEPE.

### Cards / Containers
- **PaperPanel:** paper with an 18dp corner, an 8dp shadow, 16dp padding and a foil edge. The edge becomes signal for a right verdict and red for a wrong one or an error.
- **Profile token card** (0.9.5): the profile reads as a token's card. Paper, 20dp corner, a mat header strip ("YOUR CARD" or "PLAYER CARD", and "#N THIS WEEK" in signal for your own when ranked). The 88dp coin beside the CardFace name (30sp), the short wallet and the Genesis foil; the name controls stay under it. A showcase: paper-shade tray with the three rarest badges held (50dp pins, the name, "N% have it"). The DAY STREAK strip in ink: flame, label, the streak in signal CardFace, then the last seven UTC days as 20dp dots (signal for a Daily played, mat-line for none, today ringed) with narrow weekday letters, and "Play today's Daily to keep it." for your own when today is still open. Then label-value rows: BEST STREAK, POINTS, POINTS THIS WEEK (own), GAMES, ACCURACY (a 5dp teal bar), PERFECT GAMES, ENDLESS BEST. The shared player card draws the same coin left of the name.
- **Player Card** (Home): the player's own collectible card, paper with a foil edge and a +0.8° tilt. Avatar, display name (or short wallet), the Genesis foil badge for holders, then label-value stat rows printed like a token's: DAY STREAK (highlighted strip), POINTS THIS WEEK, WEEKLY RANK. Tapping it opens Profile.
- **Score Card:** a 20dp corner, a 12dp shadow, a -1.2° tilt and a mat header band (mode label in white, PERFECT/FINAL in signal). The score is in display, the round chips (34×44dp, 7dp) sit below, then a foil divider, then stats, then attribution on paper.
- **List rows:** paper with a 14dp corner and a 4dp shadow, 60–64dp minimum. A rank block (paper-shade; gold, silver and bronze plates with an ink ring for 1–3), a 34dp avatar, a name, then CardFace points. Your own row reads "You · @name", has a signal edge and an 8dp shadow.
- **Coin avatar** (`AvatarArt.kt`, 0.9.5; replaced the identicon): the player is a token, so their face is a minted enamel coin on the badge pins' 100-unit grid: a colored plate (signal, teal, pink, bronze, foil gradient or mat), an inner minted ring, a white shine arc across the top, an ink emblem with white fills and one accent, a 4.5u ink rim and a soft drop shadow. Sixteen emblems: twelve free (rocket, moon, bolt, wave, bull, whale, chart, planet, eye, cards, swords, star) and four earned with a badge (crown: Meme lord, flame: On fire, trophy: Podium, gem: Seeker Genesis). Seeker Genesis holders get a holographic rim (foil → white → mint → rose). Until a player picks one, emblem and plate come from the wallet address. Sizes: 88dp on the profile card, 46dp on the Home card, 40/36dp in challenges, 34dp in board rows, 180px on the shared card.
- **Coin picker** (own profile, tap the coin or its ink pencil disc): a paper bottom sheet. An 84dp preview beside "Your coin", then "Emblem", a 4×4 grid of 54dp coins on the chosen plate (the chosen one ringed 3dp ink; an earned emblem not yet earned at 30% with an ink lock disc, and a tap says which badge unlocks it), then "Color", six 38dp plates, then "Save coin" (signal) and, when a coin is picked, a "Use my wallet's coin" chip. Saved on the server (`POST /v1/me/avatar`), so everyone sees it.
- **History row:** Daily tag and date, five 18dp round squares (signal with Check, red with Close, paper-shade with a foil edge if not played), then score in CardFace and points in LabelFace.
- **Invite panel** "Bring a rival" (Home, above the Player Card, when no game is waiting; Leaderboard, while fewer than 10 players): a PaperPanel with a signal edge. On the left a friends drawing, two player tokens (teal and pink, head-and-shoulders in paper, ink outlines) over a shadow with a signal "+" sticker; on the right the title and one line. Then "Challenge a friend" (the .skr finder) and the link "Send the app link instead". Since 0.9.2 the panel edge is foil and the button is the outlined secondary, so the Daily Duel keeps the only yellow on Home. Since 0.9.3 the line reads "Challenge any Seeker by their .skr name, or pick a rival from the leaderboard." and, on Home only, a second link "Pick a rival from the board" opens the All time board (a store review asked to play other Seekers, not only friends). Since 0.9.4 the two links are paper chips in one row: "From the board" (trophy) and "Send app link" (share); on the Leaderboard only "Send the app link", centred.
- **Badge pins** (`BadgeArt.kt`): every badge is an enamel pin with its own die-cut silhouette on a 100-unit grid, a colored plate, a 4.5u ink rim, an inner white shine and a soft drop shadow. First duel: teal coin "1". Perfect 5: signal star "5". On fire: pink flame with a signal core. Streak 3 / 7: bronze / silver shield. Podium: mat hexagon with silver-gold-bronze steps. Meme lord: pink crown with signal jewels. Quick draw: teal rounded tile with a white bolt. Endless 10: mat ticket with a signal ∞. Rival: red scalloped seal "VS". Seeker Genesis: holographic cut gem. Locked: the same silhouette in paper-shade with a foil rim and a "?". One drawing serves the profile (56dp, rows of four), the result panel (52dp), leaderboard rows (24dp, up to three) and the shared player card.
- **Badges section** (0.9.5, 24 badges): "Badges" and "N/24" in CardFace, then a paper-shade "Next: Regular · 3/5 games" row with a 5dp ink bar (the counted badge closest to done; a tap opens it). Groups, each a label-small title and rows of four 54dp pins: Daily (Streak 3, Streak 7, Top 10, Podium), Skill (Photo finish, Hat trick, On target, Quick draw, On fire, Perfect 5), Games (First duel, Regular, 1K club, Veteran, 10K club), Modes (Long tail, Meme fan, Meme lord, Endless 10), Friends (Show-off, Challenger, Game on, Rival), Seeker (Seeker Genesis). Under each pin its name (bold, up to two lines) and one caption: "N% have it" when earned, "3/5" over a 4dp bar when counted, else the short goal ("Win round five"). A tap opens the badge card: a paper bottom sheet with the 120dp pin (38% when locked), the title in CardFace, an Earned (signal) or Locked (paper-shade) tag, how to earn it, an 8dp progress bar with "1/3 in a row", "Held by N% of players", and for the four coin badges which coin it unlocks. Badges are sticky on the server: once earned, kept.
- **New badge panel** (result): a PaperPanel with a signal edge, a "New badge" tag, a 52dp pin, the title and how it was earned. When a game earns nothing new, the result instead shows "Next badge: X · 3/5 games" on the mat with a 4dp signal bar.
- **Badge news** (Home, 0.9.5): badges held that this phone has not shown yet (on the first 0.9.5 run, the new ones earned from past games; later, ones earned without a result, like a share), once: a signal-edged panel with "N new badges", up to five 48dp pins, their names, "See your badges" and a Dismiss chip. Badges already shown on a result are left out.
- **Rival panel** (challenge result, first on the page): the headline "You win the challenge!" / "@name wins this one" / "It's a tie", then you and the sender with score and points; signal edge for a win, red for a loss.
- **Next duel line:** Calendar glyph, "NEXT DUEL IN" in LabelFace and the time in CardFace 18sp (ink on paper, signal on the mat). It ticks each minute and refreshes Home when 00:00 UTC passes.

### Chips & Tags
- **Tag:** an uppercase LabelFace stamp on signal with a 5dp corner (red for a miss). Only for state or mode: Your pick, Daily, Daily Duel, Meme only, Endless, Challenge, +points, Time's up, Right pick.
- **Combo chip:** a pink Tag, "COMBO ×1.5" or "COMBO ×2", between the verdict and the time.
- **Genesis Badge:** a foil gradient (foil → white → foil → #B8BEC8) with a 1dp ink-soft stroke and a 4dp corner, "SEEKER GENESIS" or "GENESIS".
- **Streak Chip:** a mat-shade pill with a yellow flame, the count in CardFace and "days" in label-small.
- **Filter chip** ("Misses only"): Material FilterChip, mat-shade with an on-mat-soft border, signal when selected.

### Inputs / Fields
- **Display-name dialog:** a paper container with an outlined field and 12dp corners. Focused border, label and cursor are mat. The error line is in red-ink. The Save button is signal with ink text, the single next action. Without a name the title reads "Claim your name".
- **Switches:** checked uses a signal thumb on a mat track. Unchecked uses an ink-soft thumb on paper-shade.

### Navigation
A bottom bar on mat-shade, edge to edge, padded by the bottom safe-drawing inset. It has four tabs since 0.9.4 (Play, Challenges, Leaderboard, Profile), each 58dp minimum, with a 22dp Lucide-derived vector glyph and a label-medium label. Active: a signal pill behind an ink glyph, and an on-mat label. Inactive: on-mat-soft. The tabs are disabled while busy. The leaderboard switch (Today, Week, All time, Memes, Endless; 0.9.2) is a mat-shade tray of five equal segments with a signal selected segment. Memes and Endless are all-time boards of each wallet's best game or run, and their rows read BEST instead of PTS. Under a large system font a label steps down (to 10sp at least) rather than wrapping or breaking. System Back returns to Home from any other view and closes onboarding (`BackHandler`). Loading is a 3dp signal `LinearProgressIndicator` under the status bar, and a 3dp spacer holds the same space when idle. Errors show as a red-edged paper banner with "Try again", announced as a polite live region. Your own Profile carries a 48dp gear (Lucide settings) in the top bar; it opens Settings (Feel, Daily reminder, How to play, Sign out) and keeps the Profile tab selected. Since 0.9.3 Home carries a 48dp help glyph (Lucide circle-help, on-mat, TalkBack "How to play") in the same top-bar slot; it opens the walkthrough, now four pages (the fourth, "Play any Seeker.", with the friends drawing). Above the rows the Leaderboard shows a small duel hint: the row's swords glyph in a 30dp on-mat-soft outlined box beside "Tap the swords next to a player to challenge them.", only when other players are listed.

**Challenges tab (0.9.4).** Lucide users glyph. The number of open challenges sent to you rides the glyph's top-right corner as a red-ink pill with an on-mat count (9+ past nine), ringed in mat-shade, read by TalkBack as "N waiting". The screen: Title "Challenges"; "For you" with the count in an on-mat tag, then one card per open challenge (signal-edged paper: avatar, "X challenged you", score and points to beat, time left, a paper Decline chip and a mat Play button with the swords); "New challenge" (yellow only when nothing waits, else outlined) and a chip row From the board / Send app link; "Sent", one paper row per friend (avatar, name, how it went, a status tag, chevron) with tags WAITING and PLAYING (paper-shade, ink), YOU WON (signal, ink), THEY WON (red-ink, on-mat), TIE, DECLINED and EXPIRED (paper-shade, ink-soft); every player who took a challenge from its link gets a named row too, its line ending "via link"; a link no one has played yet has no rival and is not listed; it appears, named, once someone plays it (Dima, 14 Dec: every row should say who it is against, and unplayed links, mostly results shared with Share, are hidden). A row opens the challenge, whose bottom button reads "All challenges" and returns to the tab. Home shows two incoming challenges and, past two, a centred chip "All N challenges". The sent list left the Profile.

### Attribution (`SourceLine`)
Every view that shows market data carries a centred attribution, per CoinGecko's attribution guide: "Data powered by" in label-small, then the official CoinGecko lockup from their Brand Kit, unmodified, 17dp tall (`coingecko_lockup_on_dark` with a white wordmark on the mat, `coingecko_lockup_on_light` with a dark wordmark on paper). Text and logo form one 40dp link target to coingecko.com with UTM referral parameters. The snapshot time follows once revealed; the row wraps on narrow screens. It appears on the play screen (above the nav), the score card, the review and the leaderboard. The share bitmap prints "Market data provided by CoinGecko".

### Off-app surfaces
- **Widget** (`res/layout/duel_widget.xml`): the mat as a radial drawable with 24dp corners and 16dp padding. Wordmark, streak and headline are printed as CardFace bitmaps. The detail line is a 13sp on-mat-soft TextView. A flexible spacer anchors the 48dp signal button to the bottom; its label is printed as a CardFace bitmap too, so no system font shows.
- **Share card** (`Share.kt`): a 1080×1350 bitmap drawn at runtime. The mat, a CardFace wordmark, a paper score card tilted -1.5° with a mat header band (the mode: Daily Duel #N, Free play, Meme only, Endless), the player's name or .skr with the Genesis foil tag, round chips with a drawn check or cross, "HARDEST CALL · X% APART" with the pair, then the tagline, x.com/0xC00per and the CoinGecko credit.
- **Link preview** (`Share.kt`, uploaded with the share; `/og.jpg` for the site): a 1200×630 JPEG for X and Telegram. The score card on the left, "Can you beat it?" (or "Your turn." for a score of 0–1) in CardFace on the right, x.com/0xC00per at the foot. The site picture is two face-down cards, SOL and BONK, with the VS seal and "Which cap is bigger?".
- **Result by score** (0.9.2): 4–5 right leads with the yellow Share and a secondary Challenge; 0–2 leads with the yellow Play again, then the "Missed duels" panel (each missed pair and how far apart it was) and the Daily streak instead of the weekly rank. The final round is labelled "Final duel" in signal.
- **Reminder notification:** small icon `ic_stat_duel`, accent color mat.
- **Launcher icon:** an adaptive icon. Background: the graphite radial (`ic_launcher_background`, #3A3C41 → #1E1F22). Foreground: two chunky cartoon coins, a teal one with an up-arrow and a pink one with a crown, clashing over a yellow lightning spark (no third-party logos, so it passes dApp Store review), 64dp wide on the 108dp canvas so the coins stay inside the safe zone under circle and squircle masks (`mipmap-*/ic_launcher_foreground.png`). Monochrome (themed icons): the coins and spark as solid shapes with the arrow and crown knocked out (`mipmap-*/ic_launcher_monochrome.png`). The same art, small, is the brand mark in the top bar (`drawable-nodpi/duel_coins.png`).

### Raster provenance
- **Token logos:** CoinGecko CDN artwork, loaded at runtime from the API's image URL. The bundled fallback list is `android/token-artwork.csv` (id, symbol, source URL).
- **Share card and widget type:** drawn at runtime with Canvas and the bundled Archivo font.
- **Launcher icon and top-bar mark:** generated by the owner in an image generator (second version, 10 Dec 2026, without Solana or Seeker marks), transparent-background version; sources in `art/icon/` (plus the 512×512 dApp Store icon). Layers are cut from it by script: scaled, centred, and the monochrome glyph derived from its brightness.
- **CoinGecko attribution logo:** the official lockup from the CoinGecko Brand Kit, converted to vector drawables without changes.
- **Everything else:** the UI icons, card backs, halftone and hatching are vectors or drawn in code.

## Do's and Don'ts

### Do:
- **Do** take colors from `Ink` and faces from `CardFace` / `LabelFace` / `UiFace`. Bitmap, widget and launcher code mirror the same hex values by necessity.
- **Do** put content on paper with `Modifier.paper()` (18dp, foil edge 1.5dp, 8dp shadow) or directly on the mat in on-mat / on-mat-soft.
- **Do** give each view one signal-yellow primary action, with the rest as outlined secondary or underlined text actions.
- **Do** pair every right/wrong color with a glyph or a word, and give every composite a merged content description.
- **Do** keep interactive targets at 48dp or more (primary 56, secondary 52, nav 58, rows 60).
- **Do** drive any new reveal-like sequence from one progress value with `segment()`, and snap to the end when animators are disabled.
- **Do** carry the CoinGecko `SourceLine` on every surface that shows market data.
- **Do** go edge to edge with transparent dark system bars and inset content by `safeDrawing`.

### Don't:
- **Don't** use glassmorphism, neon glow or coloured gradients. The mat is flat graphite with one soft radial falloff, and colour lives only in yellow, red and the token logos.
- **Don't** stack answers as full-width rows. A duel is always two cards side by side.
- **Don't** use red for anything but a wrong play, an error or the last 3 s of the fuse.
- **Don't** set text in white on red (4.35:1 fails AA at tag sizes). Red fills carry icons; put the words in red-ink on paper.
- **Don't** put a Tag above a heading as a section label. Tags mark state or mode only.
- **Don't** use foil or mat-line as a text color.
- **Don't** redraw official coin marks inside the UI: token logos come only from CoinGecko artwork. The launcher icon's coins come from the generated art in `art/icon/`; replace them only with new art, not with copies of official logos.
