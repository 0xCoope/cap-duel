package com.cooper.seekermarketcap

import androidx.compose.animation.AnimatedContent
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
import androidx.compose.ui.semantics.clearAndSetSemantics
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp

private data class IntroPage(val title: String, val body: String)

private val pages = listOf(
    IntroPage("Two cards.\nOne question.",
        "Each round deals two real tokens. Tap the one with the bigger market cap. Five rounds a game."),
    IntroPage("Ten seconds\na round.",
        "A right pick scores 100, plus up to 50 for speed. When the fuse runs out, the round scores zero."),
    IntroPage("A new Daily Duel\nevery day.",
        "The same five duels for every player, once a day. Keep your streak going and climb today’s board."),
    IntroPage("Play any\nSeeker.",
        "Challenge anyone by their .skr name, or tap the swords next to a player on the leaderboard. You both play the same five duels and see who read the market better."),
)

/** First-run walkthrough. Skippable, and reachable later from the ? on Home and from Settings. */
@Composable internal fun Onboarding(done: () -> Unit) {
    var page by rememberSaveable { mutableIntStateOf(0) }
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
                        0 -> DuelPicture()
                        1 -> FusePicture()
                        2 -> DailyPicture()
                        else -> FriendsArt(Modifier.size(206.dp, 180.dp))
                    }
                }
                Title(pages[index].title)
                BodyText(pages[index].body, Ink.onMat)
            }
        }
        Row(Modifier.fillMaxWidth().padding(vertical = 10.dp).clearAndSetSemantics {
            contentDescription = "Step ${page + 1} of ${pages.size}"
        }, horizontalArrangement = Arrangement.spacedBy(6.dp, Alignment.CenterHorizontally)) {
            pages.indices.forEach { i ->
                Box(Modifier.size(if (i == page) 22.dp else 8.dp, 8.dp).clip(CircleShape)
                    .background(if (i == page) Ink.signal else Ink.matLine))
            }
        }
        val last = page == pages.lastIndex
        PrimaryAction(if (last) "Let’s play" else "Next") { if (last) done() else page++ }
        Box(Modifier.fillMaxWidth(), contentAlignment = Alignment.Center) {
            if (!last) TextAction("Skip", onClick = done) else Spacer(Modifier.height(48.dp))
        }
    }
}

@Composable private fun DuelPicture() {
    Box(contentAlignment = Alignment.Center) {
        Row(horizontalArrangement = Arrangement.spacedBy(14.dp)) {
            MiniLogoCard(Coin("solana", "Solana", "SOL"), Modifier.graphicsLayer { rotationZ = 4f; scaleX = 1.35f; scaleY = 1.35f })
            Spacer(Modifier.width(28.dp))
            MiniLogoCard(Coin("bonk", "Bonk", "BONK"), Modifier.graphicsLayer { rotationZ = -4f; scaleX = 1.35f; scaleY = 1.35f })
        }
        VsSeal()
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
