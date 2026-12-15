package com.cooper.seekermarketcap

import android.animation.ValueAnimator
import androidx.compose.animation.core.Animatable
import androidx.compose.animation.core.CubicBezierEasing
import androidx.compose.animation.core.tween
import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.graphicsLayer
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.platform.LocalView
import androidx.compose.ui.semantics.LiveRegionMode
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.clearAndSetSemantics
import androidx.compose.ui.semantics.heading
import androidx.compose.ui.semantics.liveRegion
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.unit.dp
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.sp
import kotlinx.coroutines.delay
import kotlinx.coroutines.flow.first
import kotlinx.coroutines.isActive
import kotlinx.coroutines.launch
import androidx.compose.animation.core.LinearEasing


@Composable internal fun ColumnScope.Welcome(state: WalletAuthState, connect: () -> Unit, howTo: () -> Unit) {
    TopBar()
    FannedHand(starterHand, Modifier.padding(top = 6.dp))
    Title("Which cap is bigger?")
    // Since 0.9.6 a newcomer gets here from the trial duel, so the screen says what the game adds to that one tap.
    BodyText("A new Daily Duel every day: the same five duels for every player, ten seconds each. Sign in to play today’s and climb the leaderboard.",
        Ink.onMat)
    // The sign-in button sits low, where the thumb rests.
    Spacer(Modifier.weight(1f))
    PrimaryAction(if (state.busy) "Signing in…" else "Sign in with Seeker", !state.busy, onClick = connect)
    BodyText("You sign a message to connect your wallet. No transaction, and playing is free.")
    LegalLine()
    if (!state.error.isNullOrBlank()) {
        PaperPanel(edge = Ink.red) { BodyText(state.error.orEmpty(), Ink.redInk) }
    }
    CenteredChip("How to play", CapGlyph.Help, onClick = howTo)
}

/** The agreement the store asks for, said where the player agrees: under the sign-in button, with both documents one tap away. */
@Composable private fun LegalLine() {
    val link = androidx.compose.ui.text.TextLinkStyles(androidx.compose.ui.text.SpanStyle(color = Ink.onMat,
        textDecoration = androidx.compose.ui.text.style.TextDecoration.Underline))
    Text(androidx.compose.ui.text.buildAnnotatedString {
        append("By signing in you agree to the ")
        pushLink(androidx.compose.ui.text.LinkAnnotation.Url(TERMS_URL, link)); append("Terms of Use"); pop()
        append(" and the ")
        pushLink(androidx.compose.ui.text.LinkAnnotation.Url(PRIVACY_URL, link)); append("Privacy Policy"); pop()
        append(".")
    }, style = MaterialTheme.typography.bodySmall, color = Ink.onMatSoft, modifier = Modifier.fillMaxWidth(),
        textAlign = androidx.compose.ui.text.style.TextAlign.Center)
}

/** "10h 15m" to the next Daily Duel, ticking each minute; [onNewDay] fires once the UTC day turns. */
@Composable internal fun rememberNextDuel(onNewDay: () -> Unit = {}): String {
    var now by remember { mutableLongStateOf(System.currentTimeMillis()) }
    val turned by rememberUpdatedState(onNewDay)
    LaunchedEffect(Unit) {
        var day = utcDay(now)
        while (isActive) {
            delay(60_000 - System.currentTimeMillis() % 60_000 + 50)
            now = System.currentTimeMillis()
            // Keeps counting to the next deal after the day turns (it used to stop here and freeze the line).
            // The server is asked a few seconds later: a phone whose clock runs a little fast would get
            // yesterday's answer and keep it.
            if (utcDay(now) != day) { day = utcDay(now); delay(4_000); turned() }
        }
    }
    return nextDuelText(now)
}

/**
 * The same standing as the stamp on the result card ("BEAT 56%", with TODAY under it). Null when there is nothing
 * to stamp: no standing yet, or nobody beaten, where the plain line says the place without a fanfare.
 */
internal fun dailyStamp(daily: DailyInfo?): String? {
    val rank = daily?.rank ?: return null
    val players = daily.players ?: return null
    return when {
        players <= 1 -> "FIRST IN"
        rank == 1 -> "#1 OF $players"
        else -> ((players - rank) * 100 / (players - 1)).takeIf { it >= 1 }?.let { "BEAT $it%" }
    }
}

/** Where today's Daily Duel left you among everyone who finished it; null before anyone else has. */
internal fun dailyStanding(daily: DailyInfo?): String? {
    val rank = daily?.rank ?: return null
    val players = daily.players ?: return null
    return when {
        players <= 1 -> "You’re the first to finish today’s duel."
        rank == 1 -> "#1 of $players players today."
        else -> {
            val beaten = (players - rank) * 100 / (players - 1)
            if (beaten >= 1) "Better than $beaten% of players today." else "#$rank of $players players today."
        }
    }
}

