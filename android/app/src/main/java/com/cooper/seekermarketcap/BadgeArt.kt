package com.cooper.seekermarketcap

import android.graphics.Canvas
import android.graphics.LinearGradient
import android.graphics.Matrix
import android.graphics.Paint
import android.graphics.Path
import android.graphics.RectF
import android.graphics.Shader
import android.graphics.Typeface
import androidx.compose.foundation.layout.size
import androidx.compose.runtime.Composable
import androidx.compose.runtime.remember
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.drawscope.drawIntoCanvas
import androidx.compose.ui.graphics.nativeCanvas
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.unit.Dp
import androidx.core.content.res.ResourcesCompat
import kotlin.math.PI
import kotlin.math.cos
import kotlin.math.sin

/**
 * Badges as enamel pins: each has its own die-cut silhouette, a colored plate, an ink rim, an inner shine
 * and a drawn mark. One drawing serves the profile, the leaderboard and the shared player card.
 * Locked badges keep their silhouette in paper-shade with a foil rim and a "?".
 */
internal object BadgeArt {
    private const val INK = 0xFF14161A.toInt()
    private const val INK_SOFT = 0xFF4A505C.toInt()
    private const val PAPER = 0xFFF2F2F0.toInt()
    private const val PAPER_SHADE = 0xFFE2E4E8.toInt()
    private const val FOIL = 0xFFC9CED6.toInt()
    private const val SIGNAL = 0xFFFFD400.toInt()
    private const val TEAL = 0xFF14D3A4.toInt()
    private const val PINK = 0xFFF2466B.toInt()
    private const val BRONZE = 0xFFD08A4E.toInt()
    private const val MAT = 0xFF2C2D30.toInt()
    private const val RED = 0xFFE5322D.toInt()
    private const val WHITE = 0xFFFFFFFF.toInt()
    private val NEWER = setOf("regular", "veteran", "club_1k", "club_10k", "hat_trick", "on_target", "photo_finish", "long_tail",
        "top_ten", "meme_fan", "show_off", "challenger", "game_on")

    /** Draws badge [id] into a [size]-px square whose top-left is the canvas origin. */
    fun draw(canvas: Canvas, id: String, size: Float, earned: Boolean, face: Typeface?) {
        val s = size / 100f
        canvas.save()
        canvas.scale(s, s)
        val outline = silhouette(id)
        val fill = Paint(Paint.ANTI_ALIAS_FLAG)
        val rim = Paint(Paint.ANTI_ALIAS_FLAG).apply {
            style = Paint.Style.STROKE; strokeWidth = 4.5f; strokeJoin = Paint.Join.ROUND; color = INK
        }
        if (!earned) {
            fill.color = PAPER_SHADE
            canvas.drawPath(outline, fill)
            rim.color = FOIL; rim.strokeWidth = 4f
            canvas.drawPath(outline, rim)
            numeral(canvas, "?", 50f, centerY(id), 40f, INK_SOFT, face)
            canvas.restore()
            return
        }
        // A soft drop shadow under the pin, then the plate, the shine and the rim.
        fill.color = INK
        fill.setShadowLayer(5f, 0f, 3f, 0x55000000)
        canvas.drawPath(outline, fill)
        fill.clearShadowLayer()
        plate(id, fill)
        canvas.drawPath(outline, fill)
        fill.shader = null
        shine(canvas, outline)
        canvas.drawPath(outline, rim)
        mark(canvas, id, face)
        canvas.restore()
    }

