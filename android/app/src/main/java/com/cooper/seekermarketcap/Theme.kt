package com.cooper.seekermarketcap

import androidx.compose.material3.Typography
import androidx.compose.material3.lightColorScheme
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.text.TextStyle
import androidx.compose.ui.text.font.Font
import androidx.compose.ui.text.font.FontFamily
import androidx.compose.ui.text.font.FontStyle
import androidx.compose.ui.text.font.FontVariation
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.sp
import java.math.BigDecimal
import java.math.MathContext
import java.text.NumberFormat
import java.text.SimpleDateFormat
import java.util.Locale
import java.util.TimeZone
import kotlin.math.abs

/**
 * Stat Card Showdown: a graphite play mat, printed paper cards with a foil edge,
 * signal yellow for the one thing to do next. See DESIGN.md.
 */
internal object Ink {
    val mat = Color(0xFF2C2D30)
    val matDeep = Color(0xFF222326)
    val matShade = Color(0xFF1B1C1E)
    val matLine = Color(0xFF44464B)
    val onMat = Color(0xFFFFFFFF)
    val onMatSoft = Color(0xFFC9CBCF)
    val paper = Color(0xFFF2F2F0)
    val paperShade = Color(0xFFE2E4E8)
    val ink = Color(0xFF14161A)
    val inkSoft = Color(0xFF4A505C)
    val foil = Color(0xFFC9CED6)
    val signal = Color(0xFFFFD400)
    val red = Color(0xFFE5322D)
    val redInk = Color(0xFFC21F1A)
    val shadow = Color(0xFF0A0A0B)
    // The launcher coins: teal (up-arrow) and pink (crown). Fills only, under ink.
    val teal = Color(0xFF14D3A4)
    val pink = Color(0xFFF2466B)
    // Podium plates for ranks 1-3: gold is the signal yellow; silver is the foil; bronze is its own.
    val bronze = Color(0xFFD08A4E)
    val bg = mat
}

private fun archivo(weight: Int, width: Float, italic: Boolean = false) = Font(
    if (italic) R.font.archivo_italic else R.font.archivo,
    weight = FontWeight(weight),
    style = if (italic) FontStyle.Italic else FontStyle.Normal,
    variationSettings = FontVariation.Settings(FontVariation.weight(weight), FontVariation.width(width)),
)

/** Extra-condensed black italic: token names, stats and scores printed on the cards. */
internal val CardFace = FontFamily(archivo(900, 62f, italic = true))
/** Condensed caps for stat labels and tags. */
internal val LabelFace = FontFamily(archivo(700, 75f), archivo(800, 75f))
/** Regular widths for everything you read. */
internal val UiFace = FontFamily(archivo(400, 100f), archivo(500, 100f), archivo(600, 100f), archivo(700, 100f))

internal val cardStyle = TextStyle(fontFamily = CardFace, fontWeight = FontWeight(900), fontStyle = FontStyle.Italic)
internal val tagStyle = TextStyle(fontFamily = LabelFace, fontWeight = FontWeight.Bold, fontSize = 11.sp,
    lineHeight = 14.sp, letterSpacing = 1.sp)

internal val gameTypography = Typography(
    displayLarge = cardStyle.copy(fontSize = 88.sp, lineHeight = 84.sp, letterSpacing = (-1).sp),
    headlineLarge = cardStyle.copy(fontSize = 44.sp, lineHeight = 44.sp, letterSpacing = (-.5).sp),
    headlineMedium = cardStyle.copy(fontSize = 34.sp, lineHeight = 36.sp, letterSpacing = (-.3).sp),
    headlineSmall = cardStyle.copy(fontSize = 26.sp, lineHeight = 28.sp),
    titleLarge = TextStyle(fontFamily = UiFace, fontWeight = FontWeight.Bold, fontSize = 19.sp, lineHeight = 25.sp),
    titleMedium = TextStyle(fontFamily = UiFace, fontWeight = FontWeight.SemiBold, fontSize = 16.sp, lineHeight = 22.sp),
    // Was missing until 0.9.6: the history rows and badge lines fell back to Material's own face.
    titleSmall = TextStyle(fontFamily = UiFace, fontWeight = FontWeight.SemiBold, fontSize = 14.sp, lineHeight = 19.sp),
    bodyLarge = TextStyle(fontFamily = UiFace, fontSize = 16.sp, lineHeight = 24.sp),
    bodyMedium = TextStyle(fontFamily = UiFace, fontSize = 14.sp, lineHeight = 20.sp),
    bodySmall = TextStyle(fontFamily = UiFace, fontSize = 12.sp, lineHeight = 17.sp),
    labelLarge = TextStyle(fontFamily = UiFace, fontWeight = FontWeight.SemiBold, fontSize = 15.sp, lineHeight = 20.sp),
    labelMedium = TextStyle(fontFamily = UiFace, fontWeight = FontWeight.SemiBold, fontSize = 12.sp, lineHeight = 16.sp,
        letterSpacing = .2.sp),
    labelSmall = TextStyle(fontFamily = UiFace, fontWeight = FontWeight.Medium, fontSize = 11.sp, lineHeight = 15.sp,
        letterSpacing = .2.sp),
)