@Composable internal fun HomeScreen(controller: GameSession, howTo: () -> Unit) {
    val home = controller.home
    // The rules one tap from Home (0.9.3): a store review said they were hard to find. Same 48dp glyph button as Profile's gear.
    TopBar {
        IconButton(howTo, enabled = !controller.busy, modifier = Modifier.size(48.dp)
            .semantics { contentDescription = "How to play" }) {
            CapIcon(CapGlyph.Help, Modifier.size(24.dp), Ink.onMat)
        }
    }
    if (home == null) {
        // Until home lands, the fanned hand holds the screen; once it does, today's duel takes the top.
        FannedHand(starterHand)
        Title("Which cap is bigger?")
        return
    }
    val active = home.active
    val daily = home.daily
    // Challenges friends sent by name come first: they expire in a week. Two here, the rest on the Challenges tab (0.9.4).
    home.incoming.take(2).forEach { item -> IncomingLine(item, !controller.busy) { controller.playIncoming(item) } }
    if (home.incoming.size > 2) CenteredChip("All ${home.incoming.size} challenges", CapGlyph.Users, !controller.busy) {
        controller.challenges()
    }
    // New badges this phone hasn't shown yet (0.9.5): once, with a way to the profile.
    BadgeNewsPanel(controller, home.player) { controller.profile(controller.address, View.Home) }
    if (active != null) {
        PaperPanel {
            Tag(active.label())
            Text(if (active.endless) "Duel ${active.index} · ${active.score} in a row" else "Duel ${active.index} of 5",
                style = MaterialTheme.typography.headlineSmall, color = Ink.ink)
            BodyText("Your game is waiting where you left it. The clock restarts when the next card is dealt.", Ink.inkSoft)
        }
        PrimaryAction("Resume game", !controller.busy) { controller.play(active.mode) }
    } else {
        if (daily != null) DailyCard(controller, home, daily)
        else PrimaryAction("Free play", !controller.busy) { controller.play("free") }
        ModeTiles(controller)
        InvitePanel(null, controller)
    }
    PlayerCard(home, Modifier.clickable(enabled = !controller.busy, role = Role.Button) {
        controller.profile(controller.address, View.Home)
    })
}

/** The player's own collectible card: who you are, then your stats printed like a token's. */
@Composable private fun PlayerCard(home: HomeInfo, modifier: Modifier = Modifier) {
    val player = home.player
    Column(Modifier.fillMaxWidth().graphicsLayer { rotationZ = .8f }.paper().then(modifier).padding(14.dp),
        verticalArrangement = Arrangement.spacedBy(6.dp)) {
        Row(horizontalArrangement = Arrangement.spacedBy(12.dp), verticalAlignment = Alignment.CenterVertically) {
            WalletAvatar(player.address, 46, player.avatar, player.genesis)
            Column(Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(2.dp)) {
                Text(player.displayName?.let { if (it.endsWith(".skr")) it else "@$it" } ?: shortWallet(player.address),
                    style = MaterialTheme.typography.headlineSmall, color = Ink.ink, maxLines = 1,
                    overflow = androidx.compose.ui.text.style.TextOverflow.Ellipsis)
                if (player.genesis) GenesisBadge()
                else Text(shortWallet(player.address), style = MaterialTheme.typography.labelSmall, color = Ink.inkSoft)
            }
            CapIcon(CapGlyph.Chevron, Modifier.size(16.dp), Ink.inkSoft)
        }
        HorizontalDivider(color = Ink.foil, modifier = Modifier.padding(vertical = 2.dp))
        CardStatRow("DAY STREAK", if (player.streak == 1) "1 day" else "${player.streak} days", big = true)
        CardStatRow("POINTS THIS WEEK", grouped(home.weekly.points))
        CardStatRow("WEEKLY RANK", home.weekly.rank?.let { "#$it" } ?: "—")
    }
}

/** "Yesterday: #4 of 21 · 4/5 · best 5/5", or the winner when you skipped it; null when nobody played. */
internal fun yesterdayLine(y: Yesterday?): String? {
    y ?: return null
    if (y.rank != null && y.score != null) {
        val rank = if (y.players > 1) "#${y.rank} of ${y.players}" else "#${y.rank}"
        return "Yesterday: $rank · ${y.score}/5 · best ${y.best}/5"
    }
    val players = if (y.players == 1) "1 player" else "${y.players} players"
    return "Yesterday: $players, best ${who(y.bestName, y.bestAddress)} ${y.best}/5"
}

/**
 * Today's Daily Duel, printed as the top card of the home screen: its number, your streak, then either
 * yesterday and the way in, or today's score, your standing and the countdown. One yellow action under it.
 */
