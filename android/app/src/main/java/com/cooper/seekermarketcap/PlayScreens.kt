package com.cooper.seekermarketcap

import android.animation.ValueAnimator
import androidx.compose.animation.core.Animatable
import androidx.compose.animation.core.LinearEasing
import androidx.compose.animation.core.tween
import androidx.compose.foundation.Canvas
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.zIndex
import androidx.compose.ui.draw.clip
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.StrokeCap
import androidx.compose.ui.graphics.graphicsLayer
import androidx.compose.ui.hapticfeedback.HapticFeedbackType
import androidx.compose.ui.platform.LocalHapticFeedback
import androidx.compose.ui.semantics.LiveRegionMode
import androidx.compose.ui.semantics.liveRegion
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.Density
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.lifecycle.Lifecycle
import androidx.lifecycle.compose.LifecycleResumeEffect
import androidx.lifecycle.compose.LocalLifecycleOwner
import kotlin.math.PI
import kotlin.math.cos
import kotlin.math.sin

@Composable internal fun Welcome(state: WalletAuthState, connect: () -> Unit) {
    BrandBar("SOLANA SEEKER")
    HomeHero()
    Title("Which cap is bigger?")
    BodyText("Pick the token with the higher market cap. Five matchups, one point for each correct pick.")
    PrimaryAction(if (state.busy) "Waiting for wallet…" else "Sign in with Seeker", !state.busy, connect)
    BodyText("Sign a message to connect your wallet. Playing is free.")
    if (!state.error.isNullOrBlank()) Text(state.error.orEmpty(), color = Ink.red, style = MaterialTheme.typography.bodyMedium)
}

@Composable internal fun HomeScreen(controller: GameSession) {
    val home = controller.home
    BrandBar("SOLANA SEEKER")
    HomeHero()
    Title("Which cap is bigger?")
    BodyText("Pick the larger market cap in five head-to-head matchups.")
    if (home != null) {
        val active = home.active
        PrimaryAction(when {
            active == null -> "Start game"
            active.phase == "reveal" -> "Resume · answer " + active.index + " of 5"
            else -> "Resume · question " + active.index + " of 5"
        }, !controller.busy, controller::play)
        Plate {
            SectionLabel("This week")
            Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                Stat("points", home.weekly.points.toString(), Modifier.weight(1f))
                Stat("rank", home.weekly.rank?.let { "#$it" } ?: "—", Modifier.weight(1f))
                Stat("streak (days)", home.player.streak.toString(), Modifier.weight(1f))
            }
        }
    }
}

// Pin the two choices to the midpoint. On a short screen or at large font sizes,
// the header and the feedback panel set natural bounds and the column scrolls.
private object DuelArrangement : Arrangement.Vertical {
    override fun Density.arrange(totalSize: Int, sizes: IntArray, outPositions: IntArray) {
        val footer = totalSize - sizes[2]
        outPositions[0] = 0
        outPositions[1] = ((totalSize - sizes[1]) / 2).coerceIn(sizes[0], maxOf(sizes[0], footer - sizes[1]))
        outPositions[2] = footer
    }
}

