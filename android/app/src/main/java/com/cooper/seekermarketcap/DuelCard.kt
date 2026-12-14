package com.cooper.seekermarketcap

import androidx.compose.animation.core.animateFloatAsState
import androidx.compose.foundation.LocalIndication
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.interaction.MutableInteractionSource
import androidx.compose.foundation.interaction.collectIsPressedAsState
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.BasicText
import androidx.compose.foundation.text.TextAutoSize
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.remember
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.draw.drawBehind
import androidx.compose.ui.draw.drawWithContent
import androidx.compose.ui.draw.shadow
import androidx.compose.ui.geometry.CornerRadius
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.geometry.Size
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.TransformOrigin
import androidx.compose.ui.graphics.drawscope.Stroke
import androidx.compose.ui.graphics.drawscope.clipRect
import androidx.compose.ui.graphics.graphicsLayer
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.clearAndSetSemantics
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.TextUnit
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.compose.ui.zIndex
import kotlin.math.abs

/** Maps an overall reveal progress onto one beat of the flip sequence. */
internal fun Float.segment(start: Float, end: Float) = ((this - start) / (end - start)).coerceIn(0f, 1f)
private fun easeOut(t: Float) = 1f - (1f - t) * (1f - t) * (1f - t)

/**
 * One collectible stat card. Before the reveal its stat rows print face down;
 * on reveal they flip over one by one, the cap counts up and the winner is stamped.
 */
@Composable internal fun TradingCard(
    coin: Coin, cap: Double?, stats: TokenStats?, reveal: Float,
    picked: Boolean, winner: Boolean, missed: Boolean, enabled: Boolean, tilt: Float,
    onTap: () -> Unit, modifier: Modifier = Modifier,
) {
    val shape = RoundedCornerShape(18.dp)
    val interaction = remember { MutableInteractionSource() }
    val pressed by interaction.collectIsPressedAsState()
    val press by animateFloatAsState(if (pressed) .96f else 1f, label = "press")
    val lift = if (winner && cap != null) easeOut(reveal.segment(.45f, .85f)) else 0f
    val edge = when { missed -> Ink.red; picked -> Ink.signal; else -> Ink.foil }
    val spoken = buildString {
        // On the clock: the name, the ticker and the one-word hint, so both cards are heard well inside ten seconds.
        append(coin.name).append(", ").append(coin.symbol)
        if (cap == null) coin.tag?.let { append(", ").append(it) }
        else listOfNotNull(coin.chain, coin.tag).takeIf { it.isNotEmpty() }?.let { append(". ").append(it.joinToString(", ")) }
        if (cap != null) append(". Market cap ").append(dollars(cap)).append(if (winner) ". Bigger" else "")
        if (picked) append(". Your pick")
    }
    Box(modifier
        .zIndex(if (winner) 1f else 0f)
        .graphicsLayer {
            rotationZ = tilt * (1f - lift)
            scaleX = press * (1f + .03f * lift); scaleY = scaleX
            translationY = -10.dp.toPx() * lift
        }
        .shadow((8 + 10 * lift).dp, shape, ambientColor = Ink.shadow, spotColor = Ink.shadow)
        .clip(shape).background(Ink.paper)
        .drawWithContent {
            drawContent()
            val t = reveal.segment(.55f, 1f)
            if (winner && cap != null && t > 0f && t < 1f) {
                val x = -size.width + t * size.width * 2.4f
                drawRect(Brush.linearGradient(listOf(Color.Transparent, Color.White.copy(alpha = .6f), Ink.foil.copy(alpha = .35f),
                    Color.Transparent), start = Offset(x, 0f), end = Offset(x + size.width * .7f, size.height)))
            }
        }
        .border(if (picked) 3.dp else 1.5.dp, edge, shape)
        .clickable(interaction, LocalIndication.current, enabled = enabled, role = Role.Button, onClick = onTap)
        .clearAndSetSemantics { contentDescription = spoken }
    ) {
        Column(Modifier.fillMaxSize().padding(10.dp), verticalArrangement = Arrangement.spacedBy(6.dp)) {
            BasicText(coin.symbol, maxLines = 1,
                style = cardStyle.copy(color = Ink.ink, fontSize = 28.sp, lineHeight = 30.sp),
                autoSize = TextAutoSize.StepBased(minFontSize = 14.sp, maxFontSize = 28.sp, stepSize = 1.sp))
            // The stamp lands along the bottom of the art window, below the logo, so the token stays in view.
            Box(Modifier.fillMaxWidth().weight(1f).zIndex(1f)) {
                ArtWindow(coin, Modifier.fillMaxSize())
                if (winner && cap != null) {
                    Stamp("TRUMPS", reveal.segment(.5f, .8f), Modifier.align(Alignment.BottomCenter).offset(y = (-8).dp))
                }
            }
            Text(coin.name, color = Ink.inkSoft, style = MaterialTheme.typography.labelMedium,
                maxLines = 1, overflow = TextOverflow.Ellipsis)
            HintChips(coin)
            val countUp = easeOut(reveal.segment(0f, .55f))
            StatRow("MARKET CAP", cap?.let { compactDollars(it * (.35 + .65 * countUp)) }, reveal.segment(0f, .3f), big = true)
            // Once the card is turned, a stat the snapshot doesn't have (JLP has no rank) prints a dash:
            // left face down it read as a card that never opened.
            val none = "—".takeIf { cap != null }
            StatRow("PRICE", stats?.price?.let(::priceText) ?: none, reveal.segment(.1f, .4f))
            StatRow("24H", stats?.change24h?.let(::changeText) ?: none, reveal.segment(.18f, .48f),
                tone = if (isDown(stats?.change24h)) Ink.redInk else Ink.ink)
            StatRow("RANK", stats?.rank?.let { "#$it" } ?: none, reveal.segment(.26f, .56f))
        }
        if (picked) {
            Tag("Your pick", if (missed) Ink.redInk else Ink.signal, if (missed) Ink.onMat else Ink.ink,
                Modifier.align(Alignment.TopEnd).padding(top = 10.dp, end = 10.dp))
        }
    }
}

