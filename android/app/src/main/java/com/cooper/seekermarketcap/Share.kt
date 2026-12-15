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

/** The creator's X, printed on every shared card (the text carries the game's link and @0xC00per). */
private const val SHARE_HANDLE = "x.com/0xC00per"

private fun Long.argb() = this.toInt()

/** The public page with the download link; the invite points here. */
internal const val APP_URL = "https://cap-duel.cap-duel-hosted.workers.dev"
internal const val PRIVACY_URL = "$APP_URL/privacy"
internal const val TERMS_URL = "$APP_URL/terms"
/** Support, data deletion requests and reports about players all go to this mailbox (the same one the site names). */
internal const val SUPPORT_EMAIL = "smellmoneycrypto@gmail.com"

/** Opens a draft to [SUPPORT_EMAIL] in the phone's mail app. False when there is none: the screen then shows the address. */
internal fun emailSupport(context: Context, subject: String, body: String): Boolean = runCatching {
    // The address, subject and text go both in the link and as extras: mail apps differ in which of the two they read.
    val link = "mailto:$SUPPORT_EMAIL?subject=${android.net.Uri.encode(subject)}&body=${android.net.Uri.encode(body)}"
    context.startActivity(Intent(Intent.ACTION_SENDTO, android.net.Uri.parse(link))
        .putExtra(Intent.EXTRA_EMAIL, arrayOf(SUPPORT_EMAIL))
        .putExtra(Intent.EXTRA_SUBJECT, subject)
        .putExtra(Intent.EXTRA_TEXT, body))
}.isSuccess

/** Shares a plain invite to the app from the leaderboard. */
internal fun shareInvite(context: Context) {
    val text = "Play Cap Duel with me: two tokens, ten seconds, which market cap is bigger? " +
        "Free on Solana Seeker 👉 $APP_URL\n$SHARE_CREDIT"
    val send = Intent(Intent.ACTION_SEND).setType("text/plain").putExtra(Intent.EXTRA_TEXT, text)
    context.startActivity(Intent.createChooser(send, "Invite a friend"))
}

/** At or below this score the preview hands over ("Your turn.") instead of daring anyone to beat it. */
private const val LOW_SHARE_SCORE = 1

/** Credits the creator in every shared text: on X the mention tags @0xC00per. */
internal const val SHARE_CREDIT = "by @0xC00per"

/** Shares a challenge link: the score to beat and the link that opens the same five duels. */
internal fun shareChallenge(context: Context, link: ChallengeLink, score: Int, points: Int, kind: String) {
    val what = if (kind == "meme") "five meme-token duels" else "five token duels"
    val text = "I scored $score/5 ($points pts) on Cap Duel 🃏 Same $what, ten seconds each: can you beat me?\n${link.url}\n$SHARE_CREDIT"
    val send = Intent(Intent.ACTION_SEND).setType("text/plain").putExtra(Intent.EXTRA_TEXT, text)
    context.startActivity(Intent.createChooser(send, "Challenge a friend"))
}

/** Daily Duel #1 was played on 10 Dec 2026 (UTC); [day] starts with an ISO date. */
internal fun dailyNumber(day: String): Int = runCatching {
    (java.time.LocalDate.parse(day.take(10)).toEpochDay() - java.time.LocalDate.of(2026, 12, 10).toEpochDay()).toInt() + 1
}.getOrDefault(0)

/** The label printed on cards and in shared text: "Daily Duel #4", "Meme only", "Endless", "Free play". */
internal fun shareLabel(match: Match) = when {
    match.daily -> "Daily Duel #${dailyNumber(match.snapshot)}"
    match.endless -> "Endless"
    match.meme -> "Meme only"
    else -> "Free play"
}

/** The corner of a result card: PERFECT for five of five, otherwise the day its pairs were dealt ("DEC 14"). */
internal fun resultTag(match: Match) = if (match.score == 5 && !match.endless) "PERFECT" else dayTag(match.snapshot)