    private fun plate(id: String, fill: Paint) {
        fill.shader = null
        when (id) {
            "first", "quick_draw" -> fill.color = TEAL
            "perfect" -> fill.color = SIGNAL
            "on_fire", "meme_lord" -> fill.color = PINK
            "streak_3" -> fill.color = BRONZE
            "podium", "endless_10" -> fill.color = MAT
            "rival", "game_on" -> fill.color = RED
            // 0.9.5
            "regular", "on_target", "photo_finish" -> fill.color = WHITE
            "club_1k" -> fill.color = TEAL
            "hat_trick" -> fill.color = MAT
            "meme_fan", "top_ten" -> fill.color = PINK
            "show_off" -> fill.color = SIGNAL
            "challenger" -> fill.color = BRONZE
            "veteran" -> fill.shader = LinearGradient(10f, 10f, 90f, 90f,
                intArrayOf(FOIL, WHITE, FOIL, 0xFFB8BEC8.toInt()), floatArrayOf(0f, .4f, .7f, 1f), Shader.TileMode.CLAMP)
            // 10K club: a gold chip.
            "club_10k" -> fill.shader = LinearGradient(10f, 10f, 90f, 90f,
                intArrayOf(SIGNAL, 0xFFFFF3A6.toInt(), SIGNAL, BRONZE), floatArrayOf(0f, .35f, .6f, 1f), Shader.TileMode.CLAMP)
            // Long tail: a teal comet; its head is a yellow disc (see the mark).
            "long_tail" -> fill.color = TEAL
            "streak_7" -> fill.shader = LinearGradient(10f, 10f, 90f, 90f,
                intArrayOf(FOIL, WHITE, FOIL, 0xFFB8BEC8.toInt()), floatArrayOf(0f, .4f, .7f, 1f), Shader.TileMode.CLAMP)
            // Seeker Genesis: holographic foil.
            "genesis" -> fill.shader = LinearGradient(8f, 16f, 92f, 92f,
                intArrayOf(FOIL, WHITE, 0xFFBFEFE4.toInt(), 0xFFF6C6D2.toInt(), WHITE, FOIL),
                floatArrayOf(0f, .22f, .42f, .62f, .8f, 1f), Shader.TileMode.CLAMP)
            else -> fill.color = PAPER
        }
    }

    /** The enamel shine: the silhouette shrunk a little and traced in white, strongest at the top. */
    private fun shine(canvas: Canvas, outline: Path) {
        val inner = Path(outline).apply { transform(Matrix().apply { setScale(.8f, .8f, 50f, 50f) }) }
        val paint = Paint(Paint.ANTI_ALIAS_FLAG).apply {
            style = Paint.Style.STROKE; strokeWidth = 2.6f; strokeJoin = Paint.Join.ROUND
            shader = LinearGradient(0f, 10f, 0f, 90f, intArrayOf(0x99FFFFFF.toInt(), 0x1AFFFFFF), null, Shader.TileMode.CLAMP)
        }
        canvas.drawPath(inner, paint)
    }

