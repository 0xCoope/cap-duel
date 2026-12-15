package com.cooper.seekermarketcap

import android.animation.ValueAnimator
import androidx.compose.animation.AnimatedContent
import androidx.compose.animation.core.Animatable
import androidx.compose.animation.core.LinearEasing
import androidx.compose.animation.core.tween
import androidx.compose.animation.fadeIn
import androidx.compose.animation.fadeOut
import androidx.compose.animation.slideInHorizontally
import androidx.compose.animation.togetherWith
import androidx.compose.foundation.background
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.runtime.*
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.graphicsLayer
import androidx.compose.ui.platform.LocalView
import androidx.compose.ui.semantics.LiveRegionMode
import androidx.compose.ui.semantics.heading
import androidx.compose.ui.semantics.liveRegion
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.semantics.clearAndSetSemantics
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import kotlinx.coroutines.async
import kotlinx.coroutines.flow.first
import kotlinx.coroutines.launch
import kotlinx.coroutines.withTimeoutOrNull

private data class IntroPage(val title: String, val body: String)

/** What the trial duel does not show: the clock and the points, the Daily Duel, challenges. */
private val pages = listOf(
    IntroPage("Ten seconds\na duel.",
        "Five duels a game. A right pick scores 100, plus up to 50 for speed. When the fuse runs out, the duel scores zero."),
    IntroPage("A new Daily Duel\nevery day.",
        "The same five duels for every player, once a day. Keep your streak going and climb today’s leaderboard."),
    IntroPage("Play any\nSeeker.",
        "Challenge anyone by their .skr name, or tap the swords next to a player on the leaderboard. You both play the same five duels and see who read the market better."),
)

/**
 * The way in (0.9.6): one real duel to play before anything is explained or signed. A newcomer goes from it
 * straight to the sign-in screen; opened from "How to play" by a signed-in player ([rules]), it goes on to
 * three pages about the clock, the Daily Duel and challenges. Until 0.9.6 this was four pages to read.
 */
@Composable internal fun Onboarding(rules: Boolean, done: () -> Unit) {
    var page by rememberSaveable { mutableIntStateOf(0) }
    if (page == 0) {
        TrialDuelScreen(next = if (rules) "Next" else "Continue", skip = done) { if (rules) page = 1 else done() }
        return
    }
    Column(Modifier.fillMaxSize().safeDrawingPadding().padding(horizontal = 20.dp, vertical = 8.dp)) {
        Row(Modifier.fillMaxWidth(), verticalAlignment = Alignment.CenterVertically) {
            TopBar()
        }
        AnimatedContent(page, Modifier.weight(1f).fillMaxWidth(), label = "intro", transitionSpec = {
            (slideInHorizontally(tween(320)) { it / 4 } + fadeIn(tween(320))) togetherWith fadeOut(tween(160))
        }) { index ->
            Column(Modifier.fillMaxSize().verticalScroll(rememberScrollState()).padding(vertical = 12.dp),
                verticalArrangement = Arrangement.spacedBy(18.dp, Alignment.CenterVertically)) {
                Box(Modifier.fillMaxWidth().height(220.dp), contentAlignment = Alignment.Center) {
                    when (index) {
                        1 -> FusePicture()
                        2 -> DailyPicture()
                        else -> FriendsArt(Modifier.size(206.dp, 180.dp))
                    }
                }
                Title(pages[index - 1].title)
                BodyText(pages[index - 1].body, Ink.onMat)
            }
        }
        Row(Modifier.fillMaxWidth().padding(vertical = 10.dp).clearAndSetSemantics {
            contentDescription = "Step ${page + 1} of ${pages.size + 1}"
        }, horizontalArrangement = Arrangement.spacedBy(6.dp, Alignment.CenterHorizontally)) {
            (0..pages.size).forEach { i ->
                Box(Modifier.size(if (i == page) 22.dp else 8.dp, 8.dp).clip(CircleShape)
                    .background(if (i == page) Ink.signal else Ink.matLine))
            }
        }
        val last = page == pages.size
        PrimaryAction(if (last) "Let’s play" else "Next") { if (last) done() else page++ }
        Box(Modifier.fillMaxWidth(), contentAlignment = Alignment.Center) {
            if (!last) ChipAction("Skip", onClick = done) else Spacer(Modifier.height(48.dp))
        }
    }
}