@Composable internal fun PlayScreen(controller: GameSession) {
    val match = controller.game ?: return
    if (match.phase == "result") {
        ScrollPage { Results(controller, match) }
        return
    }
    val pick = match.answers.find { it.index == match.index && match.phase == "reveal" }
    val pair = pick?.pair ?: match.question ?: return
    val lifecycle = LocalLifecycleOwner.current.lifecycle
    val haptics = LocalHapticFeedback.current
    val progress = remember(match.id, match.index) { Animatable(1f) }
    var submitted by remember(match.id, match.index) { mutableStateOf<String?>(null) }
    var moving by remember(match.id, match.index) { mutableStateOf(false) }
    LifecycleResumeEffect(match.id, match.index) {
        onPauseOrDispose { submitted = null; moving = false }
    }
    LaunchedEffect(match.id, match.index, pick?.selected) {
        if (pick == null || submitted != pick.selected) return@LaunchedEffect
        submitted = null
        if (!lifecycle.currentState.isAtLeast(Lifecycle.State.RESUMED)) return@LaunchedEffect
        haptics.performHapticFeedback(if (pick.correct) HapticFeedbackType.Confirm else HapticFeedbackType.Reject)
        if (!ValueAnimator.areAnimatorsEnabled()) return@LaunchedEffect
        progress.snapTo(0f)
        moving = true
        try {
            progress.animateTo(1f, tween(if (pick.correct) 760 else 340, easing = LinearEasing))
        } finally {
            moving = false
        }
    }
    val waiting = controller.pendingChoice
    val enabled = pick == null && waiting == null && !controller.busy
    BoxWithConstraints(Modifier.fillMaxSize()) {
        val viewport = maxHeight
        Column(
            Modifier.fillMaxWidth().verticalScroll(rememberScrollState()).heightIn(min = viewport)
                .padding(start = 21.dp, end = 21.dp, top = 10.dp, bottom = 14.dp),
            verticalArrangement = DuelArrangement,
        ) {
            Column(Modifier.fillMaxWidth().padding(bottom = 14.dp), verticalArrangement = Arrangement.spacedBy(12.dp)) {
                BrandBar("QUESTION " + match.index + " / 5")
                RoundProgress(match)
                Text("Which has the bigger market cap?", fontFamily = DisplayFace, fontWeight = FontWeight.Bold,
                    color = Ink.text, fontSize = 38.sp, lineHeight = 39.sp, letterSpacing = (-0.4).sp)
                SectionLabel("Score " + match.score + " / 5")
            }
            Column(Modifier.fillMaxWidth(), horizontalAlignment = Alignment.CenterHorizontally) {
                val choices = listOf(pair.left to pick?.leftCap, pair.right to pick?.rightCap)
                choices.forEachIndexed { side, (coin, value) ->
                    if (side == 1) VersusDivider()
                    val winner = pick?.winner == coin.id
                    val wrongPick = pick != null && !pick.correct && pick.selected == coin.id
                    val tag = when {
                        winner -> "✓  Correct answer"
                        wrongPick -> "×  Your pick"
                        waiting == coin.id -> "Your pick"
                        else -> null
                    }
                    val tone = when {
                        wrongPick -> Ink.red
                        winner -> Ink.lime
                        pick != null -> Color(0xFFCCCBD6)
                        side == 0 -> Ink.lime
                        else -> Ink.purple
                    }
                    Box(Modifier.fillMaxWidth().zIndex(if (moving && winner) 1f else 0f).graphicsLayer {
                        if (moving && wrongPick) {
                            val t = progress.value
                            translationX = sin(t * PI * 6).toFloat() * (1 - t) * 8.dp.toPx()
                        }
                    }) {
                        CoinCard(coin, tone, value, tag, enabled) {
                            if (enabled && submitted == null) {
                                submitted = coin.id
                                controller.choose(coin.id)
                            }
                        }
                        if (moving && winner && pick?.correct == true) {
                            WinSparks(Modifier.matchParentSize()) { progress.value }
                        }
                    }
                }
            }
            Column(Modifier.fillMaxWidth().padding(top = 14.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
                if (pick != null) {
                    RoundVerdict(pick)
                    PrimaryAction(if (match.index == 5) "See result" else "Next", !controller.busy, controller::next)
                } else if (waiting != null && controller.busy) {
                    BodyText("Saving your pick…")
                }
                SourceLine(if (pick != null) match.snapshot else null)
            }
        }
    }
}

@Composable private fun RoundProgress(match: Match) {
    Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.spacedBy(5.dp)) {
        for (index in 1..5) {
            val answered = match.answers.find { it.index == index }
            val tint = when {
                answered?.correct == true -> Ink.lime
                answered != null -> Ink.red
                index == match.index -> Ink.purple
                else -> Ink.line
            }
            Spacer(Modifier.weight(1f).height(4.dp).clip(CircleShape).background(tint))
        }
    }
}

@Composable private fun VersusDivider() {
    Row(Modifier.fillMaxWidth().height(26.dp), verticalAlignment = Alignment.CenterVertically,
        horizontalArrangement = Arrangement.Center) {
        HorizontalDivider(Modifier.width(28.dp), color = Ink.line)
        Text("VS", Modifier.padding(horizontal = 9.dp), color = Ink.soft, fontFamily = DisplayFace,
            fontWeight = FontWeight.Bold, fontSize = 13.sp, letterSpacing = 1.sp)
        HorizontalDivider(Modifier.width(28.dp), color = Ink.line)
    }
}