/**
 * Up to two printed hints under the name: the home chain (outlined) and the CoinGecko category (filled).
 * They narrow the field without giving the cap away; nothing is drawn when the snapshot has no hints.
 */
@Composable private fun HintChips(coin: Coin) {
    if (coin.chain == null && coin.tag == null) return
    val shape = RoundedCornerShape(4.dp)
    val style = tagStyle.copy(fontSize = 10.sp, lineHeight = 12.sp, letterSpacing = .6.sp)
    Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.spacedBy(4.dp)) {
        coin.chain?.let {
            Text(it.uppercase(), style = style, color = Ink.ink, maxLines = 1, softWrap = false, overflow = TextOverflow.Ellipsis,
                modifier = Modifier.weight(1f, fill = false).clip(shape).border(1.dp, Ink.inkSoft, shape)
                    .padding(horizontal = 5.dp, vertical = 2.dp))
        }
        coin.tag?.let {
            Text(it.uppercase(), style = style, color = Ink.ink, maxLines = 1, softWrap = false, overflow = TextOverflow.Ellipsis,
                modifier = Modifier.weight(1f, fill = false).clip(shape).background(Ink.paperShade)
                    .border(1.dp, Ink.paperShade, shape).padding(horizontal = 5.dp, vertical = 2.dp))
        }
    }
}

@Composable private fun ArtWindow(coin: Coin, modifier: Modifier) {
    val shape = RoundedCornerShape(12.dp)
    Box(modifier.clip(shape)
        .background(Brush.radialGradient(listOf(Color.White, Ink.paperShade)))
        .drawBehind {
            // Printed halftone, denser toward the corners.
            val step = 7.dp.toPx()
            val center = Offset(size.width / 2, size.height / 2)
            val reach = center.getDistance()
            var y = step / 2
            while (y < size.height) {
                var x = step / 2
                while (x < size.width) {
                    val d = (Offset(x, y) - center).getDistance() / reach
                    drawCircle(Ink.foil, radius = 1.6.dp.toPx() * d, center = Offset(x, y))
                    x += step
                }
                y += step
            }
        }
        .border(1.dp, Ink.foil, shape),
        contentAlignment = Alignment.Center) {
        BoxWithConstraints(Modifier.fillMaxSize(), contentAlignment = Alignment.Center) {
            val logo = minOf(76.dp, maxHeight * .6f, maxWidth * .6f)
            Box(Modifier.shadow(6.dp, CircleShape, ambientColor = Ink.shadow, spotColor = Ink.shadow)) {
                TokenLogo(coin.id, logo, coin.image, coin.symbol, CircleShape)
            }
        }
    }
}