/** The closest duel the player got right: the brag on the card. Null with no right answer. */
internal data class HardestCall(val left: String, val right: String, val gap: String)
internal fun hardestCall(match: Match): HardestCall? {
    val pick = match.answers.filter { it.correct }.minByOrNull { it.difference } ?: return null
    val ratio = 1 + pick.difference / 100
    val gap = if (ratio >= 2) "%.1f× apart".format(java.util.Locale.US, ratio) else "%.1f%% apart".format(java.util.Locale.US, pick.difference)
    return HardestCall(pick.pair.left.symbol.uppercase(), pick.pair.right.symbol.uppercase(), gap)
}

/** Who is sharing: the shown name (a .skr or a nickname) and the Genesis mark. */
internal data class Sharer(val name: String, val genesis: Boolean)
internal fun sharerOf(player: Player?) = player?.let { Sharer(it.displayName?.let(::nameLabel) ?: shortWallet(it.address), it.genesis) }

/** The text that goes with a result: the score, the round grid, the game's link and the credit. */
internal fun resultText(match: Match, url: String?): String {
    val link = url ?: APP_URL
    if (match.endless) return "Cap Duel · Endless 🃏 ${match.score} in a row\nWhich market cap is bigger, until the first miss. " +
        "Can you go further? 👉 $link\n$SHARE_CREDIT"
    val grid = (1..5).joinToString("") { i ->
        when (match.answers.find { it.index == i }?.correct) { true -> "🟨"; false -> "🟥"; null -> "⬜" }
    }
    val perfect = if (match.score == 5) "Perfect " else ""
    val ask = when {
        match.daily -> "Same five duels for every player today. Can you beat me?"
        url != null -> "Same five duels, ten seconds each. Can you beat me?"
        else -> "Two tokens, ten seconds: which market cap is bigger?"
    }
    return "Cap Duel · ${shareLabel(match)} 🃏 $perfect${match.score}/5 · ${match.points} pts\n$grid\n$ask 👉 $link\n$SHARE_CREDIT"
}

/** The 1200x630 link preview for X and Telegram, as base64 JPEG for the server. Null if drawing fails. */
internal fun previewCardBase64(context: Context, match: Match, sharer: Sharer?): String? = runCatching {
    val bitmap = drawPreviewCard(context, match, sharer)
    val bytes = java.io.ByteArrayOutputStream().also { bitmap.compress(Bitmap.CompressFormat.JPEG, 88, it) }.toByteArray()
    bitmap.recycle()
    // Debug builds keep a copy, so the picture can be checked without a server that stores it.
    if (BuildConfig.DEBUG) File(File(context.cacheDir, "shares").apply { mkdirs() }, "cap-duel-preview.jpg").writeBytes(bytes)
    android.util.Base64.encodeToString(bytes, android.util.Base64.NO_WRAP)
}.getOrNull()

