package com.cooper.seekermarketcap

import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.Image
import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.border
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.*
import androidx.compose.runtime.Composable
import androidx.compose.runtime.CompositionLocalProvider
import androidx.compose.runtime.staticCompositionLocalOf
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.alpha
import androidx.compose.ui.draw.clip
import androidx.compose.ui.draw.shadow
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.Shape
import androidx.compose.ui.layout.Layout
import androidx.compose.ui.layout.Placeable
import androidx.compose.ui.platform.LocalDensity
import androidx.compose.ui.platform.LocalUriHandler
import androidx.compose.ui.res.painterResource
import androidx.compose.ui.semantics.clearAndSetSemantics
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.heading
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.LinkAnnotation
import androidx.compose.ui.text.SpanStyle
import androidx.compose.ui.text.TextLinkStyles
import androidx.compose.ui.text.buildAnnotatedString
import androidx.compose.ui.text.style.TextDecoration
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.text.withLink
import androidx.compose.ui.unit.Constraints
import androidx.compose.ui.unit.Density
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp

internal val LocalFeel = staticCompositionLocalOf<GameFeel?> { null }

/** Opens a web page. A phone with no browser does nothing, where openUri throws and took the app down. */
internal fun androidx.compose.ui.platform.UriHandler.openSafely(url: String) { runCatching { openUri(url) } }

/** Printed card stock: paper face, foil edge, a soft offset shadow onto the mat. */
internal fun Modifier.paper(shape: Shape = RoundedCornerShape(18.dp), elevation: Dp = 8.dp, edge: Color = Ink.foil) =
    this.shadow(elevation, shape, ambientColor = Ink.shadow, spotColor = Ink.shadow)
        .clip(shape).background(Ink.paper).border(1.5.dp, edge, shape)

@Composable internal fun TopBar(trailing: @Composable RowScope.() -> Unit = {}) {
    Row(Modifier.fillMaxWidth().heightIn(min = 48.dp), verticalAlignment = Alignment.CenterVertically) {
        Image(painterResource(R.drawable.duel_coins), contentDescription = null, modifier = Modifier.size(42.dp, 26.dp))
        Spacer(Modifier.width(8.dp))
        Text("CAP DUEL", style = cardStyle.copy(fontSize = 25.sp, lineHeight = 26.sp, letterSpacing = .6.sp), color = Ink.onMat,
            modifier = Modifier.semantics { heading() })
        Spacer(Modifier.weight(1f))
        trailing()
    }
}

@Composable internal fun BrandBar() = TopBar()

@Composable internal fun Title(text: String) {
    Text(text, color = Ink.onMat, style = MaterialTheme.typography.headlineLarge, modifier = Modifier.semantics { heading() })
}

@Composable internal fun BodyText(text: String, color: Color = Ink.onMatSoft, modifier: Modifier = Modifier) {
    Text(text, color = color, style = MaterialTheme.typography.bodyMedium, modifier = modifier)
}

@Composable internal fun Tag(text: String, background: Color = Ink.signal, color: Color = Ink.ink, modifier: Modifier = Modifier) {
    Text(text.uppercase(), style = tagStyle, color = color, maxLines = 1,
        modifier = modifier.clip(RoundedCornerShape(5.dp)).background(background).padding(horizontal = 7.dp, vertical = 3.dp))
}

// CoinGecko attribution guide: approved wording plus a link, next to the market data.
private const val COINGECKO_URL = "https://www.coingecko.com/?utm_source=cap-duel&utm_medium=referral"

/**
 * CoinGecko attribution, centred: "Data powered by" plus the official CoinGecko lockup
 * (from the CoinGecko Brand Kit, unmodified), linked to coingecko.com as their guide asks.
 * The whole pill is one 48dp link target; the snapshot time follows when market data is shown.
 */