    private fun mark(canvas: Canvas, id: String, face: Typeface?) {
        val ink = Paint(Paint.ANTI_ALIAS_FLAG).apply { color = INK }
        val line = Paint(Paint.ANTI_ALIAS_FLAG).apply {
            style = Paint.Style.STROKE; strokeWidth = 3f; strokeJoin = Paint.Join.ROUND; strokeCap = Paint.Cap.ROUND; color = INK
        }
        when (id) {
            "first" -> numeral(canvas, "1", 50f, 50f, 58f, INK, face)
            "perfect" -> numeral(canvas, "5", 50f, 57f, 36f, INK, face)
            "streak_3" -> numeral(canvas, "3", 50f, 46f, 50f, INK, face)
            "streak_7" -> numeral(canvas, "7", 50f, 46f, 50f, INK, face)
            "rival" -> numeral(canvas, "VS", 50f, 50f, 40f, WHITE, face)
            "on_fire" -> {
                // The hot core of the flame.
                val core = Path().apply {
                    moveTo(50f, 46f); cubicTo(56f, 56f, 66f, 62f, 65f, 74f); cubicTo(64f, 85f, 57f, 89f, 50f, 89f)
                    cubicTo(43f, 89f, 36f, 85f, 36f, 76f); cubicTo(36f, 68f, 42f, 63f, 45f, 57f)
                    cubicTo(47f, 62f, 50f, 64f, 53f, 64f); cubicTo(50f, 58f, 48f, 52f, 50f, 46f); close()
                }
                ink.color = SIGNAL
                canvas.drawPath(core, ink)
                canvas.drawPath(core, line)
            }
            "podium" -> {
                // Gold in the middle, silver left, bronze right.
                listOf(Triple(RectF(23f, 52f, 41f, 72f), FOIL, "2"), Triple(RectF(41f, 38f, 59f, 72f), SIGNAL, "1"),
                    Triple(RectF(59f, 58f, 77f, 72f), BRONZE, "3")).forEach { (r, color, n) ->
                    ink.color = color
                    canvas.drawRoundRect(r, 2f, 2f, ink)
                    canvas.drawRoundRect(r, 2f, 2f, line)
                    numeral(canvas, n, r.centerX(), r.top + 8f, 12f, INK, face)
                }
            }
            "meme_lord" -> {
                // Jewels on the crown's three points and a band.
                ink.color = SIGNAL
                listOf(12f to 36f, 50f to 18f, 88f to 36f).forEach { (x, y) ->
                    canvas.drawCircle(x, y, 7f, ink); canvas.drawCircle(x, y, 7f, line)
                }
                line.strokeWidth = 3.5f
                canvas.drawLine(22f, 70f, 78f, 70f, line)
            }
            "quick_draw" -> {
                val bolt = Path().apply {
                    moveTo(55f, 20f); lineTo(32f, 54f); lineTo(48f, 54f); lineTo(43f, 80f); lineTo(68f, 44f); lineTo(52f, 44f); close()
                }
                ink.color = WHITE
                canvas.drawPath(bolt, ink)
                line.strokeWidth = 3.5f
                canvas.drawPath(bolt, line)
            }
            "endless_10" -> {
                val loop = Path().apply {
                    moveTo(50f, 50f); cubicTo(41f, 37f, 24f, 37f, 24f, 50f); cubicTo(24f, 63f, 41f, 63f, 50f, 50f)
                    cubicTo(59f, 37f, 76f, 37f, 76f, 50f); cubicTo(76f, 63f, 59f, 63f, 50f, 50f); close()
                }
                line.color = SIGNAL; line.strokeWidth = 7.5f
                canvas.drawPath(loop, line)
            }
            in NEWER -> newerMark(canvas, id, face, ink, line)
            "genesis" -> {
                // Facets of the cut gem.
                line.strokeWidth = 2.4f; line.color = INK_SOFT
                canvas.drawLine(9f, 40f, 91f, 40f, line)
                listOf(28f to 36f, 50f to 36f, 50f to 64f, 72f to 64f).forEach { (top, girdle) -> canvas.drawLine(top, 16f, girdle, 40f, line) }
                canvas.drawLine(36f, 40f, 50f, 91f, line)
                canvas.drawLine(64f, 40f, 50f, 91f, line)
            }
        }
    }

    private fun centerY(id: String) = when (id) {
        "perfect" -> 57f; "streak_3", "streak_7" -> 46f; "genesis" -> 42f; "meme_lord" -> 60f
        "hat_trick", "long_tail", "top_ten", "game_on" -> 40f; "photo_finish" -> 36f; "meme_fan" -> 46f; "on_target" -> 54f
        else -> 50f
    }