internal val gameColors = lightColorScheme(
    primary = Ink.mat, onPrimary = Ink.onMat, primaryContainer = Ink.signal, onPrimaryContainer = Ink.ink,
    secondary = Ink.signal, onSecondary = Ink.ink,
    background = Ink.mat, onBackground = Ink.onMat,
    surface = Ink.paper, onSurface = Ink.ink, surfaceVariant = Ink.paperShade, onSurfaceVariant = Ink.inkSoft,
    surfaceContainerHigh = Ink.paper, surfaceContainerHighest = Ink.paperShade,
    outline = Ink.inkSoft, outlineVariant = Ink.foil, error = Ink.redInk,
)

internal fun shortWallet(s: String) = if (s.length > 13) s.take(5) + "…" + s.takeLast(5) else s
internal fun dollars(value: Double): String =
    NumberFormat.getCurrencyInstance(Locale.US).apply { maximumFractionDigits = 0 }.format(value)
internal fun percent(value: Double): String =
    NumberFormat.getNumberInstance(Locale.US).apply { maximumFractionDigits = 1 }.format(value) + "%"

/** $1.23B style, for the narrow card faces. */
internal fun compactDollars(value: Double): String {
    val (scaled, unit) = when {
        value >= 1e12 -> value / 1e12 to "T"
        value >= 1e9 -> value / 1e9 to "B"
        value >= 1e6 -> value / 1e6 to "M"
        value >= 1e3 -> value / 1e3 to "K"
        else -> value to ""
    }
    val digits = when { scaled >= 100 -> 0; scaled >= 10 -> 1; else -> 2 }
    return "$" + String.format(Locale.US, "%.${digits}f", scaled) + unit
}

internal fun priceText(price: Double): String = when {
    price >= 1000 -> dollars(price)
    price >= 1 -> "$" + String.format(Locale.US, "%.2f", price)
    price >= 0.01 -> "$" + String.format(Locale.US, "%.4f", price)
    price > 0 -> "$" + BigDecimal(price).round(MathContext(3)).toPlainString()
    else -> "$0"
}

/** Rounds first, so a tiny move reads "0.0%" with no sign rather than "−0.0%". */
internal fun changeText(change: Double): String {
    val shown = String.format(Locale.US, "%.1f", abs(change))
    return if (shown == "0.0") "0.0%" else (if (change > 0) "+" else "−") + shown + "%"
}

/** A fall worth showing: anything that still reads as negative after rounding. */
internal fun isDown(change: Double?) = change != null && change < 0 && changeText(change) != "0.0%"

internal fun marketCapComparison(pick: Pick): String {
    val (winner, runnerUp) = if (pick.leftCap > pick.rightCap) pick.pair.left to pick.pair.right
        else pick.pair.right to pick.pair.left
    val ratio = maxOf(pick.leftCap, pick.rightCap) / minOf(pick.leftCap, pick.rightCap)
    if (ratio >= 2) {
        val multiple = NumberFormat.getNumberInstance(Locale.US).apply {
            maximumFractionDigits = if (ratio < 100) 2 else 0
        }.format(ratio)
        return "${winner.symbol}’s market cap is $multiple× ${runnerUp.symbol}’s."
    }
    val gap = if (pick.difference < 0.1) "less than 0.1%" else percent(pick.difference)
    return "${winner.symbol}’s market cap is $gap bigger than ${runnerUp.symbol}’s."
}

private fun parseIso(iso: String) = runCatching {
    val parser = SimpleDateFormat(if (iso.contains('.')) "yyyy-MM-dd'T'HH:mm:ss.SSSX" else "yyyy-MM-dd'T'HH:mm:ssX", Locale.US)
    parser.timeZone = TimeZone.getTimeZone("UTC")
    requireNotNull(parser.parse(iso))
}.getOrNull()

internal fun whenText(iso: String): String = parseIso(iso)?.let {
    SimpleDateFormat("MMM d · HH:mm 'UTC'", Locale.US).apply { timeZone = TimeZone.getTimeZone("UTC") }.format(it)
} ?: iso

/** "DEC 14": the UTC day of a timestamp, for the corner of a card. Empty when it cannot be read. */
internal fun dayTag(iso: String): String = runCatching {
    java.time.LocalDate.parse(iso.take(10)).format(java.time.format.DateTimeFormatter.ofPattern("MMM d", Locale.US)).uppercase(Locale.US)
}.getOrDefault("")

/** 12,480: a whole number the way the cards print it. */
internal fun grouped(value: Int): String = NumberFormat.getIntegerInstance(Locale.US).format(value)

internal fun todayLabel(): String =
    SimpleDateFormat("MMM d", Locale.US).apply { timeZone = TimeZone.getTimeZone("UTC") }.format(java.util.Date())