@Composable private fun RoundVerdict(pick: Pick) {
    val accent = if (pick.correct) Ink.lime else Ink.red
    Row(Modifier.fillMaxWidth().semantics { liveRegion = LiveRegionMode.Polite }
        .background(Ink.surface, RoundedCornerShape(16.dp)).padding(horizontal = 14.dp, vertical = 10.dp),
        verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(12.dp)) {
        Box(Modifier.size(34.dp).background(accent.copy(alpha = .12f), CircleShape), contentAlignment = Alignment.Center) {
            CapIcon(if (pick.correct) CapGlyph.Check else CapGlyph.Close, Modifier.size(20.dp), accent)
        }
        Column(Modifier.weight(1f)) {
            Text(if (pick.correct) "Correct!" else "Incorrect", color = accent, fontWeight = FontWeight.Bold,
                style = MaterialTheme.typography.titleMedium)
            BodyText(marketCapComparison(pick))
        }
    }
}

@Composable private fun WinSparks(modifier: Modifier, progress: () -> Float) {
    val colors = listOf(Ink.lime, Ink.purple, Color(0xFFFFC584), Ink.text)
    Canvas(modifier) {
        val t = progress()
        // Two staggered bursts originate on the winning card. Only this
        // draw pass updates each frame; it has no input or accessibility node.
        for (burst in 0..1) {
            val local = ((t - burst * .12f) / .88f).coerceIn(0f, 1f)
            if (local == 0f || local == 1f) continue
            val origin = Offset(size.width * if (burst == 0) .16f else .83f, size.height * if (burst == 0) .34f else .25f)
            for (i in 0 until 24) {
                val angle = (2 * PI * i / 24 + (i % 4) * .05 + burst * .17)
                val unit = Offset(cos(angle).toFloat(), sin(angle).toFloat())
                val speed = (48 + i * 19 % 65).dp.toPx()
                val travel = speed * (1f - (1f - local) * (1f - local))
                val point = origin + unit * travel + Offset(0f, 34.dp.toPx() * local * local)
                val color = colors[(i + burst) % colors.size].copy(alpha = (1f - local * local))
                if (i % 4 == 0) drawCircle(color, 2.dp.toPx() * (1 - local * .7f), point)
                else drawLine(color, point, point + unit * (8.dp.toPx() * (1 - local)), 2.4.dp.toPx(), StrokeCap.Round)
            }
        }
    }
}

@Composable private fun Results(controller: GameSession, match: Match) {
    BrandBar("GAME COMPLETE")
    Title(if (match.score == 5) "Perfect game!" else "Game result")
    val rank = (match.weekly ?: controller.home?.weekly)?.rank
    Column(Modifier.fillMaxWidth().clip(RoundedCornerShape(24.dp)).background(Ink.surface)
        .border(1.dp, Ink.line, RoundedCornerShape(24.dp)).padding(22.dp),
        verticalArrangement = Arrangement.spacedBy(14.dp)) {
        Row(Modifier.fillMaxWidth(), verticalAlignment = Alignment.CenterVertically) {
            Row(Modifier.weight(1f), verticalAlignment = Alignment.Bottom) {
                Text(match.score.toString(), fontFamily = DisplayFace, fontWeight = FontWeight.Bold, color = Ink.lime,
                    fontSize = 72.sp, lineHeight = 76.sp)
                Text(" / 5", fontFamily = DisplayFace, fontWeight = FontWeight.Bold, color = Ink.soft,
                    fontSize = 36.sp, lineHeight = 52.sp)
            }
            CapIcon(CapGlyph.Trophy, Modifier.size(40.dp), Ink.purple)
        }
        Badges(match.answers)
        HorizontalDivider(color = Ink.line)
        Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.spacedBy(16.dp)) {
            Stat("points earned", "+" + match.score, Modifier.weight(1f))
            Stat("weekly rank", rank?.let { "#$it" } ?: "—", Modifier.weight(1f))
        }
    }
    PrimaryAction("Play again", !controller.busy, controller::play)
    SecondaryAction("Game review", !controller.busy) { controller.openReview(match.id) }
    SecondaryAction("Leaderboard", !controller.busy) { controller.board() }
}