    // 0.9.5: the marks of the thirteen newer badges.
    private fun newerMark(canvas: Canvas, id: String, face: Typeface?, ink: Paint, line: Paint) {
        when (id) {
            "regular" -> {
                // A playing card: a big 5 and two teal pips.
                canvas.save(); canvas.rotate(-8f, 50f, 50f)
                numeral(canvas, "5", 50f, 51f, 46f, INK, face)
                listOf(35f to 21f, 65f to 79f).forEach { (x, y) -> pip(canvas, x, y, 5f, TEAL, ink, line) }
                canvas.restore()
            }
            "veteran" -> {
                // The fan: the two back cards' edges, then the front card with 25.
                line.strokeWidth = 3f
                listOf(-18f, 18f).forEach { angle ->
                    canvas.save(); canvas.rotate(angle, 50f, 90f)
                    canvas.drawRoundRect(RectF(30f, 12f, 70f, 88f), 8f, 8f, line)
                    canvas.restore()
                }
                ink.color = WHITE
                canvas.drawRoundRect(RectF(30f, 12f, 70f, 88f), 8f, 8f, ink)
                canvas.drawRoundRect(RectF(30f, 12f, 70f, 88f), 8f, 8f, line)
                numeral(canvas, "25", 50f, 50f, 30f, INK, face)
            }
            "club_1k", "club_10k" -> {
                // A chip: eight edge stripes around an inner disc.
                val gold = id == "club_10k"
                line.strokeWidth = 2f
                for (i in 0 until 8) {
                    canvas.save(); canvas.rotate(i * 45f, 50f, 49f)
                    ink.color = if (gold) INK else WHITE
                    canvas.drawRoundRect(RectF(45.5f, 7.5f, 54.5f, 17f), 2f, 2f, ink)
                    if (!gold) canvas.drawRoundRect(RectF(45.5f, 7.5f, 54.5f, 17f), 2f, 2f, line)
                    canvas.restore()
                }
                ink.color = if (gold) MAT else WHITE
                canvas.drawCircle(50f, 49f, 27f, ink)
                line.strokeWidth = 3f
                canvas.drawCircle(50f, 49f, 27f, line)
                numeral(canvas, if (gold) "10K" else "1K", 50f, 49f, if (gold) 22f else 27f, if (gold) SIGNAL else INK, face)
            }
            "hat_trick" -> {
                // A top hat with a yellow band and a white 3.
                ink.color = SIGNAL
                canvas.drawRect(RectF(31.6f, 49f, 68.4f, 60f), ink)
                line.strokeWidth = 2.5f
                canvas.drawRect(RectF(31.6f, 49f, 68.4f, 60f), line)
                numeral(canvas, "3", 50f, 28f, 34f, WHITE, face)
            }
            "on_target" -> {
                // Red and white rings, and a dart in the middle.
                listOf(32f to RED, 22f to WHITE, 12f to RED).forEach { (r, color) ->
                    ink.color = color; canvas.drawCircle(46f, 54f, r, ink)
                }
                line.strokeWidth = 2f
                canvas.drawCircle(46f, 54f, 32f, line)
                line.strokeWidth = 5f
                canvas.drawLine(46f, 54f, 82f, 18f, line)
                pip(canvas, 85f, 15f, 7f, SIGNAL, ink, line.apply { strokeWidth = 2.5f })
            }
            "photo_finish" -> {
                // A chequered flag on an ink pole.
                val flag = flagPath()
                canvas.save(); canvas.clipPath(flag)
                ink.color = INK
                for (row in 0 until 4) for (col in 0 until 6) if ((row + col) % 2 == 0) {
                    val x = 21f + col * 11.4f; val y = 4f + row * 15f
                    canvas.drawRect(x, y, x + 11.4f, y + 15f, ink)
                }
                canvas.restore()
                line.strokeWidth = 2.5f
                canvas.drawPath(flag, line)
                ink.color = INK
                canvas.drawRoundRect(RectF(14f, 8f, 22f, 94f), 3f, 3f, ink)
                pip(canvas, 18f, 8f, 5f, SIGNAL, ink, line)
            }
            "long_tail" -> {
                // Streaks down the tail, a yellow head and a sparkle in it.
                line.color = WHITE; line.strokeWidth = 3.5f
                canvas.drawLine(40f, 48f, 22f, 76f, line)
                canvas.drawLine(52f, 60f, 36f, 82f, line)
                line.color = INK; line.strokeWidth = 3f
                ink.color = SIGNAL
                canvas.drawCircle(64f, 34f, 18f, ink)
                canvas.drawCircle(64f, 34f, 18f, line)
                line.strokeWidth = 2.2f
                val spark = Path().also { star(it, 64f, 33f, 13f, 4.5f, 4) }
                ink.color = WHITE
                canvas.drawPath(spark, ink)
                canvas.drawPath(spark, line)
            }
            "top_ten" -> {
                // Silver petals over pink ribbons, and a yellow 10 in the middle.
                val petals = rosette()
                ink.shader = LinearGradient(20f, 8f, 80f, 74f, intArrayOf(FOIL, WHITE, FOIL), null, Shader.TileMode.CLAMP)
                canvas.drawPath(petals, ink)
                ink.shader = null
                line.strokeWidth = 3f
                canvas.drawPath(petals, line)
                ink.color = SIGNAL
                canvas.drawCircle(50f, 40f, 23f, ink)
                line.strokeWidth = 2.5f
                canvas.drawCircle(50f, 40f, 23f, line)
                numeral(canvas, "10", 50f, 40f, 26f, INK, face)
            }
            "meme_fan" -> {
                // Teal fins, a round window and a yellow flame.
                line.strokeWidth = 3f
                listOf(rocketFin(false), rocketFin(true)).forEach { fin ->
                    ink.color = TEAL; canvas.drawPath(fin, ink); canvas.drawPath(fin, line)
                }
                ink.color = WHITE; canvas.drawCircle(50f, 40f, 9.5f, ink); canvas.drawCircle(50f, 40f, 9.5f, line)
                ink.color = TEAL; canvas.drawCircle(48f, 38f, 3.5f, ink)
                val flame = Path().apply {
                    moveTo(42f, 84f); cubicTo(42f, 91f, 47f, 94f, 50f, 99f); cubicTo(53f, 94f, 58f, 91f, 58f, 84f); close()
                }
                ink.color = SIGNAL; canvas.drawPath(flame, ink); canvas.drawPath(flame, line)
            }
            "show_off" -> {
                // The bell's white mouth, an ink band and two sound waves.
                ink.color = WHITE
                canvas.drawOval(RectF(66f, 18f, 78f, 82f), ink)
                line.strokeWidth = 3f
                canvas.drawOval(RectF(66f, 18f, 78f, 82f), line)
                ink.color = INK
                canvas.drawRect(RectF(8f, 40f, 15f, 60f), ink)
                line.strokeWidth = 4f
                listOf(10f, 18f).forEach { r -> canvas.drawArc(RectF(80f - r, 50f - r * 1.6f, 80f + r, 50f + r * 1.6f), -38f, 76f, false, line) }
            }
            "challenger" -> {
                // Crossed swords, white blades on ink.
                sword(canvas, 27f, 75f, 76f, 26f)
                sword(canvas, 73f, 75f, 24f, 26f)
            }
            "game_on" -> {
                // The glove's white cuff, a lace and the thumb's crease.
                ink.color = WHITE
                canvas.drawRoundRect(RectF(30f, 64f, 76f, 94f), 6f, 6f, ink)
                line.strokeWidth = 3f
                canvas.drawRoundRect(RectF(30f, 64f, 76f, 94f), 6f, 6f, line)
                ink.color = RED
                canvas.drawRect(RectF(30f, 74f, 76f, 83f), ink)
                line.strokeWidth = 2.5f
                canvas.drawRect(RectF(30f, 74f, 76f, 83f), line)
                val crease = Path().apply { moveTo(38f, 34f); quadTo(31f, 46f, 39f, 58f) }
                line.strokeWidth = 3f
                canvas.drawPath(crease, line)
            }
        }
    }

