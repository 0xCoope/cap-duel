package com.cooper.seekermarketcap

import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.verticalScroll
import androidx.compose.foundation.background
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.*
import androidx.compose.runtime.Composable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.draw.rotate
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.hapticfeedback.HapticFeedbackType
import androidx.compose.ui.platform.LocalHapticFeedback
import androidx.compose.ui.semantics.LiveRegionMode
import androidx.compose.ui.semantics.clearAndSetSemantics
import androidx.compose.ui.semantics.liveRegion
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp

@Composable private fun DuelArt() {
    BoxWithConstraints(Modifier.fillMaxWidth().height(163.dp).clearAndSetSemantics {}) {
        val w = maxWidth * .53f
        Box(Modifier.align(Alignment.CenterStart).offset(x = 8.dp, y = (-8).dp).rotate(-8f).width(w)
            .height(96.dp).clip(RoundedCornerShape(20.dp)).background(Ink.peach), contentAlignment = Alignment.Center) {
            Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                TokenLogo("bonk", 38.dp)
                Text("BONK", color = Ink.dark, fontWeight = FontWeight.Black, fontSize = 28.sp, letterSpacing = (-1).sp)
            }
        }
        Box(Modifier.align(Alignment.CenterEnd).offset(x = (-7).dp, y = 12.dp).rotate(7f).width(w)
            .height(96.dp).clip(RoundedCornerShape(20.dp)).background(Ink.purple), contentAlignment = Alignment.Center) {
            Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                TokenLogo("dogwifcoin", 38.dp)
                Text("WIF", color = Ink.dark, fontWeight = FontWeight.Black, fontSize = 28.sp, letterSpacing = (-1).sp)
            }
        }
    }
}
@Composable internal fun Welcome(state: WalletAuthState, connect: () -> Unit) {
    BrandBar("SOLANA SEEKER")
    Spacer(Modifier.height(8.dp))
    Text("Which cap\nis bigger?", color = Ink.text, fontSize = 51.sp, lineHeight = 52.sp,
        letterSpacing = (-2.6).sp, fontWeight = FontWeight.ExtraBold)
    BodyText("Pick the token with the bigger market cap. Five questions, one point for each correct pick.")
    DuelArt()
    PrimaryAction(if (state.busy) "Waiting for wallet…" else "Sign in with Seeker", !state.busy, connect)
    BodyText("Sign a message to connect your wallet. Playing is free.")
    if (!state.error.isNullOrBlank()) Text(state.error.orEmpty(), color = Ink.red, style = MaterialTheme.typography.bodyMedium)
}

@Composable internal fun HomeScreen(controller: GameSession) {
    val home = controller.home
    BrandBar("SOLANA SEEKER")
    Title("Which cap is bigger?")
    BodyText("Two tokens per question. Pick the one with the bigger market cap.")
    DuelArt()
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
                Stat("rank", home.weekly.rank?.let { "#" + it } ?: "—", Modifier.weight(1f))
                Stat("streak (days)", home.player.streak.toString(), Modifier.weight(1f))
            }
        }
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
    BoxWithConstraints(Modifier.fillMaxSize()) {
        val viewport = maxHeight
        Column(
            Modifier.fillMaxWidth().verticalScroll(rememberScrollState()).heightIn(min = viewport)
                .padding(start = 22.dp, end = 22.dp, top = 9.dp, bottom = 16.dp),
            verticalArrangement = Arrangement.SpaceBetween,
        ) {
            Column(verticalArrangement = Arrangement.spacedBy(15.dp)) {
                BrandBar("QUESTION " + match.index + " / 5")
                Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.spacedBy(5.dp)) {
                    for (i in 1..5) {
                        val answered = match.answers.find { it.index == i }
                        val tint = when { answered?.correct == true -> Ink.lime; answered != null -> Ink.red; i == match.index -> Ink.purple; else -> Ink.line }
                        Spacer(Modifier.weight(1f).height(4.dp).clip(RoundedCornerShape(4.dp)).background(tint))
                    }
                }
                Title("Which has the bigger market cap?")
                SectionLabel("Score " + match.score + " / 5")
            }
            Column(Modifier.fillMaxWidth().padding(top = 20.dp), verticalArrangement = Arrangement.spacedBy(12.dp)) {
                RoundChoices(controller, match, pair, pick)
            }
        }
    }
}

@Composable private fun Results(controller: GameSession, match: Match) {
    BrandBar("GAME COMPLETE")
    Title(if (match.score == 5) "Perfect game!" else "Game result")
    Text(match.score.toString() + " / 5", color = Ink.lime, fontSize = 64.sp, fontWeight = FontWeight.ExtraBold,
        letterSpacing = (-4).sp, lineHeight = 72.sp)
    Badges(match.answers)
    Plate {
        Stat("points earned", "+" + match.score)
        val rank = (match.weekly ?: controller.home?.weekly)?.rank
        BodyText(rank?.let { "Your weekly rank · #" + it } ?: "No weekly rank yet")
    }
    PrimaryAction("Play again", !controller.busy, controller::play)
    SecondaryAction("Game review", !controller.busy) { controller.openReview(match.id) }
    SecondaryAction("Leaderboard", !controller.busy) { controller.board() }
}

@Composable private fun RoundChoices(controller: GameSession, match: Match, pair: Pairing, pick: Pick?) {
    val waiting = controller.pendingChoice
    fun tag(coin: Coin): String? = when {
        pick != null && pick.winner == coin.id -> "✓  Correct answer"
        pick != null && pick.selected == coin.id -> "×  Your pick"
        waiting == coin.id -> "Your pick"
        else -> null
    }
    val haptics = LocalHapticFeedback.current
    val choose: (Coin) -> Unit = { coin ->
        haptics.performHapticFeedback(HapticFeedbackType.LongPress)
        controller.choose(coin.id)
    }
    CoinCard(pair.left, Ink.peach, pick?.leftCap, tag(pair.left), pick == null && waiting == null && !controller.busy) { choose(pair.left) }
    CoinCard(pair.right, Ink.purple, pick?.rightCap, tag(pair.right), pick == null && waiting == null && !controller.busy) { choose(pair.right) }
    if (pick != null) {
        Column(Modifier.semantics { liveRegion = LiveRegionMode.Polite }) {
            Text(if (pick.correct) "Correct!" else "Incorrect", color = if (pick.correct) Ink.lime else Ink.red,
                fontWeight = FontWeight.Bold, style = MaterialTheme.typography.titleLarge)
            BodyText(marketCapComparison(pick))
        }
        PrimaryAction(if (match.index == 5) "See result" else "Next", !controller.busy, controller::next)
    } else if (waiting != null && controller.busy) {
        BodyText("Saving your pick…")
    }
    SourceLine(if (pick != null) match.snapshot else null)
}