/** Hands the result to the Android share sheet: the printed score card, the text and the game's link ([url]). */
internal fun shareResult(context: Context, match: Match, url: String? = null, sharer: Sharer? = null) {
    val send = Intent(Intent.ACTION_SEND).putExtra(Intent.EXTRA_TEXT, resultText(match, url))
    val image = runCatching { scoreCardFile(context, match, sharer) }.getOrNull()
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

private fun scoreCardFile(context: Context, match: Match, sharer: Sharer?): File {
    val dir = File(context.cacheDir, "shares").apply { mkdirs() }
    val file = File(dir, "cap-duel-result.png")
    val bitmap = drawScoreCard(context, match, sharer)
    file.outputStream().use { bitmap.compress(Bitmap.CompressFormat.PNG, 100, it) }
    bitmap.recycle()
    return file
}

/** The two paints of the printed card: CardFace numbers and names, LabelFace stat labels. */
private class CardInk(context: Context) {
    val italic: Typeface = ResourcesCompat.getFont(context, R.font.archivo_italic) ?: Typeface.DEFAULT_BOLD
    val roman: Typeface = ResourcesCompat.getFont(context, R.font.archivo) ?: Typeface.DEFAULT
    fun card(size: Float, color: Long) = Paint(Paint.ANTI_ALIAS_FLAG).apply {
        typeface = italic; textSize = size; this.color = color.argb(); fontVariationSettings = "'wght' 900, 'wdth' 62"
    }
    fun label(size: Float, color: Long, weight: Int = 700, width: Int = 75) = Paint(Paint.ANTI_ALIAS_FLAG).apply {
        typeface = roman; textSize = size; this.color = color.argb(); letterSpacing = .08f
        fontVariationSettings = "'wght' $weight, 'wdth' $width"
    }
}

/** The graphite mat, lit at 38% height like the app. */
private fun drawMat(c: Canvas, w: Float, h: Float) {
    val fill = Paint(Paint.ANTI_ALIAS_FLAG)
    fill.shader = RadialGradient(w / 2, h * .38f, maxOf(w, h) * .8f, 0xFF2C2D30.argb(), 0xFF1B1C1E.argb(), Shader.TileMode.CLAMP)
    c.drawRect(0f, 0f, w, h, fill)
}

/** Paper with a die-cut corner, a foil edge and the near-black drop shadow. */
private fun drawPaper(c: Canvas, face: RectF, radius: Float) {
    val fill = Paint(Paint.ANTI_ALIAS_FLAG)
    fill.color = 0x660A0A0BL.argb()
    c.drawRoundRect(RectF(face.left + 8, face.top + 22, face.right + 8, face.bottom + 22), radius, radius, fill)
    fill.color = 0xFFF2F2F0.argb()
    c.drawRoundRect(face, radius, radius, fill)
    val edge = Paint(Paint.ANTI_ALIAS_FLAG).apply { style = Paint.Style.STROKE; strokeWidth = 3f; color = 0xFFC9CED6.argb() }
    c.drawRoundRect(face, radius, radius, edge)
}

/** The foil GENESIS tag of a Seeker Genesis Token holder; returns its width. */
private fun drawGenesisTag(c: Canvas, ink: CardInk, x: Float, baseline: Float, size: Float): Float {
    val text = ink.label(size, 0xFF14161A, 800)
    val w = text.measureText("GENESIS") + size * 1.1f
    val box = RectF(x, baseline - size * 1.15f, x + w, baseline + size * .4f)
    val fill = Paint(Paint.ANTI_ALIAS_FLAG).apply {
        shader = android.graphics.LinearGradient(box.left, box.top, box.right, box.bottom,
            intArrayOf(0xFFC9CED6.argb(), 0xFFFFFFFF.argb(), 0xFFC9CED6.argb(), 0xFFB8BEC8.argb()), null, Shader.TileMode.CLAMP)
    }
    c.drawRoundRect(box, size * .3f, size * .3f, fill)
    c.drawRoundRect(box, size * .3f, size * .3f, Paint(Paint.ANTI_ALIAS_FLAG).apply {
        style = Paint.Style.STROKE; strokeWidth = 2f; color = 0xFF4A505C.argb() })
    c.drawText("GENESIS", x + size * .55f, baseline, text)
    return w
}

/** One round chip: yellow with a check for a right pick, red with a cross for a miss, grey if not played. */
private fun drawChip(c: Canvas, chip: RectF, correct: Boolean?) {
    val fill = Paint(Paint.ANTI_ALIAS_FLAG)
    fill.color = when (correct) { true -> 0xFFFFD400; false -> 0xFFE5322D; null -> 0xFFE2E4E8 }.argb()
    val r = chip.width() * .16f
    c.drawRoundRect(chip, r, r, fill)
    c.drawRoundRect(chip, r, r, Paint(Paint.ANTI_ALIAS_FLAG).apply { style = Paint.Style.STROKE; strokeWidth = 5f; color = 0xFF14161A.argb() })
    val mark = Paint(Paint.ANTI_ALIAS_FLAG).apply {
        style = Paint.Style.STROKE; strokeWidth = chip.width() * .08f; strokeCap = Paint.Cap.ROUND; strokeJoin = Paint.Join.ROUND
    }
    val cx = chip.centerX(); val cy = chip.centerY(); val k = chip.width() / 140f
    if (correct == true) {
        mark.color = 0xFF14161A.argb()
        c.drawPath(Path().apply { moveTo(cx - 34 * k, cy + 2 * k); lineTo(cx - 8 * k, cy + 28 * k); lineTo(cx + 36 * k, cy - 26 * k) }, mark)
    } else if (correct == false) {
        mark.color = 0xFFFFFFFF.argb()
        c.drawLine(cx - 28 * k, cy - 28 * k, cx + 28 * k, cy + 28 * k, mark); c.drawLine(cx + 28 * k, cy - 28 * k, cx - 28 * k, cy + 28 * k, mark)
    }
}

/** Fits [text] into [maxWidth] by stepping the paint size down. */
private fun Paint.fit(text: String, maxWidth: Float, min: Float): Paint {
    while (measureText(text) > maxWidth && textSize > min) textSize -= 2f
    return this
}

internal fun drawScoreCard(context: Context, match: Match, sharer: Sharer?): Bitmap {
    val w = 1080f; val h = 1350f
    val bitmap = Bitmap.createBitmap(w.toInt(), h.toInt(), Bitmap.Config.ARGB_8888)
    val c = Canvas(bitmap)
    val ink = CardInk(context)
    drawMat(c, w, h)
    c.drawText("CAP DUEL", 80f, 150f, ink.card(84f, 0xFFFFFFFF))
    c.drawText("SOLANA SEEKER", 80f, 200f, ink.label(30f, 0xFFC9CBCF))
    val handle = ink.label(32f, 0xFFFFD400, 700, 100).apply { letterSpacing = 0f }
    c.drawText(SHARE_HANDLE, w - 80f - handle.measureText(SHARE_HANDLE), 200f, handle)

    // The printed score card, tilted a little on the mat.
    c.save()
    c.rotate(-1.5f, w / 2, 715f)
    val face = RectF(80f, 270f, w - 80f, 1160f)
    drawPaper(c, face, 44f)
    c.save()
    c.clipRect(face.left, face.top, face.right, face.top + 92)
    c.drawRoundRect(RectF(face.left, face.top, face.right, face.top + 140), 44f, 44f, Paint(Paint.ANTI_ALIAS_FLAG).apply { color = 0xFF2C2D30.argb() })
    c.restore()
    c.drawText(shareLabel(match).uppercase(), face.left + 44, face.top + 60, ink.label(30f, 0xFFFFFFFF))
    val tag = resultTag(match)
    val tagPaint = ink.label(30f, 0xFFFFD400)
    c.drawText(tag, face.right - 44 - tagPaint.measureText(tag), face.top + 60, tagPaint)

    // Who played it: the .skr or nickname, and the foil Genesis tag for holders.
    var top = face.top + 92
    if (sharer != null) {
        val genesisRoom = if (sharer.genesis) 230f else 0f
        val namePaint = ink.card(58f, 0xFF14161A).fit(sharer.name, face.width() - 100 - genesisRoom, 34f)
        c.drawText(sharer.name, face.left + 50, top + 92, namePaint)
        if (sharer.genesis) drawGenesisTag(c, ink, face.left + 50 + namePaint.measureText(sharer.name) + 22, top + 84, 26f)
        top += 110
    }

    val big = ink.card(280f, 0xFF14161A)
    val scoreBase = top + 250
    c.drawText("${match.score}", face.left + 50, scoreBase, big)
    val after = face.left + 62 + big.measureText("${match.score}")
    if (match.endless) c.drawText("IN A ROW", after, scoreBase - 18, ink.label(40f, 0xFF4A505C))
    else c.drawText("/5", after, scoreBase, ink.card(112f, 0xFF4A505C))
    if (!match.endless) {
        val pts = ink.card(140f, 0xFF14161A)
        val ptsText = "${match.points}"
        c.drawText(ptsText, face.right - 50 - pts.measureText(ptsText), scoreBase - 50, pts)
        val ptsLabel = ink.label(32f, 0xFF4A505C)
        c.drawText("POINTS", face.right - 50 - ptsLabel.measureText("POINTS"), scoreBase, ptsLabel)
        // One chip per round, with the points it scored.
        for (i in 1..5) {
            val pick = match.answers.find { it.index == i }
            val left = face.left + 50 + (i - 1) * 168f
            val chip = RectF(left, scoreBase + 40, left + 140, scoreBase + 190)
            drawChip(c, chip, pick?.correct)
            if (pick?.correct == true) {
                val p = ink.label(30f, 0xFF4A505C); val t = "+${pick.points}"
                c.drawText(t, chip.centerX() - p.measureText(t) / 2, chip.bottom + 40, p)
            }
        }
    }

    // The brag: the closest duel the player called right.
    val foil = Paint(Paint.ANTI_ALIAS_FLAG).apply { color = 0xFFC9CED6.argb(); strokeWidth = 3f }
    val divider = face.bottom - 190
    c.drawLine(face.left + 50, divider, face.right - 50, divider, foil)
    val call = hardestCall(match)
    if (call != null) {
        c.drawText("HARDEST CALL · ${call.gap.uppercase()}", face.left + 50, divider + 58, ink.label(28f, 0xFF4A505C))
        val pair = "${call.left}  VS  ${call.right}"
        c.drawText(pair, face.left + 50, divider + 140, ink.card(72f, 0xFF14161A).fit(pair, face.width() - 100, 40f))
    } else {
        c.drawText("Which cap is bigger?", face.left + 50, divider + 120, ink.card(64f, 0xFF14161A))
    }
    c.restore()

    c.drawText("Five duels. Ten seconds each. Real market caps.", 80f, 1245f, ink.label(34f, 0xFFFFFFFF, 500, 100).apply { letterSpacing = 0f })
    c.drawText("Data provided by CoinGecko", 80f, 1300f, ink.label(28f, 0xFFC9CBCF, 500, 100).apply { letterSpacing = 0f })
    return bitmap
}

/**
 * The link preview (1200x630, the size X and Telegram show large): the printed score card on the
 * left, and on the right who played, the hardest call and the dare.
 */
internal fun drawPreviewCard(context: Context, match: Match, sharer: Sharer?): Bitmap {
    val w = 1200f; val h = 630f
    val bitmap = Bitmap.createBitmap(w.toInt(), h.toInt(), Bitmap.Config.ARGB_8888)
    val c = Canvas(bitmap)
    val ink = CardInk(context)
    drawMat(c, w, h)

    c.save()
    c.rotate(-2f, 330f, 320f)
    val face = RectF(60f, 70f, 600f, 560f)
    drawPaper(c, face, 34f)
    c.save()
    c.clipRect(face.left, face.top, face.right, face.top + 70)
    c.drawRoundRect(RectF(face.left, face.top, face.right, face.top + 110), 34f, 34f, Paint(Paint.ANTI_ALIAS_FLAG).apply { color = 0xFF2C2D30.argb() })
    c.restore()
    c.drawText(shareLabel(match).uppercase(), face.left + 32, face.top + 46, ink.label(24f, 0xFFFFFFFF))
    val tag = resultTag(match)
    val tagPaint = ink.label(24f, 0xFFFFD400)
    c.drawText(tag, face.right - 32 - tagPaint.measureText(tag), face.top + 46, tagPaint)
    val big = ink.card(230f, 0xFF14161A)
    val base = face.top + 300
    c.drawText("${match.score}", face.left + 36, base, big)
    val after = face.left + 46 + big.measureText("${match.score}")
    if (match.endless) c.drawText("IN A ROW", after, base - 14, ink.label(32f, 0xFF4A505C))
    else {
        c.drawText("/5", after, base, ink.card(92f, 0xFF4A505C))
        val pts = ink.card(96f, 0xFF14161A); val ptsText = "${match.points}"
        c.drawText(ptsText, face.right - 36 - pts.measureText(ptsText), base - 40, pts)
        val ptsLabel = ink.label(24f, 0xFF4A505C)
        c.drawText("POINTS", face.right - 36 - ptsLabel.measureText("POINTS"), base, ptsLabel)
        for (i in 1..5) {
            val left = face.left + 36 + (i - 1) * 96f
            drawChip(c, RectF(left, base + 34, left + 80, base + 134), match.answers.find { it.index == i }?.correct)
        }
    }
    c.restore()

    // The right column sits on the mat in white, the way the app prints text on the mat.
    val x = 660f; val right = w - 60f
    c.drawText("CAP DUEL", x, 104f, ink.card(40f, 0xFFC9CBCF))
    var y = 196f
    if (sharer != null) {
        val genesisRoom = if (sharer.genesis) 170f else 0f
        val name = ink.card(54f, 0xFFFFFFFF).fit(sharer.name, right - x - genesisRoom, 30f)
        c.drawText(sharer.name, x, y, name)
        if (sharer.genesis) drawGenesisTag(c, ink, x + name.measureText(sharer.name) + 16, y - 8, 20f)
        y += 30f
    }
    val call = hardestCall(match)
    if (call != null) {
        y += 56f
        c.drawText("HARDEST CALL · ${call.gap.uppercase()}", x, y, ink.label(22f, 0xFFC9CBCF))
        y += 70f
        val pair = "${call.left} VS ${call.right}"
        c.drawText(pair, x, y, ink.card(64f, 0xFFFFFFFF).fit(pair, right - x, 34f))
    }
    val dare = when { match.endless -> "Can you go further?"; match.score <= LOW_SHARE_SCORE -> "Your turn."; else -> "Can you beat it?" }
    c.drawText(dare, x, 500f, ink.card(60f, 0xFFFFD400).fit(dare, right - x, 36f))
    c.drawText("Which cap is bigger? · Solana Seeker", x, 560f, ink.label(22f, 0xFFC9CBCF, 600, 100).apply { letterSpacing = 0f })
    c.drawText(SHARE_HANDLE, x, 594f, ink.label(22f, 0xFFFFFFFF, 700, 100).apply { letterSpacing = 0f })
    return bitmap
}

/** Shares your player card from the profile: streak, points, accuracy and badges, plus the link to get the game. */
internal fun shareProfile(context: Context, player: Player) {
    val name = player.displayName?.let(::nameLabel) ?: shortWallet(player.address)
    val facts = listOfNotNull(
        "🔥 ${player.streak}-day streak".takeIf { player.streak > 0 },
        "${grouped(player.points)} pts",
        player.accuracy?.let { "${percent(it)} right" },
        "${player.badges.size}/${badgeCatalog.size} badges",
    ).joinToString(" · ")
    val text = "My Cap Duel card 🃏 $name\n$facts\n\n" +
        "Two tokens, ten seconds: which market cap is bigger? Real CoinGecko data on Solana Seeker.\n" +
        "Think you can beat me? Get Cap Duel 👉 $APP_URL\n$SHARE_CREDIT"
    val send = Intent(Intent.ACTION_SEND).putExtra(Intent.EXTRA_TEXT, text)
    val image = runCatching {
        val file = File(File(context.cacheDir, "shares").apply { mkdirs() }, "cap-duel-player.png")
        val bitmap = drawProfileCard(context, player, name)
        file.outputStream().use { bitmap.compress(Bitmap.CompressFormat.PNG, 100, it) }
        bitmap.recycle()
        file
    }.getOrNull()
    if (image != null) {
        val uri = FileProvider.getUriForFile(context, context.packageName + ".files", image)
        send.setType("image/png").putExtra(Intent.EXTRA_STREAM, uri).addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION)
        send.clipData = ClipData.newRawUri("Cap Duel player card", uri)
    } else {
        send.setType("text/plain")
    }
    context.startActivity(Intent.createChooser(send, "Share your profile"))
}

