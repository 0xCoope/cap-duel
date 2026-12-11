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
            "rival" -> fill.color = RED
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
        "perfect" -> 57f; "streak_3", "streak_7" -> 46f; "genesis" -> 42f; "meme_lord" -> 60f; else -> 50f
    }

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
