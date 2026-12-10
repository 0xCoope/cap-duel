package com.cooper.seekermarketcap

import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.*
import androidx.compose.runtime.Composable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.res.painterResource
import androidx.compose.ui.semantics.clearAndSetSemantics
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.text.TextStyle
import androidx.compose.ui.text.LinkAnnotation
import androidx.compose.ui.text.SpanStyle
import androidx.compose.ui.text.TextLinkStyles
import androidx.compose.ui.text.buildAnnotatedString
import androidx.compose.ui.text.style.TextDecoration
import androidx.compose.ui.text.withLink
import androidx.compose.ui.text.font.Font
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.text.font.FontFamily
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import java.text.NumberFormat
import java.text.SimpleDateFormat
import java.util.Locale
import java.util.TimeZone

internal object Ink {
    val bg = Color(0xFF0F1019)
    val surface = Color(0xFF1B1E2B)
    val raised = Color(0xFF252937)
    val line = Color(0xFF3A3F50)
    val text = Color(0xFFF9F6EC)
    val soft = Color(0xFFB7BBCC)
    val lime = Color(0xFFDDFA72)
    val purple = Color(0xFFB9AAFF)
    val peach = Color(0xFFFFBD91)
    val dark = Color(0xFF171921)
    val red = Color(0xFFFFA395)
}

internal val gameColors = darkColorScheme(
    primary = Ink.lime, onPrimary = Ink.dark, primaryContainer = Color(0xFF333D25), onPrimaryContainer = Ink.lime,
    secondary = Ink.purple, onSecondary = Ink.dark, secondaryContainer = Color(0xFF343048), onSecondaryContainer = Ink.purple,
    background = Ink.bg, onBackground = Ink.text, surface = Ink.surface, onSurface = Ink.text,
    surfaceVariant = Ink.raised, onSurfaceVariant = Ink.soft, surfaceContainerHigh = Ink.raised,
    outline = Ink.line, outlineVariant = Ink.line.copy(alpha = .68f), error = Ink.red
)

internal val DisplayFace = FontFamily(Font(R.font.barlow_condensed_bold, weight = FontWeight.Bold))
internal val gameTypography = Typography(
    headlineLarge = TextStyle(fontFamily = DisplayFace, fontWeight = FontWeight.Bold, fontSize = 44.sp, lineHeight = 46.sp),
    headlineMedium = TextStyle(fontFamily = DisplayFace, fontWeight = FontWeight.Bold, fontSize = 36.sp, lineHeight = 39.sp),
    headlineSmall = TextStyle(fontFamily = DisplayFace, fontWeight = FontWeight.Bold, fontSize = 28.sp, lineHeight = 31.sp),
    titleLarge = TextStyle(fontFamily = DisplayFace, fontWeight = FontWeight.Bold, fontSize = 25.sp, lineHeight = 28.sp)
)

internal fun shortWallet(s: String) = if (s.length > 13) s.take(5) + "…" + s.takeLast(5) else s
internal fun dollars(value: Double): String = NumberFormat.getCurrencyInstance(Locale.US).apply { maximumFractionDigits = 0 }.format(value)
internal fun percent(value: Double): String = NumberFormat.getNumberInstance(Locale.US).apply { maximumFractionDigits = 1 }.format(value) + "%"
internal fun marketCapComparison(pick: Pick): String {
    val (winner, runnerUp) = if (pick.leftCap > pick.rightCap) {
        pick.pair.left to pick.pair.right
    } else {
        pick.pair.right to pick.pair.left
    }
    val ratio = maxOf(pick.leftCap, pick.rightCap) / minOf(pick.leftCap, pick.rightCap)
    if (ratio >= 2) {
        val multiple = NumberFormat.getNumberInstance(Locale.US).apply {
            maximumFractionDigits = if (ratio < 100) 2 else 0
        }.format(ratio)
        return "${winner.symbol}’s market cap is ${multiple}× as large as ${runnerUp.symbol}’s."
    }
    val gap = if (pick.difference < 0.1) "less than 0.1%" else percent(pick.difference)
    return "${winner.symbol}’s market cap is $gap higher than ${runnerUp.symbol}’s."
}
internal fun whenText(iso: String): String {
    val utc = TimeZone.getTimeZone("UTC")
    return runCatching {
        val parser = SimpleDateFormat(if (iso.contains('.')) "yyyy-MM-dd'T'HH:mm:ss.SSSX" else "yyyy-MM-dd'T'HH:mm:ssX", Locale.US)
        parser.timeZone = utc
        val result = SimpleDateFormat("MMM d · HH:mm 'UTC'", Locale.US).apply { timeZone = utc }
        result.format(requireNotNull(parser.parse(iso)))
    }.getOrElse { iso }
}