@OptIn(ExperimentalLayoutApi::class)
@Composable internal fun SourceLine(snapshot: String? = null, onPaper: Boolean = false) {
    val uri = LocalUriHandler.current
    val soft = if (onPaper) Ink.inkSoft else Ink.onMatSoft
    FlowRow(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.Center,
        verticalArrangement = Arrangement.Center) {
        Row(Modifier.heightIn(min = 48.dp).clip(RoundedCornerShape(10.dp))
            .clickable(onClickLabel = "Open CoinGecko") { uri.openSafely(COINGECKO_URL) }
            .padding(horizontal = 8.dp)
            .semantics(mergeDescendants = true) { contentDescription = "Data powered by CoinGecko" },
            verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(7.dp)) {
            Text("Data powered by", color = soft, style = MaterialTheme.typography.labelSmall)
            Image(painterResource(if (onPaper) R.drawable.coingecko_lockup_on_light else R.drawable.coingecko_lockup_on_dark),
                contentDescription = null, modifier = Modifier.height(17.dp).aspectRatio(1000f / 219f))
        }
        snapshot?.let {
            Text(whenText(it), color = soft, style = MaterialTheme.typography.labelSmall,
                modifier = Modifier.heightIn(min = 48.dp).wrapContentHeight(Alignment.CenterVertically).padding(end = 8.dp))
        }
    }
}

@Composable internal fun PrimaryAction(label: String, enabled: Boolean = true, modifier: Modifier = Modifier, onClick: () -> Unit) {
    val shape = RoundedCornerShape(14.dp)
    Button(onClick, enabled = enabled, shape = shape,
        modifier = modifier.fillMaxWidth().heightIn(min = 56.dp)
            .shadow(if (enabled) 6.dp else 0.dp, shape, ambientColor = Ink.shadow, spotColor = Ink.shadow),
        colors = ButtonDefaults.buttonColors(containerColor = Ink.signal, contentColor = Ink.ink,
            disabledContainerColor = Ink.matShade, disabledContentColor = Ink.onMatSoft)) {
        Text(label, style = cardStyle.copy(fontSize = 21.sp, lineHeight = 22.sp, letterSpacing = .3.sp))
    }
}

/** An outlined button: white on the mat, or ink when it sits on paper ([onPaper]). */
@Composable internal fun SecondaryAction(label: String, enabled: Boolean = true, modifier: Modifier = Modifier, onPaper: Boolean = false,
    onClick: () -> Unit) {
    val ink = if (onPaper) Ink.ink else Ink.onMat
    OutlinedButton(onClick, enabled = enabled, modifier = modifier.fillMaxWidth().heightIn(min = 52.dp),
        shape = RoundedCornerShape(14.dp), border = BorderStroke(1.5.dp, if (enabled) ink else if (onPaper) Ink.foil else Ink.matLine),
        colors = ButtonDefaults.outlinedButtonColors(contentColor = ink, disabledContentColor = if (onPaper) Ink.inkSoft else Ink.onMatSoft)) {
        Text(label, style = MaterialTheme.typography.labelLarge)
    }
}

/**
 * The third button (0.9.4), for the small side roads: "Today's board", "Review", "Send app link".
 * A soft filled chip with a glyph, no border, 48dp tall: quieter than the outlined button, but
 * plainly a button, where the underlined text links it replaced read as fine print.
 * Paper grey with ink on a card ([onPaper]), a lifted graphite on the mat.
 */
@Composable internal fun ChipAction(label: String, glyph: CapGlyph? = null, enabled: Boolean = true, onPaper: Boolean = false,
    modifier: Modifier = Modifier, clickLabel: String? = null, compact: Boolean = false, onClick: () -> Unit) {
    val ink = if (onPaper) Ink.ink else Ink.onMat
    val shape = RoundedCornerShape(12.dp)
    Row(modifier.heightIn(min = 48.dp).alpha(if (enabled) 1f else .6f).clip(shape)
        .background(if (onPaper) Ink.paperShade else Ink.matLine)
        .clickable(enabled = enabled, role = Role.Button, onClickLabel = clickLabel, onClick = onClick)
        .padding(horizontal = if (compact) 8.dp else 12.dp, vertical = 10.dp),
        horizontalArrangement = Arrangement.spacedBy(if (compact) 5.dp else 7.dp, Alignment.CenterHorizontally),
        verticalAlignment = Alignment.CenterVertically) {
        if (glyph != null) CapIcon(glyph, Modifier.size(if (compact) 16.dp else 18.dp), ink)
        Text(label, color = ink, style = MaterialTheme.typography.labelLarge, maxLines = 1, overflow = TextOverflow.Ellipsis)
    }
}