@Composable private fun DailyCard(controller: GameSession, home: HomeInfo, daily: DailyInfo) {
    val context = LocalContext.current
    val day = daily.day ?: java.time.LocalDate.now(java.time.ZoneOffset.UTC).toString()
    val number = dailyNumber(day)
    val streak = home.player.streak
    // Watched whether or not today's is played: an unplayed card left open over 00:00 UTC kept yesterday's number.
    val nextDuel = rememberNextDuel(controller::dayTurned)
    Column(Modifier.fillMaxWidth().graphicsLayer { rotationZ = -.8f }.paper(RoundedCornerShape(20.dp), 10.dp)) {
        Row(Modifier.fillMaxWidth().background(Ink.mat).padding(horizontal = 16.dp, vertical = 9.dp),
            verticalAlignment = Alignment.CenterVertically) {
            Text((if (number > 0) "DAILY DUEL #$number" else "DAILY DUEL") + " · " + todayLabel().uppercase(), style = tagStyle,
                color = Ink.onMat, modifier = Modifier.weight(1f))
            if (streak > 0) Row(Modifier.semantics(mergeDescendants = true) { contentDescription = "$streak-day streak" },
                verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(4.dp)) {
                CapIcon(CapGlyph.Flame, Modifier.size(16.dp), Ink.signal)
                Text("$streak", style = cardStyle.copy(fontSize = 17.sp, lineHeight = 18.sp), color = Ink.signal)
            }
        }
        Column(Modifier.padding(16.dp), verticalArrangement = Arrangement.spacedBy(10.dp)) {
            if (daily.completed) {
                Row(verticalAlignment = Alignment.Bottom) {
                    Text("${daily.score ?: 0}", style = cardStyle.copy(fontSize = 64.sp, lineHeight = 60.sp), color = Ink.ink)
                    Text("/5", style = MaterialTheme.typography.headlineMedium, color = Ink.inkSoft,
                        modifier = Modifier.padding(bottom = 6.dp, start = 2.dp))
                    Spacer(Modifier.weight(1f))
                    daily.points?.let {
                        Column(horizontalAlignment = Alignment.End) {
                            Text("$it", style = MaterialTheme.typography.headlineLarge, color = Ink.ink)
                            Text("POINTS", style = tagStyle, color = Ink.inkSoft)
                        }
                    }
                }
                dailyStanding(daily)?.let { Text(it, style = MaterialTheme.typography.titleMedium, color = Ink.ink) }
                NextDuelLine(nextDuel)
            } else {
                Row(horizontalArrangement = Arrangement.spacedBy(14.dp), verticalAlignment = Alignment.CenterVertically) {
                    VsBurst(Modifier.graphicsLayer { rotationZ = -4f })
                    Column(Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(3.dp)) {
                        Text(if (daily.status == "active") "Your game is waiting" else "Today’s five duels",
                            style = MaterialTheme.typography.headlineSmall, color = Ink.ink)
                        Text("The same five duels for every player. One game a day, then a new deal at 00:00 UTC.",
                            style = MaterialTheme.typography.bodySmall, color = Ink.inkSoft)
                    }
                }
                yesterdayLine(home.yesterday)?.let {
                    HorizontalDivider(color = Ink.foil)
                    Text(it, style = MaterialTheme.typography.labelLarge, color = Ink.ink)
                }
            }
        }
    }
    if (daily.completed) {
        val sharer = sharerOf(home.player)
        PrimaryAction("Share today’s result", !controller.busy) {
            controller.shareToday({ match -> previewCardBase64(context, match, sharer) }) { match, url -> shareResult(context, match, url, sharer) }
        }
        CenteredChip("Today’s leaderboard", CapGlyph.Trophy, !controller.busy) { controller.board(Period.Day) }
    } else {
        PrimaryAction(if (daily.status == "active") "Resume Daily Duel" else "Play Daily Duel", !controller.busy) { controller.play("daily") }
    }
}

/** The countdown to the next deal, printed like a stat: a calendar glyph, a label and the time. */
@Composable private fun NextDuelLine(time: String, onPaper: Boolean = true) {
    Row(Modifier.semantics(mergeDescendants = true) {}, verticalAlignment = Alignment.CenterVertically,
        horizontalArrangement = Arrangement.spacedBy(6.dp)) {
        CapIcon(CapGlyph.Calendar, Modifier.size(16.dp), if (onPaper) Ink.inkSoft else Ink.onMatSoft)
        Text("NEXT DUEL IN", style = tagStyle, color = if (onPaper) Ink.inkSoft else Ink.onMatSoft)
        Text(time, style = cardStyle.copy(fontSize = 18.sp, lineHeight = 20.sp), color = if (onPaper) Ink.ink else Ink.signal)
    }
}

/** Points so far; in Endless, where only the run counts, the right answers in a row. */
@Composable private fun Points(points: Int, unit: String = "PTS") {
    Row(verticalAlignment = Alignment.Bottom, horizontalArrangement = Arrangement.spacedBy(4.dp),
        modifier = Modifier.semantics(mergeDescendants = true) {}) {
        Text(grouped(points), style = cardStyle.copy(fontSize = 26.sp, lineHeight = 26.sp), color = Ink.onMat)
        Text(unit, style = tagStyle, color = Ink.onMatSoft, modifier = Modifier.padding(bottom = 3.dp))
    }
}

