package com.cooper.seekermarketcap

import android.content.ClipData
import android.content.Context
import android.content.Intent
import android.graphics.Bitmap
import android.graphics.Canvas
import android.graphics.Paint
import android.graphics.Path
import android.graphics.RadialGradient
import android.graphics.RectF
import android.graphics.Shader
import android.graphics.Typeface
import androidx.core.content.FileProvider
import androidx.core.content.res.ResourcesCompat
import java.io.File

/** Shared results point to the creator's X profile, where the APK link is pinned. */
internal const val SHARE_URL = "https://x.com/0xC00per"
private const val SHARE_HANDLE = "x.com/0xC00per"

private fun Long.argb() = this.toInt()

/** The public page with the download link; the invite points here. */
internal const val APP_URL = "https://cap-duel.cap-duel-hosted.workers.dev"

/** Shares a plain invite to the app from the leaderboard. */
internal fun shareInvite(context: Context) {
    val text = "Play Cap Duel with me: two tokens, ten seconds, which market cap is bigger? " +
        "Free on Solana Seeker 👉 $APP_URL"
    val send = Intent(Intent.ACTION_SEND).setType("text/plain").putExtra(Intent.EXTRA_TEXT, text)
    context.startActivity(Intent.createChooser(send, "Invite a friend"))
}

/** Shares a challenge link: the score to beat and the link that opens the same five duels. */
internal fun shareChallenge(context: Context, link: ChallengeLink, score: Int, points: Int, kind: String) {
    val what = if (kind == "meme") "five meme-token duels" else "five token duels"
    val text = "I scored $score/5 ($points pts) on Cap Duel 🃏 Same $what, ten seconds each: can you beat me?\n${link.url}"
    val send = Intent(Intent.ACTION_SEND).setType("text/plain").putExtra(Intent.EXTRA_TEXT, text)
    context.startActivity(Intent.createChooser(send, "Challenge a friend"))
}

/** Hands the result to the Android share sheet: a printed score card plus a short text. */
internal fun shareResult(context: Context, match: Match) {
    if (match.endless) {
        val text = "Cap Duel · Endless 🃏 ${match.score} in a row: which market cap is bigger, until the first miss.\n" +
            "Think you can go further? Get Cap Duel 👉 $SHARE_URL"
        context.startActivity(Intent.createChooser(Intent(Intent.ACTION_SEND).setType("text/plain").putExtra(Intent.EXTRA_TEXT, text),
            "Share your result"))
        return
    }
    val grid = (1..5).joinToString("") { i ->
        when (match.answers.find { it.index == i }?.correct) { true -> "🟨"; false -> "🟥"; null -> "⬜" }
    }
    val perfect = if (match.score == 5) "Perfect " else ""
    val title = if (match.daily) "Cap Duel · Daily Duel ${todayLabel()}" else if (match.meme) "Cap Duel · Meme only" else "Cap Duel"
    val pitch = if (match.daily) "Same five market-cap duels for every player today."
        else "Two tokens, ten seconds: which market cap is bigger? Live CoinGecko data on Solana Seeker."
    val text = "$title 🃏 $perfect${match.score}/5 · ${match.points} pts\n$grid\n\n$pitch\n" +
        "Think you can beat me? Get Cap Duel 👉 $SHARE_URL"
    val send = Intent(Intent.ACTION_SEND).putExtra(Intent.EXTRA_TEXT, text)
    val image = runCatching { scoreCardFile(context, match) }.getOrNull()
    if (image != null) {
        val uri = FileProvider.getUriForFile(context, context.packageName + ".files", image)
        send.setType("image/png").putExtra(Intent.EXTRA_STREAM, uri)
            .addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION)
        send.clipData = ClipData.newRawUri("Cap Duel result", uri)
    } else {
        send.setType("text/plain")
    }
    context.startActivity(Intent.createChooser(send, "Share your result"))
}

private fun scoreCardFile(context: Context, match: Match): File {
    val dir = File(context.cacheDir, "shares").apply { mkdirs() }
    val file = File(dir, "cap-duel-result.png")
    val bitmap = drawScoreCard(context, match)
    file.outputStream().use { bitmap.compress(Bitmap.CompressFormat.PNG, 100, it) }
    bitmap.recycle()
    return file
}

