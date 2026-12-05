package com.cooper.seekermarketcap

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
    val bg = Color(0xFF111615)
    val surface = Color(0xFF1D2421)
    val line = Color(0xFF414C46)
    val text = Color(0xFFF5F6EE)
    val soft = Color(0xFFBBCCC0)
    val lime = Color(0xFFC7F890)
    val purple = Color(0xFFDFCCFE)
    val peach = Color(0xFFFFC59B)
    val dark = Color(0xFF172419)
    val red = Color(0xFFFFB5A6)
}

internal val gameColors = darkColorScheme(primary = Ink.lime, onPrimary = Ink.dark, background = Ink.bg,
    surface = Ink.surface, onSurface = Ink.text, onBackground = Ink.text, secondary = Ink.purple,
    outline = Ink.line, error = Ink.red)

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
    Row(Modifier.fillMaxWidth(), verticalAlignment = Alignment.CenterVertically) {
        Text("CAP DUEL", color = Ink.lime, fontSize = 15.sp, fontWeight = FontWeight.Black, letterSpacing = 1.7.sp)
        Spacer(Modifier.weight(1f))
        if (trailing != null) Text(trailing, color = Ink.soft, style = MaterialTheme.typography.labelMedium)
    }
}
@Composable internal fun Title(text: String) {
    Text(text, color = Ink.text, fontSize = 32.sp, fontWeight = FontWeight.Bold, lineHeight = 35.sp, letterSpacing = (-1.2).sp)
}
@Composable internal fun SectionLabel(text: String) {
    Text(text, color = Ink.soft, style = MaterialTheme.typography.labelLarge)
}
@Composable internal fun BodyText(text: String) { Text(text, color = Ink.soft, style = MaterialTheme.typography.bodyMedium) }
@Composable internal fun SourceLine(snapshot: String? = null) {
    Text(listOfNotNull("Data by CoinGecko API", snapshot?.let(::whenText)).joinToString("  ·  "),
        color = Ink.soft, style = MaterialTheme.typography.labelSmall)
}
@Composable internal fun PrimaryAction(label: String, enabled: Boolean = true, onClick: () -> Unit) {
    Button(onClick, enabled = enabled, modifier = Modifier.fillMaxWidth().heightIn(min = 54.dp), shape = RoundedCornerShape(17.dp),
        colors = ButtonDefaults.buttonColors(containerColor = Ink.lime, contentColor = Ink.dark)) {
        Text(label, fontWeight = FontWeight.Bold, fontSize = 16.sp)
    }
}
@Composable internal fun SecondaryAction(label: String, enabled: Boolean = true, onClick: () -> Unit) {
    OutlinedButton(onClick, enabled = enabled, modifier = Modifier.fillMaxWidth().heightIn(min = 50.dp), shape = RoundedCornerShape(17.dp)) {
        Text(label, fontWeight = FontWeight.SemiBold)
    }
}
@Composable internal fun Plate(modifier: Modifier = Modifier, content: @Composable ColumnScope.() -> Unit) {
    Column(modifier.fillMaxWidth().clip(RoundedCornerShape(20.dp)).background(Ink.surface).padding(17.dp),
        verticalArrangement = Arrangement.spacedBy(8.dp), content = content)
}
@Composable internal fun Stat(label: String, value: String, modifier: Modifier = Modifier) {
    Column(modifier, verticalArrangement = Arrangement.spacedBy(2.dp)) {
        Text(value, color = Ink.text, fontSize = 22.sp, fontWeight = FontWeight.Bold)
        Text(label, color = Ink.soft, style = MaterialTheme.typography.labelMedium)
    }
}
@Composable internal fun Badges(answers: List<Pick>) {
    Row(horizontalArrangement = Arrangement.spacedBy(6.dp)) {
        for (i in 1..5) {
            val pick = answers.find { it.index == i }
            val color = when(pick?.correct) { true -> Ink.lime; false -> Ink.red; null -> Ink.soft }
            Box(Modifier.size(34.dp).clip(CircleShape).background(if (pick == null) Ink.surface else color),
                contentAlignment = Alignment.Center) {
                Text(when(pick?.correct) { true -> "✓"; false -> "×"; null -> i.toString() },
                    color = if (pick == null) Ink.soft else Ink.dark, fontWeight = FontWeight.Bold)
            }
        }
    }
}
@Composable internal fun CoinCard(coin: Coin, tone: Color, cap: Double?, tag: String?, enabled: Boolean, onTap: () -> Unit) {
    Row(
        Modifier.fillMaxWidth().heightIn(min = 100.dp).clip(RoundedCornerShape(23.dp)).background(tone)
            .clickable(enabled = enabled, role = Role.Button, onClick = onTap).padding(horizontal = 20.dp, vertical = 15.dp),
        horizontalArrangement = Arrangement.spacedBy(10.dp), verticalAlignment = Alignment.CenterVertically
    ) {
        TokenLogo(coin.id, 54.dp, coin.image, coin.symbol)
        Column(Modifier.weight(1f)) {
            if (tag != null) Text(tag, color = Ink.dark, style = MaterialTheme.typography.labelMedium, fontWeight = FontWeight.Bold)
            Text(coin.symbol, color = Ink.dark, fontSize = 28.sp, fontWeight = FontWeight.ExtraBold, lineHeight = 32.sp)
            Text(coin.name, color = Ink.dark, style = MaterialTheme.typography.bodyMedium)
            if (cap != null) Text(dollars(cap), color = Ink.dark, fontFamily = FontFamily.Monospace, fontSize = 14.sp)
        }
        if (cap == null) Box(Modifier.size(32.dp).border(1.dp, Ink.dark.copy(alpha = .4f), CircleShape),
            contentAlignment = Alignment.Center) { Text("↗", color = Ink.dark, fontSize = 18.sp) }
    }
}