/** The trial duel of the day, kept for the life of the process so "How to play" deals the same cards at once. */
private var keptTrial: TrialDuel? = null

/**
 * The game's own question screen with one matchup and no clock: tap a card, watch it turn, read the verdict.
 * The cards come from the server (today's figures); while they are on their way two cards lie face down, and
 * a phone that is offline gets the pair printed with the app.
 */
@Composable private fun TrialDuelScreen(next: String, skip: () -> Unit, onward: () -> Unit) {
    val feel = LocalFeel.current
    val view = LocalView.current
    var duel by remember { mutableStateOf(keptTrial) }
    LaunchedEffect(Unit) {
        if (duel == null) {
            // Asked beside the wait, not inside it: a timeout does not cut a blocked read short, and on a network
            // that swallows packets the cards lay face down for up to six seconds instead of two and a half.
            val request = async { fetchTrial() }
            duel = (withTimeoutOrNull(2_500) { request.await() } ?: TrialDuel.bundled).also { if (it !== TrialDuel.bundled) keptTrial = it }
        }
    }
    var chosen by rememberSaveable { mutableStateOf<String?>(null) }
    val pick = chosen?.let { id -> duel?.played(id) }
    val reveal = remember { Animatable(0f) }
    LaunchedEffect(pick != null) {
        if (pick == null) { reveal.snapTo(0f); return@LaunchedEffect }
        if (reveal.value >= 1f) return@LaunchedEffect
        val cue = if (pick.correct) GameFeel.Cue.Correct else GameFeel.Cue.Wrong
        if (!ValueAnimator.areAnimatorsEnabled()) { feel?.play(cue, view); reveal.snapTo(1f); return@LaunchedEffect }
        launch { snapshotFlow { reveal.value >= .5f }.first { it }; feel?.play(cue, view) }
        reveal.animateTo(1f, tween(1300, easing = LinearEasing))
    }
    BoxWithConstraints(Modifier.fillMaxSize().safeDrawingPadding()) {
        val viewport = maxHeight
        val cardWidth = (maxWidth - 44.dp) / 2
        val roomy = viewport >= 640.dp && androidx.compose.ui.platform.LocalDensity.current.fontScale <= 1.3f
        Column(Modifier.fillMaxWidth()
            .then(if (roomy) Modifier.fillMaxHeight() else Modifier.verticalScroll(rememberScrollState()).heightIn(min = viewport))
            .padding(start = 16.dp, end = 16.dp, top = 8.dp, bottom = 12.dp), verticalArrangement = Arrangement.SpaceBetween) {
            Column(Modifier.then(if (roomy) Modifier.weight(1f) else Modifier), verticalArrangement = Arrangement.spacedBy(12.dp)) {
                TopBar { if (pick == null) ChipAction("Skip", onClick = skip) }
                Text("Which has the bigger market cap?", style = MaterialTheme.typography.headlineSmall, color = Ink.onMat,
                    modifier = Modifier.semantics { heading() })
                Box(Modifier.fillMaxWidth().then(if (roomy) Modifier.weight(1f) else Modifier).padding(top = 6.dp, bottom = 10.dp)) {
                    FontCap { Row(Modifier.fillMaxWidth()
                        .then(if (roomy) Modifier.fillMaxHeight().heightIn(max = cardWidth / .45f) else Modifier.height(cardWidth / .58f)),
                        horizontalArrangement = Arrangement.spacedBy(12.dp)) {
                        val shown = duel
                        if (shown == null) repeat(2) { side ->
                            CardBack(Modifier.weight(1f).fillMaxHeight().graphicsLayer { rotationZ = if (side == 0) 1.5f else -1.5f },
                                monogram = 34.sp, corner = 18.dp)
                        } else listOf(shown.pair.left, shown.pair.right).forEachIndexed { side, coin ->
                            val picked = chosen == coin.id
                            TradingCard(
                                coin = coin, cap = pick?.let { if (side == 0) it.leftCap else it.rightCap },
                                stats = pick?.let { if (side == 0) it.leftStats else it.rightStats },
                                reveal = reveal.value, picked = picked, winner = pick?.winner == coin.id,
                                missed = picked && pick?.correct == false, enabled = pick == null,
                                tilt = if (side == 0) 1.5f else -1.5f,
                                onTap = { if (chosen == null) { feel?.play(GameFeel.Cue.Tap, view); chosen = coin.id } },
                                modifier = Modifier.weight(1f).fillMaxHeight(),
                            )
                        }
                    } }
                    FontCap { VsSeal(Modifier.align(Alignment.TopCenter).offset(y = 64.dp)) }
                }
            }
            // The footer has the verdict's height from the start, so the cards do not resize when they turn.
            val footer = if (roomy) 262.dp else 0.dp
            if (pick != null) Column(Modifier.heightIn(min = footer), verticalArrangement = Arrangement.spacedBy(10.dp, Alignment.Bottom)) {
                PaperPanel(Modifier.semantics { liveRegion = LiveRegionMode.Polite }, edge = if (pick.correct) Ink.signal else Ink.red) {
                    Text(if (pick.correct) "Trumps!" else "Not this time", style = MaterialTheme.typography.headlineSmall,
                        color = if (pick.correct) Ink.ink else Ink.redInk)
                    BodyText(marketCapComparison(pick), Ink.inkSoft)
                    BodyText("That’s the game. In a real duel you get ten seconds, and a right pick scores 100 plus up to 50 for speed.", Ink.ink)
                }
                PrimaryAction(next, onClick = onward)
                SourceLine(duel?.snapshot)
            } else Box(Modifier.fillMaxWidth().heightIn(min = footer)) {
                Text(if (duel == null) "Dealing the cards…" else "Tap the token with the bigger market cap.", style = MaterialTheme.typography.titleMedium,
                    color = Ink.onMat, textAlign = TextAlign.Center, modifier = Modifier.align(Alignment.TopCenter).fillMaxWidth())
                Box(Modifier.align(Alignment.BottomCenter)) { SourceLine(null) }
            }
        }
    }
}