@Composable private fun StatRow(label: String, value: String?, flip: Float, big: Boolean = false, tone: Color = Ink.ink) {
    val rowModifier = if (big) Modifier.clip(RoundedCornerShape(6.dp)).background(Ink.paperShade)
        .padding(horizontal = 6.dp, vertical = 4.dp) else Modifier.padding(horizontal = 6.dp)
    Row(Modifier.fillMaxWidth().then(rowModifier), verticalAlignment = Alignment.CenterVertically) {
        Text(label, style = tagStyle.copy(fontSize = 11.sp, letterSpacing = .5.sp), color = Ink.inkSoft,
            maxLines = 1, modifier = Modifier.weight(1f))
        val faceUp = value != null && flip >= .5f
        val turn = if (value == null) 0f else if (faceUp) (1f - (flip - .5f) * 2f) * -90f else flip * 2f * 90f
        Box(Modifier.graphicsLayer { rotationX = turn; cameraDistance = 14f * density }, contentAlignment = Alignment.CenterEnd) {
            if (faceUp) {
                Text(value, color = tone, maxLines = 1,
                    style = cardStyle.copy(fontSize = if (big) 22.sp else 16.sp, lineHeight = if (big) 23.sp else 18.sp))
            } else {
                FaceDown(if (big) 60.dp else 42.dp, if (big) 17.dp else 12.dp)
            }
        }
    }
}

/** A stat printed face down: card-back hatching in place of the number. */
@Composable private fun FaceDown(width: Dp, height: Dp) {
    Box(Modifier.size(width, height).clip(RoundedCornerShape(3.dp)).background(Ink.matDeep).drawBehind {
        val gap = 5.dp.toPx()
        var x = -size.height
        while (x < size.width) {
            drawLine(Ink.matLine, Offset(x, size.height), Offset(x + size.height, 0f), 1.4.dp.toPx())
            x += gap
        }
    })
}

/** The yellow stamp that lands on a card: TRUMPS on the winner, the day's standing on a result ([caption] is its small second line). */
@Composable internal fun Stamp(text: String, progress: Float, modifier: Modifier = Modifier, caption: String? = null) {
    if (progress <= 0f) return
    val shape = RoundedCornerShape(8.dp)
    val landing = 1f + .9f * (1f - easeOut(progress))
    Column(modifier
        .graphicsLayer { rotationZ = -9f; scaleX = landing; scaleY = landing; alpha = (progress * 2f).coerceAtMost(1f) }
        .shadow(6.dp, shape, ambientColor = Ink.shadow, spotColor = Ink.shadow)
        .background(Ink.signal, shape).border(2.5.dp, Ink.ink, shape)
        .padding(horizontal = 12.dp, vertical = 3.dp), horizontalAlignment = Alignment.CenterHorizontally) {
        Text(text, style = cardStyle.copy(fontSize = 24.sp, lineHeight = 26.sp, letterSpacing = 1.sp), color = Ink.ink, maxLines = 1)
        if (caption != null) Text(caption, style = tagStyle, color = Ink.ink, maxLines = 1, modifier = Modifier.padding(bottom = 3.dp))
    }
}

/** The back of a Cap Duel card: graphite lattice, foil edge, yellow monogram. */
@Composable internal fun CardBack(modifier: Modifier = Modifier, monogram: TextUnit = 18.sp, corner: Dp = 10.dp, frame: Color = Ink.signal) {
    val shape = RoundedCornerShape(corner)
    Box(modifier.clip(shape).background(Ink.matDeep).border(1.5.dp, Ink.foil, shape).drawBehind {
        val step = 8.dp.toPx()
        val line = Ink.matLine.copy(alpha = .75f)
        clipRect {
            var x = -size.height
            while (x < size.width + size.height) {
                drawLine(line, Offset(x, 0f), Offset(x + size.height, size.height), .8.dp.toPx())
                drawLine(line, Offset(x, size.height), Offset(x + size.height, 0f), .8.dp.toPx())
                x += step
            }
        }
        val inset = 4.dp.toPx()
        drawRoundRect(frame, Offset(inset, inset), Size(size.width - inset * 2, size.height - inset * 2),
            CornerRadius(corner.toPx() * .6f), style = Stroke(1.2.dp.toPx()))
    }, contentAlignment = Alignment.Center) {
        if (monogram.value > 0f) Text("CD", style = cardStyle.copy(fontSize = monogram, lineHeight = monogram), color = Ink.signal)
    }
}

@Composable internal fun VsSeal(modifier: Modifier = Modifier) {
    Box(modifier.size(54.dp).graphicsLayer { rotationZ = -10f }
        .shadow(8.dp, CircleShape, ambientColor = Ink.shadow, spotColor = Ink.shadow)
        .background(Ink.signal, CircleShape).border(2.5.dp, Ink.ink, CircleShape)
        .clearAndSetSemantics {}, contentAlignment = Alignment.Center) {
        Text("VS", style = cardStyle.copy(fontSize = 22.sp, lineHeight = 22.sp), color = Ink.ink)
    }
}

/** The ten-second fuse: drains left to right, turns red for the last three seconds. */
/** The running fuse. It reads the clock itself, so a frame of the countdown redraws this bar and not the whole question. */
@Composable internal fun LiveFuse(limitMs: Long, left: () -> Long) = FuseBar(left(), limitMs)