@Composable internal fun BrandBar(trailing: String? = null) {
    Row(Modifier.fillMaxWidth().heightIn(min = 32.dp), verticalAlignment = Alignment.CenterVertically) {
        Icon(painterResource(R.drawable.cap_duel_mark), contentDescription = null, tint = Ink.lime, modifier = Modifier.size(23.dp))
        Spacer(Modifier.width(7.dp))
        Text("CAP DUEL", color = Ink.text, fontFamily = DisplayFace, fontSize = 22.sp, lineHeight = 24.sp,
            fontWeight = FontWeight.Bold, letterSpacing = .5.sp)
        Spacer(Modifier.weight(1f))
        if (trailing != null) Text(trailing, color = Ink.soft, style = MaterialTheme.typography.labelMedium)
    }
}

@Composable internal fun Title(text: String) {
    Text(text, color = Ink.text, style = MaterialTheme.typography.headlineLarge)
}

@Composable internal fun SectionLabel(text: String) {
    Text(text, color = Ink.soft, style = MaterialTheme.typography.labelLarge, fontWeight = FontWeight.Medium)
}

@Composable internal fun BodyText(text: String) {
    Text(text, color = Ink.soft, style = MaterialTheme.typography.bodyMedium)
}

// CoinGecko attribution guide: approved wording plus a link, next to the market data.
private const val COINGECKO_URL = "https://www.coingecko.com/?utm_source=cap-duel&utm_medium=referral"

@Composable internal fun SourceLine(snapshot: String? = null) {
    Text(buildAnnotatedString {
        append("Data provided by ")
        withLink(LinkAnnotation.Url(COINGECKO_URL,
            TextLinkStyles(SpanStyle(color = Ink.text, textDecoration = TextDecoration.Underline)))) { append("CoinGecko") }
        snapshot?.let { append("  ·  " + whenText(it)) }
    }, color = Ink.soft, style = MaterialTheme.typography.labelSmall)
}

@Composable internal fun PrimaryAction(label: String, enabled: Boolean = true, onClick: () -> Unit) {
    Button(onClick, enabled = enabled, modifier = Modifier.fillMaxWidth().heightIn(min = 54.dp), shape = RoundedCornerShape(15.dp),
        colors = ButtonDefaults.buttonColors(containerColor = Ink.lime, contentColor = Ink.dark)) {
        Text(label, fontWeight = FontWeight.Bold, fontSize = 16.sp)
    }
}

@Composable internal fun SecondaryAction(label: String, enabled: Boolean = true, onClick: () -> Unit) {
    OutlinedButton(onClick, enabled = enabled, modifier = Modifier.fillMaxWidth().heightIn(min = 48.dp),
        shape = RoundedCornerShape(15.dp), border = BorderStroke(1.dp, Ink.line),
        colors = ButtonDefaults.outlinedButtonColors(contentColor = Ink.text)) {
        Text(label, fontWeight = FontWeight.SemiBold)
    }
}

@Composable internal fun Plate(modifier: Modifier = Modifier, content: @Composable ColumnScope.() -> Unit) {
    val shape = RoundedCornerShape(20.dp)
    Column(modifier.fillMaxWidth().clip(shape).background(Ink.surface).border(1.dp, Ink.line.copy(alpha = .65f), shape)
        .padding(17.dp), verticalArrangement = Arrangement.spacedBy(8.dp), content = content)
}

@Composable internal fun Stat(label: String, value: String, modifier: Modifier = Modifier) {
    Column(modifier, verticalArrangement = Arrangement.spacedBy(2.dp)) {
        Text(value, color = Ink.text, fontFamily = DisplayFace, fontWeight = FontWeight.Bold, fontSize = 30.sp, lineHeight = 32.sp)
        Text(label, color = Ink.soft, style = MaterialTheme.typography.labelMedium)
    }
}

@Composable internal fun Badges(answers: List<Pick>) {
    Row(horizontalArrangement = Arrangement.spacedBy(7.dp)) {
        for (i in 1..5) {
            val pick = answers.find { it.index == i }
            val color = when(pick?.correct) { true -> Ink.lime; false -> Ink.red; null -> Ink.soft }
            val verdict = when(pick?.correct) { true -> "correct"; false -> "incorrect"; null -> "unanswered" }
            Box(Modifier.size(34.dp).clip(RoundedCornerShape(11.dp)).background(color.copy(alpha = .15f))
                .clearAndSetSemantics { contentDescription = "Question $i, $verdict" }, contentAlignment = Alignment.Center) {
                if (pick == null) Text(i.toString(), color = color)
                else CapIcon(if (pick.correct) CapGlyph.Check else CapGlyph.Close, Modifier.size(18.dp), color)
            }
        }
    }
}