/** One chip on its own line, centred. */
@Composable internal fun CenteredChip(label: String, glyph: CapGlyph? = null, enabled: Boolean = true, onPaper: Boolean = false,
    onClick: () -> Unit) {
    Box(Modifier.fillMaxWidth(), contentAlignment = Alignment.Center) { ChipAction(label, glyph, enabled, onPaper, onClick = onClick) }
}

/**
 * Two or three chips across the full width. Each gets the room its label needs and the spare room is shared
 * out equally; when the labels do not fit one line (a large system font, "Leaderboard" on a narrow phone)
 * the chips wrap onto a second line. Until 0.9.6 they shared the line in equal thirds and a label
 * that did not fit was cut ("Revi…").
 */
@Composable internal fun ChipRow(content: @Composable () -> Unit) {
    Layout(content, Modifier.fillMaxWidth()) { chips, constraints ->
        val gap = 8.dp.roundToPx()
        val width = constraints.maxWidth
        val wanted = chips.map { it.maxIntrinsicWidth(Constraints.Infinity).coerceAtMost(width) }
        // Fill lines greedily.
        val lines = mutableListOf(mutableListOf<Int>())
        var used = 0
        wanted.forEachIndexed { i, w ->
            val line = lines.last()
            if (line.isNotEmpty() && used + gap + w > width) { lines += mutableListOf(i); used = w }
            else { used += (if (line.isEmpty()) 0 else gap) + w; line += i }
        }
        val placed = mutableListOf<Triple<Placeable, Int, Int>>()
        var y = 0
        lines.filter { it.isNotEmpty() }.forEachIndexed { row, line ->
            if (row > 0) y += gap
            val spare = (width - line.sumOf { wanted[it] } - gap * (line.size - 1)).coerceAtLeast(0)
            val widths = line.mapIndexed { n, i -> wanted[i] + spare / line.size + if (n < spare % line.size) 1 else 0 }
            val height = line.indices.maxOf { n -> chips[line[n]].maxIntrinsicHeight(widths[n]) }
            var x = 0
            line.forEachIndexed { n, i ->
                placed += Triple(chips[i].measure(Constraints.fixed(widths[n], height)), x, y)
                x += widths[n] + gap
            }
            y += height
        }
        layout(width, y) { placed.forEach { (chip, x, top) -> chip.placeRelative(x, top) } }
    }
}

/**
 * The system font size, followed only up to [max]. For what is printed to a fixed size and cannot reflow:
 * the trading cards, the mode tiles and the tab bar hold at 130% and fall apart above it ("Challen/ges",
 * "MARK", the token picture squeezed to a strip). Everything else grows with the setting and scrolls.
 */
@Composable internal fun FontCap(max: Float = 1.3f, content: @Composable () -> Unit) {
    val density = LocalDensity.current
    if (density.fontScale <= max) content()
    else CompositionLocalProvider(LocalDensity provides Density(density.density, max), content = content)
}

@Composable internal fun PaperPanel(modifier: Modifier = Modifier, edge: Color = Ink.foil, content: @Composable ColumnScope.() -> Unit) {
    Column(modifier.fillMaxWidth().paper(edge = edge).padding(16.dp),
        verticalArrangement = Arrangement.spacedBy(8.dp), content = content)
}

@Composable internal fun Stat(label: String, value: String, modifier: Modifier = Modifier) {
    Column(modifier.semantics(mergeDescendants = true) {}, verticalArrangement = Arrangement.spacedBy(1.dp)) {
        Text(value, color = Ink.ink, style = cardStyle.copy(fontSize = 30.sp, lineHeight = 32.sp), maxLines = 1)
        Text(label.uppercase(), color = Ink.inkSoft, style = tagStyle)
    }
}