@Composable internal fun PlayScreen(controller: GameSession) {
    val match = controller.game ?: return
    if (match.phase == "result") {
        ScrollPage { Results(controller, match) }
        return
    }
    val feel = LocalFeel.current
    val view = LocalView.current
    val pick = match.answers.find { it.index == match.index && match.phase == "reveal" }
    val pair = pick?.pair ?: match.question ?: return
    val reveal = remember(match.id, match.index) { Animatable(if (pick != null) 1f else 0f) }
    LaunchedEffect(match.id, match.index, pick != null) {
        if (pick == null || reveal.value >= 1f) return@LaunchedEffect
        val cue = when { pick.correct && pick.multiplier > 1 -> GameFeel.Cue.Combo; pick.correct -> GameFeel.Cue.Correct
            else -> GameFeel.Cue.Wrong }
        if (!ValueAnimator.areAnimatorsEnabled()) {
            feel?.play(cue, view)
            reveal.snapTo(1f)
            return@LaunchedEffect
        }
        // Each beat eases on its own (DuelCard); the sound and buzz land with the stamp.
        launch { snapshotFlow { reveal.value >= .5f }.first { it }; feel?.play(cue, view) }
        reveal.animateTo(1f, tween(1300, easing = LinearEasing))
    }
    val limit = match.timeLimitMs
    var leftMs by remember(match.id, match.index) { mutableLongStateOf(match.timeLeftMs() ?: 0L) }
    LaunchedEffect(match.id, match.index, match.phase, match.receivedAt) {
        if (match.phase != "question" || limit == null) return@LaunchedEffect
        var lastTick = Long.MAX_VALUE
        var halfSpoken = (match.timeLeftMs() ?: 0L) <= 5000L
        while (isActive) {
            val left = match.timeLeftMs() ?: break
            leftMs = left
            val second = (left + 999) / 1000
            // TalkBack reads the clock only under the finger: say the halfway mark once.
            if (second == 5L && !halfSpoken && controller.pendingChoice == null) { halfSpoken = true; view.announceForAccessibility("5 seconds left") }
            if (second in 1..3 && second < lastTick && controller.pendingChoice == null) {
                lastTick = second
                feel?.play(GameFeel.Cue.Tick, view)
            }
            if (left <= 0L) { controller.choose(null); break }
            withFrameMillis { }
        }
    }
    val waiting = controller.pendingChoice
    val enabled = pick == null && !controller.answering && !controller.busy
    BoxWithConstraints(Modifier.fillMaxSize()) {
        val viewport = maxHeight
        val cardWidth = (maxWidth - 44.dp) / 2
        // Tall phones: no scrolling, the cards take every spare dp. Short screens and large fonts scroll.
        val roomy = viewport >= 640.dp && androidx.compose.ui.platform.LocalDensity.current.fontScale <= 1.3f
        Column(Modifier.fillMaxWidth()
            .then(if (roomy) Modifier.fillMaxHeight() else Modifier.verticalScroll(rememberScrollState()).heightIn(min = viewport))
            .padding(start = 16.dp, end = 16.dp, top = 8.dp, bottom = 12.dp),
            verticalArrangement = Arrangement.SpaceBetween) {
            Column(Modifier.then(if (roomy) Modifier.weight(1f) else Modifier), verticalArrangement = Arrangement.spacedBy(12.dp)) {
                Row(Modifier.fillMaxWidth().heightIn(min = 40.dp), verticalAlignment = Alignment.CenterVertically) {
                    if (match.endless) EndlessCounter(match) else RoundPips(match)
                    Spacer(Modifier.weight(1f))
                    if (match.kind != "classic" || match.daily || match.rival != null) { Tag(match.label()); Spacer(Modifier.width(10.dp)) }
                    if (match.endless) Points(match.score, "IN A ROW") else Points(match.points)
                }
                match.rival?.let { rival ->
                    Text("To beat: ${rival.displayName?.let { if (it.endsWith(".skr")) it else "@$it" } ?: shortWallet(rival.address)} " +
                        "${rival.score}/5 · ${rival.points} pts", style = MaterialTheme.typography.labelLarge, color = Ink.onMatSoft)
                }
                // This game had to be finished before a challenge could be played: say what comes after it.
                controller.queuedChallenge?.takeIf { it.afterGame == match.id }?.let { queued ->
                    Text("Up next: ${queued.from}’s challenge", style = MaterialTheme.typography.labelLarge, color = Ink.onMatSoft)
                }
                if (limit != null) {
                    // After the reveal the fuse stays put, frozen at the time the card was played.
                    if (pick == null) LiveFuse(limit) { leftMs }
                    else FuseBar((limit - (pick.elapsedMs ?: limit)).coerceAtLeast(0L), limit, frozen = true)
                }
                // Round five is the knife-edge: say so, so a miss there reads as expected and a hit as a brag.
                val finalDuel = !match.endless && match.index == 5
                Text(if (finalDuel) "Final duel: which cap is bigger?" else "Which has the bigger market cap?",
                    style = MaterialTheme.typography.headlineSmall, color = if (finalDuel) Ink.signal else Ink.onMat)
                Box(Modifier.fillMaxWidth().then(if (roomy) Modifier.weight(1f) else Modifier).padding(top = 6.dp, bottom = 10.dp)) {
                    FontCap { Row(Modifier.fillMaxWidth()
                        .then(if (roomy) Modifier.fillMaxHeight().heightIn(max = cardWidth / .45f) else Modifier.height(cardWidth / .58f)),
                        horizontalArrangement = Arrangement.spacedBy(12.dp)) {
                        listOf(pair.left, pair.right).forEachIndexed { side, coin ->
                            val chosen = (pick?.selected ?: waiting) == coin.id
                            TradingCard(
                                coin = coin, cap = pick?.let { if (side == 0) it.leftCap else it.rightCap },
                                stats = pick?.let { if (side == 0) it.leftStats else it.rightStats },
                                reveal = reveal.value, picked = chosen, winner = pick?.winner == coin.id,
                                missed = chosen && pick?.correct == false, enabled = enabled,
                                tilt = if (side == 0) 1.5f else -1.5f,
                                onTap = {
                                    if (enabled) {
                                        feel?.play(GameFeel.Cue.Tap, view)
                                        controller.choose(coin.id)
                                    }
                                },
                                modifier = Modifier.weight(1f).fillMaxHeight(),
                            )
                        }
                    } }
                    FontCap { VsSeal(Modifier.align(Alignment.TopCenter).offset(y = 64.dp)) }
                }
            }
            // The footer keeps the reveal's height from the start, so the cards never resize mid-flip.
            // Before the pick the hint sits right under the cards and the attribution stays at the bottom.
            val hint = when {
                // The pick is kept and sent again while the round can still take it (GameSession.sendAnswer).
                controller.resending && controller.busy -> "Couldn’t send your pick. Retrying…"
                controller.resending -> "Your pick hasn’t been sent yet."
                waiting != null -> "Locking in your pick…"
                !match.endless && match.index == 5 -> "The closest call of the five."
                match.index == 1 -> "Tap the token with the bigger market cap."
                else -> ""
            }
            if (pick == null && roomy) {
                Box(Modifier.fillMaxWidth().heightIn(min = 212.dp)) {
                    Text(hint, style = MaterialTheme.typography.titleMedium, color = Ink.onMat,
                        textAlign = androidx.compose.ui.text.style.TextAlign.Center,
                        modifier = Modifier.align(Alignment.TopCenter).fillMaxWidth())
                    Box(Modifier.align(Alignment.BottomCenter)) { SourceLine(null) }
                }
            } else Column(Modifier.heightIn(min = if (roomy) 212.dp else 0.dp),
                verticalArrangement = Arrangement.spacedBy(10.dp, Alignment.Bottom)) {
                if (pick != null) {
                    Verdict(pick, match.endless)
                    // Endless that ends on its first question has nothing to show on a result: deal a new run from here.
                    if (match.endless && match.completed && match.index == 1) PrimaryAction("Deal again", !controller.busy, onClick = controller::dealAgain)
                    else PrimaryAction(if (match.completed) "See result" else "Next duel", !controller.busy, onClick = controller::next)
                } else {
                    Text(hint, style = MaterialTheme.typography.titleMedium, color = Ink.onMat,
                        textAlign = androidx.compose.ui.text.style.TextAlign.Center, modifier = Modifier.fillMaxWidth())
                }
                SourceLine(if (pick != null) match.snapshot else null)
            }
        }
    }
}