    private fun pip(canvas: Canvas, x: Float, y: Float, r: Float, color: Int, ink: Paint, line: Paint) {
        val diamond = Path().apply { moveTo(x, y - r); lineTo(x + r, y); lineTo(x, y + r); lineTo(x - r, y); close() }
        ink.color = color
        canvas.drawPath(diamond, ink)
        canvas.drawPath(diamond, line)
    }

    private fun sword(canvas: Canvas, x0: Float, y0: Float, x1: Float, y1: Float) {
        val dx = x1 - x0; val dy = y1 - y0
        val len = kotlin.math.sqrt(dx * dx + dy * dy)
        val ux = dx / len; val uy = dy / len
        val stroke = Paint(Paint.ANTI_ALIAS_FLAG).apply { style = Paint.Style.STROKE; strokeCap = Paint.Cap.ROUND }
        // Blade: ink edge under a white core, from the guard to the tip.
        val gx = x0 + ux * 12f; val gy = y0 + uy * 12f
        stroke.color = INK; stroke.strokeWidth = 9f; canvas.drawLine(gx, gy, x1, y1, stroke)
        stroke.color = WHITE; stroke.strokeWidth = 4.5f; canvas.drawLine(gx, gy, x1 - ux * 2f, y1 - uy * 2f, stroke)
        // Guard across the blade, grip and pommel.
        stroke.color = INK; stroke.strokeWidth = 6f
        canvas.drawLine(gx - uy * 11f, gy + ux * 11f, gx + uy * 11f, gy - ux * 11f, stroke)
        canvas.drawLine(x0, y0, gx, gy, stroke)
        val dot = Paint(Paint.ANTI_ALIAS_FLAG).apply { color = INK }
        canvas.drawCircle(x0, y0, 4.5f, dot)
    }