internal fun drawProfileCard(context: Context, player: Player, name: String): Bitmap {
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

    // The mat, as on the score card.
    fill.shader = RadialGradient(w / 2, h * .38f, h * .8f, 0xFF2C2D30.argb(), 0xFF1B1C1E.argb(), Shader.TileMode.CLAMP)
    c.drawRect(0f, 0f, w, h, fill)
    fill.shader = null
    c.drawText("CAP DUEL", 80f, 150f, card(84f, 0xFFFFFFFF))
    c.drawText("SOLANA SEEKER", 80f, 200f, label(30f, 0xFFC9CBCF))
    val handle = label(32f, 0xFFFFD400, 700, 100).apply { letterSpacing = 0f }
    c.drawText(SHARE_HANDLE, w - 80f - handle.measureText(SHARE_HANDLE), 200f, handle)

    // The player card, tilted a little on the mat.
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
    c.drawText("PLAYER CARD", face.left + 44, face.top + 60, label(30f, 0xFFFFFFFF))
    if (player.genesis) {
        val tag = label(30f, 0xFFFFD400)
        c.drawText("SEEKER GENESIS", face.right - 44 - tag.measureText("SEEKER GENESIS"), face.top + 60, tag)
    }

    // The player's coin (0.9.5), then the name, shrunk to fit, and the wallet under it.
    val (emblem, plate) = AvatarArt.resolve(player.address, player.avatar)
    c.save()
    c.translate(face.left + 40, face.top + 118)
    AvatarArt.draw(c, 180f, emblem, plate, player.genesis)
    c.restore()
    val nameX = face.left + 248
    val namePaint = card(110f, 0xFF14161A)
    val room = face.right - 50 - nameX
    if (namePaint.measureText(name) > room) namePaint.textSize *= room / namePaint.measureText(name)
    c.drawText(name, nameX, face.top + 222, namePaint)
    if (player.displayName != null) c.drawText(shortWallet(player.address), nameX + 2, face.top + 272, label(30f, 0xFF4A505C, 600))

    // Six stats, printed like a token's.
    val stats = listOf(
        "DAY STREAK" to player.streak.toString(), "BEST STREAK" to player.best.toString(), "POINTS" to grouped(player.points),
        "GAMES" to player.games.toString(), "ACCURACY" to (player.accuracy?.let(::percent) ?: "—"),
        "BADGES" to "${player.badges.size}/${badgeCatalog.size}",
    )
    val column = (face.width() - 100) / 3
    stats.forEachIndexed { i, (title, value) ->
        val x = face.left + 50 + (i % 3) * column
        val y = face.top + 410 + (i / 3) * 150
        c.drawText(value, x, y, card(96f, 0xFF14161A))
        c.drawText(title, x + 2, y + 44, label(26f, 0xFF4A505C))
    }

    // The badges earned, as the same enamel pins the profile shows.
    val earned = badgeCatalog.filter { it.id in player.badges }
    val plateW = 96f; val gap = 6f
    val fits = ((face.width() - 100 + gap) / (plateW + gap)).toInt()
    val shown = if (earned.size > fits) earned.take(fits - 1) else earned
    shown.forEachIndexed { i, info ->
        c.save()
        c.translate(face.left + 46 + i * (plateW + gap), face.top + 660)
        BadgeArt.draw(c, info.id, plateW, true, italic)
        c.restore()
    }
    if (shown.size < earned.size) {
        val more = card(44f, 0xFF4A505C)
        val text = "+${earned.size - shown.size}"
        c.drawText(text, face.left + 50 + shown.size * (plateW + gap) + 8, face.top + 650 + plateW / 2 + 15, more)
    }
    if (earned.isEmpty()) c.drawText("Badges show up here as they’re earned.", face.left + 50, face.top + 720, label(32f, 0xFF4A505C, 600, 100))
    c.restore()

    c.drawText("Which cap is bigger? Two tokens, ten seconds.", 80f, 1190f, label(34f, 0xFFFFFFFF, 500, 100).apply { letterSpacing = 0f })
    c.drawText("Data provided by CoinGecko", 80f, 1250f, label(28f, 0xFFC9CBCF, 500, 100).apply { letterSpacing = 0f })
    return bitmap
}