/** Endless has no five pips: the round and the run so far. */
@Composable private fun EndlessCounter(match: Match) {
    Row(Modifier.semantics(mergeDescendants = true) {}, verticalAlignment = Alignment.Bottom,
        horizontalArrangement = Arrangement.spacedBy(6.dp)) {
        Text("DUEL", style = tagStyle, color = Ink.onMatSoft, modifier = Modifier.padding(bottom = 3.dp))
        Text("${match.index}", style = cardStyle.copy(fontSize = 26.sp, lineHeight = 26.sp), color = Ink.signal)
    }
}

@Composable private fun Verdict(pick: Pick, endless: Boolean = false) {
    val title = when {
        pick.correct && endless -> "Trumps!"
        pick.correct -> "Trumps! +${pick.points}"
        pick.timedOut || pick.selected == null -> "Time’s up"
        else -> "Not this time"
    }
    PaperPanel(Modifier.semantics { liveRegion = LiveRegionMode.Polite }, edge = if (pick.correct) Ink.signal else Ink.red) {
        Row(verticalAlignment = Alignment.CenterVertically) {
            Text(title, style = MaterialTheme.typography.headlineSmall, color = if (pick.correct) Ink.ink else Ink.redInk,
                modifier = Modifier.weight(1f))
            if (pick.correct && pick.multiplier > 1) {
                Tag("COMBO ×" + (if (pick.multiplier % 1.0 == 0.0) pick.multiplier.toInt().toString() else pick.multiplier.toString()),
                    background = Ink.pink, color = Ink.ink)
                Spacer(Modifier.width(8.dp))
            }
            pick.elapsedMs?.takeIf { !pick.timedOut }?.let {
                Text(String.format(java.util.Locale.US, "%.1fs", it / 1000.0), style = cardStyle.copy(fontSize = 18.sp),
                    color = Ink.inkSoft)
            }
        }
        BodyText(marketCapComparison(pick), Ink.inkSoft)
    }
}

/** A Daily Duel with this many right leads with sharing; a game at or below [LOW_SCORE] lists the duels that got away. */
/**
 * True for a Daily Duel of an earlier UTC day while today's is dealt and not finished. The game's own start
 * day decides, not the home data alone: right after the last duel the home data still says "not played" for
 * a moment (or for as long as the phone is offline), and that must not turn a fresh result into an old one.
 */
internal fun staleDaily(match: Match, today: DailyInfo?,
    utcToday: String = java.time.LocalDate.now(java.time.ZoneOffset.UTC).toString()): Boolean =
    match.daily && today != null && !today.completed && today.gameId != match.id &&
        match.started?.take(10)?.let { it != (today.day ?: utcToday).take(10) } == true

private const val HIGH_SCORE = 4
private const val LOW_SCORE = 2

/**
 * The result, top to bottom: the score card, what it earned, tomorrow (after a Daily Duel), then the buttons.
 * The yellow button is the next game: "Play again", or today's Daily Duel while it is still unplayed. Only a
 * strong Daily Duel, which cannot be replayed, leads with sharing. Until 0.9.6 the yellow button changed with
 * the score, and "Play again" moved between yellow, outlined and a chip.
 */