@Composable internal fun FuseBar(leftMs: Long, limitMs: Long, modifier: Modifier = Modifier, frozen: Boolean = false) {
    val fraction = (leftMs.toFloat() / limitMs).coerceIn(0f, 1f)
    val seconds = ((leftMs + 999) / 1000).toInt()
    val urgent = leftMs <= 3000
    Row(modifier.fillMaxWidth().clearAndSetSemantics { contentDescription = if (frozen) "Played with $seconds seconds left" else "$seconds seconds left" },
        verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(10.dp)) {
        Box(Modifier.weight(1f).height(10.dp).clip(CircleShape).background(Ink.matShade)) {
            Box(Modifier.fillMaxHeight().fillMaxWidth(fraction).clip(CircleShape).background(if (urgent) Ink.red else Ink.signal))
        }
        Text("${seconds}s", style = cardStyle.copy(fontSize = 22.sp, lineHeight = 24.sp),
            color = if (urgent) Ink.signal else Ink.onMat, modifier = Modifier.widthIn(min = 34.dp))
    }
}

/** Five mini cards: played rounds face up, the current one framed, the rest face down. */
@Composable internal fun RoundPips(match: Match) {
    Row(horizontalArrangement = Arrangement.spacedBy(5.dp),
        modifier = Modifier.clearAndSetSemantics { contentDescription = "Duel ${match.index} of 5" }) {
        for (i in 1..5) {
            val pick = match.answers.find { it.index == i }
            val size = Modifier.size(19.dp, 27.dp)
            when {
                pick != null -> Box(size.clip(RoundedCornerShape(4.dp)).background(if (pick.correct) Ink.signal else Ink.red)
                    .border(1.dp, Ink.ink, RoundedCornerShape(4.dp)), contentAlignment = Alignment.Center) {
                    CapIcon(if (pick.correct) CapGlyph.Check else CapGlyph.Close, Modifier.size(12.dp),
                        if (pick.correct) Ink.ink else Ink.onMat)
                }
                i == match.index -> CardBack(size, monogram = 0.sp, corner = 4.dp, frame = Ink.signal)
                else -> CardBack(size.graphicsLayer { alpha = .45f }, monogram = 0.sp, corner = 4.dp, frame = Ink.matLine)
            }
        }
    }
}

/** A small printed card with a token logo, for fanned hands. */
@Composable internal fun MiniLogoCard(coin: Coin, modifier: Modifier = Modifier) {
    Column(modifier.size(78.dp, 108.dp).paper(RoundedCornerShape(10.dp), 6.dp).padding(6.dp),
        horizontalAlignment = Alignment.CenterHorizontally, verticalArrangement = Arrangement.SpaceBetween) {
        Box(Modifier.fillMaxWidth().weight(1f).clip(RoundedCornerShape(7.dp))
            .background(Brush.radialGradient(listOf(Color.White, Ink.paperShade))), contentAlignment = Alignment.Center) {
            TokenLogo(coin.id, 42.dp, coin.image, coin.symbol, CircleShape)
        }
        Text(coin.symbol, style = cardStyle.copy(fontSize = 16.sp, lineHeight = 18.sp), color = Ink.ink, maxLines = 1,
            modifier = Modifier.padding(top = 4.dp))
    }
}

/** Shown before the server's hand arrives; the same line-up as `showcaseIds` on the server. */
internal val starterHand = listOf(
    Coin("solana", "Solana", "SOL"), Coin("seeker", "Seeker", "SKR", "https://coin-images.coingecko.com/coins/images/70974/large/seeker-logo.jpg?1764922774"), Coin("ethereum", "Ethereum", "ETH"),
    Coin("bitcoin", "Bitcoin", "BTC"), Coin("pepe", "Pepe", "PEPE"),
)

/** Five cards fanned like a dealt hand, the middle one on top. */
@Composable internal fun FannedHand(coins: List<Coin>, modifier: Modifier = Modifier) {
    val hand = coins.take(5)
    val middle = (hand.size - 1) / 2f
    Box(modifier.fillMaxWidth().height(156.dp).padding(top = 6.dp).clearAndSetSemantics {}, contentAlignment = Alignment.TopCenter) {
        hand.forEachIndexed { i, coin ->
            val step = i - middle
            MiniLogoCard(coin, Modifier.zIndex(-abs(step))
                .offset(x = (step * 56).dp, y = (abs(step) * 9).dp)
                .graphicsLayer { rotationZ = step * 8f; transformOrigin = TransformOrigin(.5f, 1f) })
        }
    }
}