/** A label-value stat row printed in the card style. */
@Composable internal fun CardStatRow(label: String, value: String, big: Boolean = false) {
    Row(Modifier.fillMaxWidth().then(if (big) Modifier.clip(RoundedCornerShape(6.dp)).background(Ink.paperShade) else Modifier)
        .padding(horizontal = 8.dp, vertical = if (big) 5.dp else 2.dp)
        .semantics(mergeDescendants = true) {}, verticalAlignment = Alignment.CenterVertically) {
        Text(label, style = tagStyle, color = Ink.inkSoft, modifier = Modifier.weight(1f), maxLines = 1)
        Text(value, style = cardStyle.copy(fontSize = if (big) 22.sp else 18.sp, lineHeight = if (big) 24.sp else 20.sp),
            color = Ink.ink, maxLines = 1)
    }
}

/** Five chips, one per round: yellow for a right pick, red for a miss. */
@Composable internal fun Badges(answers: List<Pick>, showPoints: Boolean = false) {
    Row(horizontalArrangement = Arrangement.spacedBy(7.dp)) {
        for (i in 1..5) {
            val pick = answers.find { it.index == i }
            val verdict = when (pick?.correct) { true -> "right, ${pick.points} points"; false -> "missed"; null -> "not played" }
            Column(horizontalAlignment = Alignment.CenterHorizontally,
                modifier = Modifier.clearAndSetSemantics { contentDescription = "Duel $i, $verdict" }) {
                val fill = when (pick?.correct) { true -> Ink.signal; false -> Ink.red; null -> Ink.paperShade }
                Box(Modifier.size(34.dp, 44.dp).clip(RoundedCornerShape(7.dp)).background(fill)
                    .border(1.5.dp, if (pick == null) Ink.foil else Ink.ink, RoundedCornerShape(7.dp)),
                    contentAlignment = Alignment.Center) {
                    if (pick == null) Text(i.toString(), style = cardStyle.copy(fontSize = 16.sp), color = Ink.inkSoft)
                    else CapIcon(if (pick.correct) CapGlyph.Check else CapGlyph.Close, Modifier.size(18.dp),
                        if (pick.correct) Ink.ink else Ink.onMat)
                }
                // A miss prints nothing under its chip: the cross already says it, "+0" only rubs it in.
                if (showPoints) Text(if (pick?.correct == true) "+${pick.points}" else " ", style = tagStyle, color = Ink.inkSoft,
                    modifier = Modifier.padding(top = 3.dp))
            }
        }
    }
}

/** Foil badge for wallets holding the Seeker Genesis Token. */
@Composable internal fun GenesisBadge(compact: Boolean = false) {
    val foil = Brush.linearGradient(listOf(Ink.foil, Color.White, Ink.foil, Color(0xFFB8BEC8)))
    Text(if (compact) "GENESIS" else "SEEKER GENESIS", style = tagStyle.copy(fontSize = if (compact) 9.sp else 11.sp),
        color = Ink.ink, maxLines = 1,
        modifier = Modifier.clip(RoundedCornerShape(4.dp)).background(foil).border(1.dp, Ink.inkSoft, RoundedCornerShape(4.dp))
            .padding(horizontal = 6.dp, vertical = 2.dp)
            .semantics { contentDescription = "Seeker Genesis holder" })
}

/** A page at least one screen tall, so a weighted spacer can push its action down into thumb reach; it still scrolls. */
@Composable internal fun FillPage(modifier: Modifier = Modifier, content: @Composable ColumnScope.() -> Unit) {
    BoxWithConstraints(modifier.fillMaxSize()) {
        val viewport = maxHeight
        Column(Modifier.fillMaxWidth().verticalScroll(androidx.compose.foundation.rememberScrollState()).heightIn(min = viewport)
            .padding(start = 18.dp, end = 18.dp, top = 8.dp, bottom = 24.dp),
            verticalArrangement = Arrangement.spacedBy(16.dp), content = content)
    }
}

@Composable internal fun ScrollPage(modifier: Modifier = Modifier, content: @Composable ColumnScope.() -> Unit) {
    Column(modifier.fillMaxSize().verticalScroll(androidx.compose.foundation.rememberScrollState())
        .padding(start = 18.dp, end = 18.dp, top = 8.dp, bottom = 24.dp),
        verticalArrangement = Arrangement.spacedBy(16.dp), content = content)
}