    private fun flagPath() = Path().apply {
        moveTo(20f, 12f); cubicTo(40f, 3f, 62f, 21f, 89f, 12f); lineTo(89f, 58f); cubicTo(62f, 67f, 40f, 49f, 20f, 58f); close()
    }

    private fun rosette() = Path().apply {
        for (i in 0..120) {
            val a = 2 * PI * i / 120
            val r = 33 + 4 * cos(12 * a)
            val x = (50 + r * cos(a)).toFloat(); val y = (40 + r * sin(a)).toFloat()
            if (i == 0) moveTo(x, y) else lineTo(x, y)
        }
        close()
    }

    private fun rocketFin(right: Boolean) = Path().apply {
        if (!right) { moveTo(36f, 64f); lineTo(20f, 84f); lineTo(21f, 90f); lineTo(38f, 84f); close() }
        else { moveTo(64f, 64f); lineTo(80f, 84f); lineTo(79f, 90f); lineTo(62f, 84f); close() }
    }

    private fun union(vararg parts: Path) = Path(parts.first()).apply { parts.drop(1).forEach { op(it, Path.Op.UNION) } }

    private fun numeral(canvas: Canvas, text: String, x: Float, y: Float, size: Float, color: Int, face: Typeface?) {
        val paint = Paint(Paint.ANTI_ALIAS_FLAG).apply {
            this.color = color; textSize = size; textAlign = Paint.Align.CENTER
            typeface = face ?: Typeface.DEFAULT_BOLD; fontVariationSettings = "'wght' 900, 'wdth' 62"
        }
        canvas.drawText(text, x, y - (paint.ascent() + paint.descent()) / 2, paint)
    }