@Composable private fun FusePicture() {
    Column(Modifier.fillMaxWidth().paper().padding(18.dp), verticalArrangement = Arrangement.spacedBy(14.dp)) {
        Box(Modifier.fillMaxWidth().clip(RoundedCornerShape(12.dp)).background(Ink.mat).padding(12.dp)) {
            FuseBar(6200, 10_000)
        }
        Row(horizontalArrangement = Arrangement.spacedBy(10.dp), verticalAlignment = Alignment.CenterVertically) {
            Tag("Right pick", Ink.signal)
            Text("100", style = cardStyle.copy(fontSize = 28.sp), color = Ink.ink)
            Text("+ speed", style = MaterialTheme.typography.labelLarge, color = Ink.inkSoft)
            Text("50", style = cardStyle.copy(fontSize = 28.sp), color = Ink.ink)
        }
    }
}

@Composable private fun DailyPicture() {
    Box(contentAlignment = Alignment.Center) {
        CardBack(Modifier.size(104.dp, 146.dp).graphicsLayer { rotationZ = -12f; translationX = -70f }, monogram = 0.sp)
        CardBack(Modifier.size(104.dp, 146.dp).graphicsLayer { rotationZ = 10f; translationX = 70f }, monogram = 0.sp)
        CardBack(Modifier.size(112.dp, 158.dp), monogram = 34.sp)
    }
}