@Composable private fun Results(controller: GameSession, match: Match) {
    val feel = LocalFeel.current
    val view = LocalView.current
    val context = LocalContext.current
    val land = remember(match.id) { controller.justFinished(match.id) }
    LaunchedEffect(match.id) { if (controller.consumeFinish(match.id)) feel?.play(GameFeel.Cue.Finish, view) }
    val sharer = sharerOf(controller.home?.player)
    val share = {
        controller.shareMatch(match, { previewCardBase64(context, match, sharer) }) { url -> shareResult(context, match, url, sharer) }
    }
    val low = !match.endless && match.score <= LOW_SCORE
    val high = !match.endless && match.score >= HIGH_SCORE
    val player = controller.home?.player
    TopBar()
    InviteDialog(controller)
    RivalPanel(match)
    val today = controller.home?.daily
    // Left open over 00:00 UTC, this is yesterday's Daily Duel and today's is dealt: it is the next thing to
    // play. The standing this card was stamped with stays on it after the home data moves on to the new day.
    val stale = staleDaily(match, today)
    val stamped = remember(match.id) { arrayOfNulls<DailyInfo>(1) }
    today?.takeIf { match.daily && it.gameId == match.id && it.completed }?.let { stamped[0] = it }
    val standing = stamped[0]
    val stamp = dailyStamp(standing)
    ScoreCard(match, player?.bestEndless, player?.streak?.takeIf { low }, stamp, dailyStanding(standing), land)
    if (stamp == null) dailyStanding(standing)?.let {
        Text(it, style = MaterialTheme.typography.titleMedium, color = Ink.onMat, modifier = Modifier.semantics { liveRegion = LiveRegionMode.Polite })
    }
    if (controller.game?.id == match.id) {
        if (controller.freshBadges.isNotEmpty()) NewBadgeStrip(controller.freshBadges) else NextBadgeLine(player)
    }
    if (match.daily && !stale) TomorrowDuel(controller::dayTurned)

    val playAgain = { if (match.daily) controller.play("free") else controller.play("free", match.kind) }
    val target = controller.rivalTarget
    val rival = match.rival
    var shareShown = false
    var challengeShown = !match.challengeable
    var soloChip = false
    val queued = controller.queuedChallenge?.takeIf { it.afterGame == match.id }
    when {
        // This game stood between the player and a challenge they accepted: the challenge is the next thing to play.
        queued != null -> {
            PrimaryAction("Now play ${queued.from}’s challenge", !controller.busy, onClick = controller::playQueued)
            SecondaryAction("Share result", !controller.busy, onClick = share)
            shareShown = true
        }
        match.challengeable && target != null -> {
            // Picked on the leaderboard: one tap sends this game to them.
            PrimaryAction("Send to ${who(target.displayName, target.address)}", !controller.busy) {
                controller.sendInvite(match, toAddress = target.address)
            }
            SecondaryAction("Challenge someone else", !controller.busy) { controller.openInvite(match) }
            challengeShown = true
        }
        rival != null -> {
            PrimaryAction("Rematch ${who(rival.displayName, rival.address)}", !controller.busy) {
                controller.challengePlayer(Friend(rival.address, rival.displayName))
            }
            SecondaryAction("Share result", !controller.busy, onClick = share)
            shareShown = true; soloChip = true
        }
        // A free game finished before today's Daily Duel, or yesterday's Daily Duel still on screen after
        // 00:00 UTC (it used to count down "to tomorrow's duel" with no way into today's): the ranked game is next.
        today != null && !today.completed && (!match.daily || stale) -> {
            PrimaryAction(when {
                today.status == "active" -> "Resume Daily Duel"
                match.daily -> "Play today’s Daily Duel"
                else -> "Play Daily Duel"
            }, !controller.busy) { controller.play("daily") }
            if (match.daily) { SecondaryAction("Share result", !controller.busy, onClick = share); shareShown = true }
            else SecondaryAction("Play again", !controller.busy, onClick = playAgain)
        }
        match.daily && high -> {
            PrimaryAction("Share result", !controller.busy, onClick = share)
            SecondaryAction("Free play", !controller.busy, onClick = playAgain)
            shareShown = true
        }
        else -> {
            PrimaryAction(if (match.daily) "Free play" else "Play again", !controller.busy, onClick = playAgain)
            if (high || !match.challengeable) { SecondaryAction("Share result", !controller.busy, onClick = share); shareShown = true }
            else { SecondaryAction("Challenge a friend", !controller.busy) { controller.openInvite(match) }; challengeShown = true }
        }
    }
    ChipRow {
        // Three to a line on a 400dp phone, compact so the labels keep their last letters; the board gives way first.
        val chip = Modifier
        var room = 3
        if (!shareShown) { ChipAction("Share", CapGlyph.Share, !controller.busy, modifier = chip, compact = true, onClick = share); room-- }
        if (!challengeShown) {
            ChipAction("Challenge", CapGlyph.Users, !controller.busy, modifier = chip, compact = true, clickLabel = "challenge a friend") {
                controller.openInvite(match)
            }
            room--
        }
        if (soloChip) { ChipAction("New game", CapGlyph.Arena, !controller.busy, modifier = chip, compact = true, onClick = playAgain); room-- }
        ChipAction("Review", CapGlyph.History, !controller.busy, modifier = chip, compact = true) { controller.openReview(match.id) }
        if (room > 1) ChipAction("Leaderboard", CapGlyph.Trophy, !controller.busy, modifier = chip, compact = true) {
            controller.board(when { match.daily -> Period.Day; match.endless -> Period.Endless; match.meme -> Period.Memes; else -> Period.Week })
        }
    }
    if (low) MissedDuels(match)
    if (high) {
        val ask = remember(match.id) { RatePrompt.due(context) }
        if (ask) {
            LaunchedEffect(match.id) { RatePrompt.shown(context) }
            Column(Modifier.fillMaxWidth(), horizontalAlignment = Alignment.CenterHorizontally,
                verticalArrangement = Arrangement.spacedBy(6.dp)) {
                Text("Enjoying Cap Duel?", style = MaterialTheme.typography.bodySmall, color = Ink.onMatSoft)
                ChipAction("Rate it on the dApp Store", CapGlyph.Medal, !controller.busy) { RatePrompt.open(context) }
            }
        }
    }
}