    /** Each badge's die-cut shape on a 100×100 grid, with room for the shadow below. */
    private fun silhouette(id: String): Path = Path().apply {
        when (id) {
            // A coin.
            "first" -> addCircle(50f, 49f, 42f, Path.Direction.CW)
            // A five-point star.
            "perfect" -> star(this, 50f, 53f, 47f, 23f, 5)
            // A flame.
            "on_fire" -> {
                moveTo(50f, 5f); cubicTo(58f, 22f, 84f, 34f, 82f, 62f); cubicTo(80f, 82f, 66f, 94f, 50f, 94f)
                cubicTo(34f, 94f, 20f, 82f, 19f, 64f); cubicTo(18f, 50f, 26f, 40f, 33f, 33f)
                cubicTo(33f, 44f, 38f, 50f, 44f, 52f); cubicTo(42f, 36f, 44f, 20f, 50f, 5f); close()
            }
            // A shield: bronze for three days, silver for seven.
            "streak_3", "streak_7" -> {
                moveTo(50f, 6f); lineTo(86f, 18f); lineTo(86f, 46f); cubicTo(86f, 70f, 70f, 86f, 50f, 95f)
                cubicTo(30f, 86f, 14f, 70f, 14f, 46f); lineTo(14f, 18f); close()
            }
            // A hexagon.
            "podium" -> star(this, 50f, 50f, 46f, 46f, 3)
            // A crown.
            "meme_lord" -> {
                moveTo(12f, 36f); lineTo(32f, 54f); lineTo(50f, 18f); lineTo(68f, 54f); lineTo(88f, 36f)
                lineTo(80f, 84f); lineTo(20f, 84f); close()
            }
            // A round tile, like the timer.
            "quick_draw" -> addRoundRect(RectF(8f, 8f, 92f, 92f), 26f, 26f, Path.Direction.CW)
            // A ticket.
            "endless_10" -> addRoundRect(RectF(5f, 22f, 95f, 78f), 28f, 28f, Path.Direction.CW)
            // A scalloped seal, like the VS seal.
            "rival" -> {
                for (i in 0..96) {
                    val a = 2 * PI * i / 96
                    val r = 43 + 3.5 * cos(16 * a)
                    val x = (50 + r * cos(a)).toFloat(); val y = (49 + r * sin(a)).toFloat()
                    if (i == 0) moveTo(x, y) else lineTo(x, y)
                }
                close()
            }
            // A cut gem.
            "genesis" -> { moveTo(28f, 16f); lineTo(72f, 16f); lineTo(92f, 40f); lineTo(50f, 92f); lineTo(8f, 40f); close() }
            // 0.9.5. A playing card, a little tilted.
            "regular" -> {
                addRoundRect(RectF(25f, 8f, 75f, 90f), 9f, 9f, Path.Direction.CW)
                transform(Matrix().apply { setRotate(-8f, 50f, 50f) })
            }
            // Three cards fanned from the bottom.
            "veteran" -> {
                val card = { angle: Float -> Path().apply {
                    addRoundRect(RectF(30f, 12f, 70f, 88f), 8f, 8f, Path.Direction.CW)
                    transform(Matrix().apply { setRotate(angle, 50f, 90f) })
                } }
                set(union(card(-18f), card(18f), card(0f)))
            }
            // A chip.
            "club_1k", "club_10k" -> addCircle(50f, 49f, 43f, Path.Direction.CW)
            // A top hat.
            "hat_trick" -> {
                val crown = Path().apply { moveTo(29f, 6f); lineTo(71f, 6f); lineTo(68f, 64f); lineTo(32f, 64f); close() }
                val brim = Path().apply { addOval(RectF(10f, 58f, 90f, 80f), Path.Direction.CW) }
                set(union(crown, brim))
            }
            // A target.
            "on_target" -> addCircle(46f, 54f, 40f, Path.Direction.CW)
            // A flag on a pole.
            "photo_finish" -> {
                val pole = Path().apply { addRoundRect(RectF(13f, 8f, 23f, 95f), 3f, 3f, Path.Direction.CW) }
                val knob = Path().apply { addCircle(18f, 8f, 6f, Path.Direction.CW) }
                set(union(flagPath(), pole, knob))
            }
            // A comet: a round head and a tail tapering to the lower left.
            "long_tail" -> {
                val head = Path().apply { addCircle(64f, 34f, 24f, Path.Direction.CW) }
                val tail = Path().apply { moveTo(46.4f, 17.7f); lineTo(8f, 93f); lineTo(81.6f, 50.3f); close() }
                set(union(head, tail))
            }
            // A rosette with two ribbons.
            "top_ten" -> {
                val left = Path().apply { moveTo(38f, 60f); lineTo(24f, 95f); lineTo(33f, 89f); lineTo(41f, 96f); lineTo(50f, 66f); close() }
                val right = Path().apply { moveTo(62f, 60f); lineTo(76f, 95f); lineTo(67f, 89f); lineTo(59f, 96f); lineTo(50f, 66f); close() }
                set(union(rosette(), left, right))
            }
            // A rocket.
            "meme_fan" -> {
                moveTo(50f, 6f); cubicTo(64f, 18f, 68f, 34f, 66f, 58f); lineTo(64f, 72f); lineTo(80f, 84f); lineTo(79f, 90f)
                lineTo(62f, 84f); lineTo(38f, 84f); lineTo(21f, 90f); lineTo(20f, 84f); lineTo(36f, 72f); lineTo(34f, 58f)
                cubicTo(32f, 34f, 36f, 18f, 50f, 6f); close()
            }
            // A megaphone with a handle.
            "show_off" -> {
                val horn = Path().apply {
                    moveTo(8f, 40f); lineTo(28f, 40f); lineTo(66f, 18f); lineTo(72f, 18f); lineTo(72f, 82f); lineTo(66f, 82f)
                    lineTo(28f, 60f); lineTo(8f, 60f); close()
                }
                val bell = Path().apply { addOval(RectF(64f, 16f, 80f, 84f), Path.Direction.CW) }
                val handle = Path().apply { addRoundRect(RectF(30f, 56f, 42f, 80f), 4f, 4f, Path.Direction.CW) }
                set(union(horn, bell, handle))
            }
            // A diamond tile.
            "challenger" -> {
                addRoundRect(RectF(19f, 19f, 81f, 81f), 12f, 12f, Path.Direction.CW)
                transform(Matrix().apply { setRotate(45f, 50f, 50f) })
            }
            // A boxing glove.
            "game_on" -> {
                val fist = Path().apply { addRoundRect(RectF(22f, 8f, 84f, 70f), 30f, 30f, Path.Direction.CW) }
                val thumb = Path().apply { addOval(RectF(10f, 30f, 40f, 62f), Path.Direction.CW) }
                val cuff = Path().apply { addRoundRect(RectF(30f, 62f, 76f, 94f), 6f, 6f, Path.Direction.CW) }
                set(union(fist, thumb, cuff))
            }
            else -> addCircle(50f, 49f, 42f, Path.Direction.CW)
        }
    }

    /** A star with [points] points; with equal radii and three points doubled it is a hexagon. */
    private fun star(path: Path, cx: Float, cy: Float, outer: Float, inner: Float, points: Int, rotate: Double = -90.0) {
        val steps = points * 2
        for (i in 0 until steps) {
            val a = (rotate + i * 360.0 / steps) * PI / 180
            val r = if (i % 2 == 0) outer else inner
            val x = (cx + r * cos(a)).toFloat(); val y = (cy + r * sin(a)).toFloat()
            if (i == 0) path.moveTo(x, y) else path.lineTo(x, y)
        }
        path.close()
    }
}

/** A badge drawn as an enamel pin, [size] square. */
@Composable internal fun BadgeIcon(info: BadgeInfo, earned: Boolean, size: Dp, modifier: Modifier = Modifier) {
    val context = LocalContext.current
    val face = remember { runCatching { ResourcesCompat.getFont(context, R.font.archivo_italic) }.getOrNull() }
    androidx.compose.foundation.Canvas(modifier.size(size).semantics { contentDescription = info.title }) {
        drawIntoCanvas { BadgeArt.draw(it.nativeCanvas, info.id, this.size.minDimension, earned, face) }
    }
}