private fun drawScoreCard(context: Context, match: Match): Bitmap {
    val w = 1080f; val h = 1350f
    val bitmap = Bitmap.createBitmap(w.toInt(), h.toInt(), Bitmap.Config.ARGB_8888)
    val c = Canvas(bitmap)
    val italic = ResourcesCompat.getFont(context, R.font.archivo_italic) ?: Typeface.DEFAULT_BOLD
    val roman = ResourcesCompat.getFont(context, R.font.archivo) ?: Typeface.DEFAULT
    fun card(size: Float, color: Long) = Paint(Paint.ANTI_ALIAS_FLAG).apply {
        typeface = italic; textSize = size; this.color = color.argb(); fontVariationSettings = "'wght' 900, 'wdth' 62"
    }
    fun label(size: Float, color: Long, weight: Int = 700, width: Int = 75) = Paint(Paint.ANTI_ALIAS_FLAG).apply {
        typeface = roman; textSize = size; this.color = color.argb(); letterSpacing = .08f
        fontVariationSettings = "'wght' $weight, 'wdth' $width"
    }
    val fill = Paint(Paint.ANTI_ALIAS_FLAG)

    // The mat.
    fill.shader = RadialGradient(w / 2, h * .38f, h * .8f, 0xFF2C2D30.argb(), 0xFF1B1C1E.argb(), Shader.TileMode.CLAMP)
    c.drawRect(0f, 0f, w, h, fill)
    fill.shader = null
    c.drawText("CAP DUEL", 80f, 150f, card(84f, 0xFFFFFFFF))
    c.drawText("SOLANA SEEKER", 80f, 200f, label(30f, 0xFFC9CBCF))
    val handle = label(32f, 0xFFFFD400, 700, 100).apply { letterSpacing = 0f }
    c.drawText(SHARE_HANDLE, w - 80f - handle.measureText(SHARE_HANDLE), 200f, handle)

    // The printed score card, tilted a little on the mat.
    c.save()
    c.rotate(-1.5f, w / 2, 700f)
    val face = RectF(80f, 280f, w - 80f, 1090f)
    fill.color = 0x660A0A0BL.argb()
    c.drawRoundRect(RectF(face.left + 8, face.top + 22, face.right + 8, face.bottom + 22), 44f, 44f, fill)
    fill.color = 0xFFF2F2F0.argb()
    c.drawRoundRect(face, 44f, 44f, fill)
    c.save()
    c.clipRect(face.left, face.top, face.right, face.top + 92)
    fill.color = 0xFF2C2D30.argb()
    c.drawRoundRect(RectF(face.left, face.top, face.right, face.top + 140), 44f, 44f, fill)
    c.restore()
    c.drawText(if (match.daily) "DAILY DUEL · " + todayLabel().uppercase() else "FREE PLAY", face.left + 44, face.top + 60,
        label(30f, 0xFFFFFFFF))
    val tag = if (match.score == 5) "PERFECT" else "FINAL"
    val tagPaint = label(30f, 0xFFFFD400)
    c.drawText(tag, face.right - 44 - tagPaint.measureText(tag), face.top + 60, tagPaint)

    val big = card(300f, 0xFF14161A)
    c.drawText("${match.score}", face.left + 50, face.top + 380, big)
    c.drawText("/5", face.left + 60 + big.measureText("${match.score}"), face.top + 380, card(120f, 0xFF4A505C))
    val pts = card(150f, 0xFF14161A)
    val ptsText = "${match.points}"
    c.drawText(ptsText, face.right - 50 - pts.measureText(ptsText), face.top + 330, pts)
    val ptsLabel = label(32f, 0xFF4A505C)
    c.drawText("POINTS", face.right - 50 - ptsLabel.measureText("POINTS"), face.top + 380, ptsLabel)

    // One chip per round.
    val stroke = Paint(Paint.ANTI_ALIAS_FLAG).apply { style = Paint.Style.STROKE; strokeWidth = 5f; color = 0xFF14161A.argb() }
    val mark = Paint(Paint.ANTI_ALIAS_FLAG).apply {
        style = Paint.Style.STROKE; strokeWidth = 11f; strokeCap = Paint.Cap.ROUND; strokeJoin = Paint.Join.ROUND
    }
    for (i in 1..5) {
        val pick = match.answers.find { it.index == i }
        val left = face.left + 50 + (i - 1) * 168f
        val chip = RectF(left, face.top + 420, left + 140, face.top + 590)
        fill.color = when (pick?.correct) { true -> 0xFFFFD400; false -> 0xFFE5322D; null -> 0xFFE2E4E8 }.argb()
        c.drawRoundRect(chip, 22f, 22f, fill)
        c.drawRoundRect(chip, 22f, 22f, stroke)
        val cx = chip.centerX(); val cy = chip.centerY()
        if (pick?.correct == true) {
            mark.color = 0xFF14161A.argb()
            c.drawPath(Path().apply { moveTo(cx - 34, cy + 2); lineTo(cx - 8, cy + 28); lineTo(cx + 36, cy - 26) }, mark)
        } else if (pick != null) {
            mark.color = 0xFFFFFFFF.argb()
            c.drawLine(cx - 28, cy - 28, cx + 28, cy + 28, mark); c.drawLine(cx + 28, cy - 28, cx - 28, cy + 28, mark)
        }
        if (pick != null) {
            val p = label(30f, 0xFF4A505C)
            val t = "+${pick.points}"
            c.drawText(t, cx - p.measureText(t) / 2, chip.bottom + 40, p)
        }
    }
    c.drawText("Which cap is bigger?", face.left + 50, face.bottom - 48, card(64f, 0xFF14161A))
    c.restore()

    c.drawText("Five duels. Ten seconds each. Real market caps.", 80f, 1190f, label(34f, 0xFFFFFFFF, 500, 100).apply { letterSpacing = 0f })
    c.drawText("Market data provided by CoinGecko", 80f, 1250f, label(28f, 0xFFC9CBCF, 500, 100).apply { letterSpacing = 0f })
    return bitmap
}