/**
 * After a Daily Duel: tomorrow's duel face down on the mat, the time to its deal, and one tap to be reminded.
 * The reminder is offered here, where the player has just finished the thing it is about, and nowhere at launch;
 * the tap asks Android for the permission, so challenge notifications start working with it. Once Android stops
 * asking (two refusals) the chip opens the app's notification settings instead.
 */
@Composable internal fun TomorrowDuel(onNewDay: () -> Unit = {}) {
    val context = LocalContext.current
    val reminders = remember { Reminders(context.applicationContext) }
    var allowed by remember { mutableStateOf(reminders.allowed) }
    val turnOn = {
        reminders.set(true)
        ChallengeAlerts.set(context.applicationContext, true)
    }
    val ask = androidx.activity.compose.rememberLauncherForActivityResult(
        androidx.activity.result.contract.ActivityResultContracts.RequestPermission()) { granted ->
        allowed = granted
        if (granted) turnOn() else reminders.refused()
    }
    // Back from Android's settings with notifications allowed: the reminder the player went there for is on.
    var sentToSettings by remember { mutableStateOf(false) }
    androidx.lifecycle.compose.LifecycleResumeEffect(Unit) {
        allowed = reminders.allowed
        if (sentToSettings && allowed) { sentToSettings = false; turnOn() }
        onPauseOrDispose { }
    }
    val time = rememberNextDuel(onNewDay)
    val on = reminders.enabled && allowed
    Row(Modifier.fillMaxWidth().padding(horizontal = 4.dp), horizontalArrangement = Arrangement.spacedBy(14.dp),
        verticalAlignment = Alignment.CenterVertically) {
        Box(Modifier.size(62.dp, 58.dp).clearAndSetSemantics { }) {
            CardBack(Modifier.size(38.dp, 52.dp).align(Alignment.CenterStart).graphicsLayer { rotationZ = -9f }, monogram = 0.sp, corner = 7.dp)
            CardBack(Modifier.size(38.dp, 52.dp).align(Alignment.CenterEnd).graphicsLayer { rotationZ = 6f }, monogram = 13.sp, corner = 7.dp)
        }
        Column(Modifier.weight(1f).semantics(mergeDescendants = true) { contentDescription = "Tomorrow’s duel is dealt in $time" },
            verticalArrangement = Arrangement.spacedBy(1.dp)) {
            Text(time, style = cardStyle.copy(fontSize = 26.sp, lineHeight = 28.sp), color = Ink.signal, maxLines = 1)
            Text("TO TOMORROW’S DUEL", style = tagStyle, color = Ink.onMatSoft)
        }
        when {
            on -> Row(Modifier.semantics(mergeDescendants = true) { }, horizontalArrangement = Arrangement.spacedBy(6.dp),
                verticalAlignment = Alignment.CenterVertically) {
                CapIcon(CapGlyph.Bell, Modifier.size(16.dp), Ink.onMatSoft)
                Text("Reminder at " + hourLabel(reminders.hour), style = MaterialTheme.typography.labelLarge, color = Ink.onMatSoft)
            }
            !reminders.undecided && !reminders.enabled -> Unit
            reminders.refusals >= 2 && android.os.Build.VERSION.SDK_INT >= 33 -> ChipAction("Open settings", CapGlyph.Settings,
                clickLabel = "open notification settings") {
                sentToSettings = true
                runCatching {
                    context.startActivity(android.content.Intent(android.provider.Settings.ACTION_APP_NOTIFICATION_SETTINGS)
                        .putExtra(android.provider.Settings.EXTRA_APP_PACKAGE, context.packageName))
                }
            }
            else -> ChipAction("Remind me", CapGlyph.Bell, clickLabel = "get a reminder for tomorrow’s duel") {
                if (allowed) turnOn() else ask.launch(android.Manifest.permission.POST_NOTIFICATIONS)
            }
        }
    }
    if (!on && reminders.refusals >= 2 && (reminders.undecided || reminders.enabled)) {
        Text("Notifications are off for Cap Duel. Allow them in Android settings to get the reminder.",
            style = MaterialTheme.typography.bodySmall, color = Ink.onMatSoft)
    }
}

/** A tough game: the duels that got away and how far apart they were, so a low score reads as a lesson, not a verdict. */
@Composable private fun MissedDuels(match: Match) {
    val misses = match.answers.filter { !it.correct }.sortedBy { it.index }
    if (misses.isEmpty()) return
    fun gap(pct: Double) = if (pct >= 100) String.format(java.util.Locale.US, "%.1f×", 1 + pct / 100)
        else String.format(java.util.Locale.US, "%.1f%%", pct)
    PaperPanel {
        Text("Missed duels", style = MaterialTheme.typography.headlineSmall, color = Ink.ink, modifier = Modifier.semantics { heading() })
        BodyText("Every duel is closer than the last: the first gap is the widest, the final one the narrowest.", Ink.inkSoft)
        misses.forEach { pick ->
            val bigger = if (pick.winner == pick.pair.left.id) pick.pair.left else pick.pair.right
            val smaller = if (bigger == pick.pair.left) pick.pair.right else pick.pair.left
            Row(Modifier.fillMaxWidth().semantics(mergeDescendants = true) {}, verticalAlignment = Alignment.CenterVertically,
                horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                // "Duel 3", as the game and the review call it: "R3" was shorthand nobody was told.
                Text("DUEL ${pick.index}", style = tagStyle, color = Ink.inkSoft)
                // Two lines before anything is cut: at the largest font "HBAR > RENDER" lost its second token to "…",
                // and the second token is the answer the player missed.
                Text("${bigger.symbol.uppercase()} > ${smaller.symbol.uppercase()}", style = cardStyle.copy(fontSize = 19.sp),
                    color = Ink.ink, maxLines = 2, overflow = TextOverflow.Ellipsis, modifier = Modifier.weight(1f))
                Text("by ${gap(pick.difference)}", style = MaterialTheme.typography.labelLarge, color = Ink.inkSoft)
            }
        }
    }
}

/**
 * [best]: the player's best Endless run, printed on an Endless card. [streak]: shown instead of the weekly rank
 * after a tough Daily Duel, so the card ends on something to keep. [stamp]: the day's standing, stamped across
 * the card the way TRUMPS lands on a winner ([spoken] is its full sentence; [land] plays the landing once).
 */
@Composable internal fun ScoreCard(match: Match, best: Int? = null, streak: Int? = null, stamp: String? = null, spoken: String? = null,
    land: Boolean = false) {
    val rank = match.weekly?.rank
    val landing = remember(match.id) { Animatable(if (land) 0f else 1f) }
    LaunchedEffect(match.id) {
        if (landing.value < 1f) { delay(420); landing.animateTo(1f, tween(300, easing = LinearEasing)) }
    }
    Column(Modifier.fillMaxWidth().graphicsLayer { rotationZ = -1.2f }.paper(RoundedCornerShape(20.dp), 12.dp)) {
        Row(Modifier.fillMaxWidth().background(Ink.mat).padding(horizontal = 16.dp, vertical = 9.dp),
            verticalAlignment = Alignment.CenterVertically) {
            Text((if (match.daily) shareLabel(match).uppercase() else match.label().uppercase()), style = tagStyle,
                color = Ink.onMat, modifier = Modifier.weight(1f))
            Text(resultTag(match), style = tagStyle, color = Ink.signal)
        }
        Column(Modifier.padding(16.dp), verticalArrangement = Arrangement.spacedBy(14.dp)) {
            Row(verticalAlignment = Alignment.Bottom) {
                Text("${match.score}", style = MaterialTheme.typography.displayLarge, color = Ink.ink)
                Text(if (match.endless) " IN A ROW" else "/5", style = if (match.endless) tagStyle.copy(fontSize = 14.sp)
                    else MaterialTheme.typography.headlineMedium, color = Ink.inkSoft,
                    modifier = Modifier.padding(bottom = 10.dp, start = 2.dp))
                Box(Modifier.weight(1f).align(Alignment.CenterVertically), contentAlignment = Alignment.Center) {
                    if (stamp != null) Stamp(stamp, landing.value, Modifier.semantics(mergeDescendants = true) {
                        liveRegion = LiveRegionMode.Polite
                        if (spoken != null) contentDescription = spoken
                    }, caption = "TODAY")
                }
                if (!match.endless) Column(horizontalAlignment = Alignment.End) {
                    Text(grouped(match.points), style = MaterialTheme.typography.headlineLarge, color = Ink.ink)
                    Text("POINTS", style = tagStyle, color = Ink.inkSoft)
                }
            }
            if (!match.endless) Badges(match.answers, showPoints = true)
            // Free play and Meme only do not count for the week: their card prints the best game in the mode and
            // the accuracy. (It used to print "WEEKLY RANK —" and "POINTS THIS WEEK 0" under a good score.)
            // A challenge's card prints neither: the panel above it has both scores, and "BEST FREE PLAY"
            // under the title CHALLENGE read as a third, unrelated number.
            val record = match.record.takeIf { match.rival == null }
            if (match.endless || match.daily || record != null) {
                HorizontalDivider(color = Ink.foil)
                // A gap, so two long labels at a large font wrap inside their halves and never touch.
                Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.spacedBy(12.dp)) {
                    when {
                        match.endless -> {
                            Stat("best run", (listOfNotNull(best, match.score).maxOrNull() ?: match.score).toString(), Modifier.weight(1f))
                            Stat("duels played", match.answers.size.toString(), Modifier.weight(1f))
                        }
                        match.daily -> {
                            if (streak != null) Stat("day streak", if (streak == 1) "1 day" else "$streak days", Modifier.weight(1f))
                            else Stat("weekly rank", rank?.let { "#$it" } ?: "—", Modifier.weight(1f))
                            Stat("points this week", grouped(match.weekly?.points ?: 0), Modifier.weight(1f))
                        }
                        record != null -> {
                            Stat(if (match.meme) "best meme only" else "best free play", record.best?.let(::grouped) ?: "—", Modifier.weight(1f))
                            Stat("your accuracy", record.accuracy?.let { "${Math.round(it)}%" } ?: "—", Modifier.weight(1f))
                        }
                    }
                }
            }
            SourceLine(match.snapshot, onPaper = true)
        }
    }
}
