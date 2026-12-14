package com.cooper.seekermarketcap

import android.graphics.Canvas
import android.graphics.LinearGradient
import android.graphics.Paint
import android.graphics.Path
import android.graphics.RectF
import android.graphics.Shader
import androidx.compose.foundation.layout.size
import androidx.compose.runtime.Composable
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.drawscope.drawIntoCanvas
import androidx.compose.ui.graphics.nativeCanvas
import androidx.compose.ui.semantics.clearAndSetSemantics
import androidx.compose.ui.unit.dp
import kotlin.math.PI
import kotlin.math.abs
import kotlin.math.cos
import kotlin.math.sin
import kotlin.math.sqrt

/**
 * Coin avatars (0.9.5): the player is a token, so their face is a minted enamel coin with an emblem,
 * drawn like the badge pins. Twelve emblems are free, four come with a badge. Until a player picks one,
 * the emblem and plate come from the wallet address, so every wallet looks different from the start.
 */
internal object AvatarArt {
    val free = listOf("rocket", "moon", "bolt", "wave", "bull", "whale", "chart", "planet", "eye", "cards", "swords", "star")
    /** Emblem → the badge that unlocks it. */
    val earned = linkedMapOf("crown" to "meme_lord", "flame" to "on_fire", "trophy" to "podium", "gem" to "genesis")
    val plates = listOf("signal", "teal", "pink", "bronze", "foil", "mat")

    private const val INK = 0xFF14161A.toInt()
    private const val SIGNAL = 0xFFFFD400.toInt()
    private const val TEAL = 0xFF14D3A4.toInt()
    private const val PINK = 0xFFF2466B.toInt()
    private const val BRONZE = 0xFFD08A4E.toInt()
    private const val FOIL = 0xFFC9CED6.toInt()
    private const val MAT = 0xFF2C2D30.toInt()
    private const val RED = 0xFFE5322D.toInt()
    private const val WHITE = 0xFFFFFFFF.toInt()

    /** The coin to show: the picked "emblem:plate", or the wallet's own when none (or an unknown one) is set. */
    fun resolve(address: String, avatar: String?): Pair<String, String> {
        val parts = avatar?.split(':')
        if (parts != null && parts.size == 2 && (parts[0] in free || parts[0] in earned) && parts[1] in plates) return parts[0] to parts[1]
        val hash = abs(address.fold(7L) { h, c -> h * 131 + c.code } % 1_000_003L).toInt()
        return free[hash % free.size] to plates[(hash / free.size) % plates.size]
    }

    /** Draws the coin into a [size]-px square at the canvas origin; Genesis holders get a holographic rim. */
    fun draw(canvas: Canvas, size: Float, emblem: String, plate: String, genesis: Boolean = false) {
        canvas.save()
        canvas.scale(size / 100f, size / 100f)
        val fill = Paint(Paint.ANTI_ALIAS_FLAG)
        fill.color = INK
        fill.setShadowLayer(4f, 0f, 2.5f, 0x44000000)
        canvas.drawCircle(50f, 50f, 45f, fill)
        fill.clearShadowLayer()
        plateOf(plate, fill)
        canvas.drawCircle(50f, 50f, 45f, fill)
        fill.shader = null
        // The minted inner ring and a shine across the top.
        val ring = Paint(Paint.ANTI_ALIAS_FLAG).apply { style = Paint.Style.STROKE; strokeWidth = 2f; color = if (plate == "mat") 0x55FFFFFF else 0x33000000 }
        canvas.drawCircle(50f, 50f, 37f, ring)
        val shine = Paint(Paint.ANTI_ALIAS_FLAG).apply {
            style = Paint.Style.STROKE; strokeWidth = 3f; strokeCap = Paint.Cap.ROUND
            shader = LinearGradient(0f, 8f, 0f, 60f, intArrayOf(0xAAFFFFFF.toInt(), 0x00FFFFFF), null, Shader.TileMode.CLAMP)
        }
        canvas.drawArc(RectF(12f, 12f, 88f, 88f), 200f, 90f, false, shine)
        emblem(canvas, emblem, plate)
        val rim = Paint(Paint.ANTI_ALIAS_FLAG).apply { style = Paint.Style.STROKE; strokeWidth = 4.5f; color = INK }
        if (genesis) {
            val holo = Paint(Paint.ANTI_ALIAS_FLAG).apply {
                style = Paint.Style.STROKE; strokeWidth = 7f
                shader = LinearGradient(8f, 16f, 92f, 92f, intArrayOf(FOIL, WHITE, 0xFFBFEFE4.toInt(), 0xFFF6C6D2.toInt(), WHITE, FOIL),
                    floatArrayOf(0f, .22f, .42f, .62f, .8f, 1f), Shader.TileMode.CLAMP)
            }
            canvas.drawCircle(50f, 50f, 42f, holo)
            rim.strokeWidth = 2.5f
            canvas.drawCircle(50f, 50f, 38.2f, rim)
            rim.strokeWidth = 3.5f
        }
        canvas.drawCircle(50f, 50f, 45f, rim)
        canvas.restore()
    }

    private fun plateOf(plate: String, fill: Paint) {
        fill.shader = null
        when (plate) {
            "signal" -> fill.color = SIGNAL
            "teal" -> fill.color = TEAL
            "pink" -> fill.color = PINK
            "bronze" -> fill.color = BRONZE
            "mat" -> fill.color = MAT
            else -> fill.shader = LinearGradient(10f, 10f, 90f, 90f, intArrayOf(FOIL, WHITE, FOIL, 0xFFB8BEC8.toInt()),
                floatArrayOf(0f, .4f, .7f, 1f), Shader.TileMode.CLAMP)
        }
    }

    /** An accent that stands out on [plate]. */
    private fun accent(plate: String) = when (plate) { "teal" -> SIGNAL; "signal" -> PINK; else -> TEAL }

    private fun emblem(canvas: Canvas, id: String, plate: String) {
        val body = Paint(Paint.ANTI_ALIAS_FLAG).apply { color = WHITE }
        val line = Paint(Paint.ANTI_ALIAS_FLAG).apply {
            style = Paint.Style.STROKE; strokeWidth = 3.4f; strokeJoin = Paint.Join.ROUND; strokeCap = Paint.Cap.ROUND; color = INK
        }
        val dot = Paint(Paint.ANTI_ALIAS_FLAG).apply { color = INK }
        fun shape(path: Path, color: Int = WHITE) { body.color = color; canvas.drawPath(path, body); canvas.drawPath(path, line) }
        when (id) {
            "rocket" -> {
                shape(Path().apply {
                    moveTo(50f, 20f); cubicTo(60f, 28f, 62f, 40f, 61f, 54f); lineTo(60f, 62f); lineTo(70f, 70f); lineTo(69f, 75f)
                    lineTo(58f, 71f); lineTo(42f, 71f); lineTo(31f, 75f); lineTo(30f, 70f); lineTo(40f, 62f); lineTo(39f, 54f)
                    cubicTo(38f, 40f, 40f, 28f, 50f, 20f); close()
                })
                shape(Path().apply { addCircle(50f, 43f, 6.5f, Path.Direction.CW) }, accent(plate))
                shape(Path().apply { moveTo(44f, 71f); cubicTo(44f, 77f, 48f, 79f, 50f, 83f); cubicTo(52f, 79f, 56f, 77f, 56f, 71f); close() }, SIGNAL)
            }
            "moon" -> {
                val crescent = Path().apply { addCircle(48f, 52f, 24f, Path.Direction.CW) }
                crescent.op(Path().apply { addCircle(60f, 42f, 20f, Path.Direction.CW) }, Path.Op.DIFFERENCE)
                shape(crescent)
                shape(Path().also { star(it, 66f, 64f, 8f, 3f, 4) }, SIGNAL)
            }
            "bolt" -> shape(Path().apply {
                moveTo(55f, 22f); lineTo(35f, 54f); lineTo(49f, 54f); lineTo(44f, 79f); lineTo(66f, 45f); lineTo(52f, 45f); close()
            }, SIGNAL.takeIf { plate != "signal" } ?: WHITE)
            "wave" -> {
                shape(Path().apply {
                    moveTo(22f, 58f); cubicTo(30f, 44f, 42f, 42f, 50f, 54f); cubicTo(56f, 64f, 68f, 64f, 78f, 50f)
                    lineTo(78f, 72f); quadTo(50f, 80f, 22f, 72f); close()
                })
                line.strokeWidth = 4f
                canvas.drawPath(Path().apply { moveTo(26f, 42f); cubicTo(34f, 32f, 44f, 32f, 50f, 40f); cubicTo(56f, 48f, 66f, 48f, 74f, 36f) }, line)
            }
            "bull" -> {
                shape(Path().apply { moveTo(40f, 42f); cubicTo(28f, 42f, 22f, 34f, 23f, 22f); cubicTo(30f, 31f, 37f, 33f, 45f, 35f); close() })
                shape(Path().apply { moveTo(60f, 42f); cubicTo(72f, 42f, 78f, 34f, 77f, 22f); cubicTo(70f, 31f, 63f, 33f, 55f, 35f); close() })
                shape(Path().apply {
                    moveTo(36f, 36f); lineTo(64f, 36f); cubicTo(66f, 50f, 64f, 60f, 60f, 70f); quadTo(50f, 78f, 40f, 70f)
                    cubicTo(36f, 60f, 34f, 50f, 36f, 36f); close()
                })
                shape(Path().apply { addOval(RectF(41f, 60f, 59f, 73f), Path.Direction.CW) }, accent(plate))
                listOf(46f to 66.5f, 54f to 66.5f, 44f to 48f, 56f to 48f).forEach { (x, y) -> canvas.drawCircle(x, y, 2.4f, dot) }
            }
            "whale" -> {
                shape(Path().apply {
                    moveTo(66f, 56f); cubicTo(72f, 52f, 75f, 46f, 76f, 38f); lineTo(81f, 44f); lineTo(77f, 48f); lineTo(82f, 54f)
                    cubicTo(76f, 56f, 72f, 57f, 67f, 60f); close()
                })
                shape(Path().apply {
                    moveTo(20f, 56f); cubicTo(20f, 42f, 38f, 36f, 52f, 40f); cubicTo(64f, 43f, 70f, 52f, 68f, 60f)
                    cubicTo(66f, 68f, 54f, 72f, 40f, 72f); cubicTo(28f, 72f, 20f, 66f, 20f, 56f); close()
                })
                canvas.drawCircle(32f, 54f, 2.6f, dot)
                line.strokeWidth = 3.4f
                canvas.drawLine(44f, 34f, 41f, 24f, line); canvas.drawLine(48f, 33f, 50f, 23f, line)
                canvas.drawLine(28f, 63f, 46f, 66f, line)
            }
            "chart" -> {
                val path = Path().apply { moveTo(24f, 68f); lineTo(39f, 52f); lineTo(51f, 60f); lineTo(70f, 38f) }
                line.strokeWidth = 11f; canvas.drawPath(path, line)
                line.strokeWidth = 5f; line.color = WHITE; canvas.drawPath(path, line)
                line.color = INK; line.strokeWidth = 3.4f
                shape(Path().apply { moveTo(60f, 34f); lineTo(78f, 28f); lineTo(74f, 47f); close() }, accent(plate))
            }
            "planet" -> {
                val ring = RectF(20f, 42f, 80f, 60f)
                canvas.save(); canvas.rotate(-18f, 50f, 51f)
                line.strokeWidth = 8f; canvas.drawArc(ring, 180f, 180f, false, line)
                line.strokeWidth = 3.5f; line.color = accent(plate); canvas.drawArc(ring, 180f, 180f, false, line)
                line.color = INK; line.strokeWidth = 3.4f
                canvas.restore()
                shape(Path().apply { addCircle(50f, 51f, 17f, Path.Direction.CW) })
                canvas.save(); canvas.rotate(-18f, 50f, 51f)
                line.strokeWidth = 8f; canvas.drawArc(ring, 0f, 180f, false, line)
                line.strokeWidth = 3.5f; line.color = accent(plate); canvas.drawArc(ring, 0f, 180f, false, line)
                canvas.restore()
            }
            "eye" -> {
                shape(Path().apply { moveTo(20f, 50f); quadTo(50f, 22f, 80f, 50f); quadTo(50f, 78f, 20f, 50f); close() })
                shape(Path().apply { addCircle(50f, 50f, 12f, Path.Direction.CW) }, accent(plate))
                canvas.drawCircle(50f, 50f, 5.5f, dot)
                body.color = WHITE; canvas.drawCircle(53.5f, 46.5f, 2.4f, body)
            }
            "cards" -> {
                listOf(Triple(-14f, RectF(27f, 25f, 55f, 67f), WHITE), Triple(10f, RectF(45f, 31f, 73f, 73f), WHITE)).forEach { (angle, r, c) ->
                    canvas.save(); canvas.rotate(angle, r.centerX(), r.centerY())
                    shape(Path().apply { addRoundRect(r, 5f, 5f, Path.Direction.CW) }, c)
                    canvas.restore()
                }
                canvas.save(); canvas.rotate(10f, 59f, 52f)
                shape(Path().apply { moveTo(59f, 42f); lineTo(66f, 52f); lineTo(59f, 62f); lineTo(52f, 52f); close() }, accent(plate))
                canvas.restore()
            }
            "swords" -> { sword(canvas, 30f, 72f, 72f, 28f); sword(canvas, 70f, 72f, 28f, 28f) }
            "star" -> shape(Path().also { star(it, 50f, 53f, 28f, 13f, 5) }, SIGNAL.takeIf { plate != "signal" } ?: WHITE)
            "crown" -> {
                shape(Path().apply {
                    moveTo(24f, 38f); lineTo(37f, 52f); lineTo(50f, 28f); lineTo(63f, 52f); lineTo(76f, 38f); lineTo(71f, 72f); lineTo(29f, 72f); close()
                }, SIGNAL.takeIf { plate != "signal" } ?: WHITE)
                listOf(24f to 38f, 50f to 28f, 76f to 38f).forEach { (x, y) -> shape(Path().apply { addCircle(x, y, 4.5f, Path.Direction.CW) }, PINK) }
                canvas.drawLine(33f, 63f, 67f, 63f, line)
            }
            "flame" -> {
                shape(Path().apply {
                    moveTo(50f, 18f); cubicTo(56f, 30f, 72f, 38f, 71f, 57f); cubicTo(70f, 72f, 61f, 80f, 50f, 80f)
                    cubicTo(39f, 80f, 29f, 72f, 29f, 59f); cubicTo(29f, 49f, 34f, 43f, 39f, 38f)
                    cubicTo(39f, 46f, 42f, 50f, 46f, 51f); cubicTo(45f, 40f, 46f, 29f, 50f, 18f); close()
                }, PINK.takeIf { plate != "pink" } ?: RED)
                shape(Path().apply {
                    moveTo(50f, 50f); cubicTo(55f, 57f, 61f, 61f, 60f, 69f); cubicTo(59f, 76f, 55f, 78f, 50f, 78f)
                    cubicTo(45f, 78f, 40f, 75f, 40f, 70f); cubicTo(40f, 64f, 44f, 61f, 46f, 57f); cubicTo(47f, 60f, 49f, 61f, 51f, 61f)
                    cubicTo(49f, 57f, 48f, 53f, 50f, 50f); close()
                }, SIGNAL)
            }
            "trophy" -> {
                line.strokeWidth = 4f
                canvas.drawArc(RectF(26f, 30f, 42f, 48f), 90f, 180f, false, line)
                canvas.drawArc(RectF(58f, 30f, 74f, 48f), 270f, 180f, false, line)
                line.strokeWidth = 3.4f
                val gold = SIGNAL.takeIf { plate != "signal" } ?: WHITE
                shape(Path().apply { moveTo(35f, 26f); lineTo(65f, 26f); lineTo(63f, 46f); cubicTo(61f, 55f, 55f, 59f, 50f, 59f); cubicTo(45f, 59f, 39f, 55f, 37f, 46f); close() }, gold)
                shape(Path().apply { addRect(RectF(46f, 59f, 54f, 67f), Path.Direction.CW) }, gold)
                shape(Path().apply { addRoundRect(RectF(36f, 67f, 64f, 75f), 2f, 2f, Path.Direction.CW) }, gold)
            }
            "gem" -> {
                val gem = Path().apply { moveTo(36f, 26f); lineTo(64f, 26f); lineTo(78f, 42f); lineTo(50f, 78f); lineTo(22f, 42f); close() }
                body.shader = LinearGradient(22f, 26f, 78f, 78f, intArrayOf(FOIL, WHITE, 0xFFBFEFE4.toInt(), 0xFFF6C6D2.toInt(), WHITE),
                    null, Shader.TileMode.CLAMP)
                canvas.drawPath(gem, body); body.shader = null
                canvas.drawPath(gem, line)
                line.strokeWidth = 2f
                canvas.drawLine(22f, 42f, 78f, 42f, line)
                canvas.drawLine(43f, 26f, 40f, 42f, line); canvas.drawLine(57f, 26f, 60f, 42f, line)
                canvas.drawLine(40f, 42f, 50f, 78f, line); canvas.drawLine(60f, 42f, 50f, 78f, line)
            }
        }
    }

    private fun sword(canvas: Canvas, x0: Float, y0: Float, x1: Float, y1: Float) {
        val dx = x1 - x0; val dy = y1 - y0
        val len = sqrt(dx * dx + dy * dy)
        val ux = dx / len; val uy = dy / len
        val stroke = Paint(Paint.ANTI_ALIAS_FLAG).apply { style = Paint.Style.STROKE; strokeCap = Paint.Cap.ROUND }
        val gx = x0 + ux * 11f; val gy = y0 + uy * 11f
        stroke.color = INK; stroke.strokeWidth = 9f; canvas.drawLine(gx, gy, x1, y1, stroke)
        stroke.color = WHITE; stroke.strokeWidth = 4.5f; canvas.drawLine(gx, gy, x1 - ux * 2f, y1 - uy * 2f, stroke)
        stroke.color = INK; stroke.strokeWidth = 6f
        canvas.drawLine(gx - uy * 10f, gy + ux * 10f, gx + uy * 10f, gy - ux * 10f, stroke)
        canvas.drawLine(x0, y0, gx, gy, stroke)
        canvas.drawCircle(x0, y0, 4.5f, Paint(Paint.ANTI_ALIAS_FLAG).apply { color = INK })
    }

    private fun star(path: Path, cx: Float, cy: Float, outer: Float, inner: Float, points: Int) {
        for (i in 0 until points * 2) {
            val a = (-90.0 + i * 180.0 / points) * PI / 180
            val r = if (i % 2 == 0) outer else inner
            val x = (cx + r * cos(a)).toFloat(); val y = (cy + r * sin(a)).toFloat()
            if (i == 0) path.moveTo(x, y) else path.lineTo(x, y)
        }
        path.close()
    }
}

/** A player's coin, [size] dp: the one they picked ([avatar] "emblem:plate"), else the one their wallet gives. */
@Composable internal fun WalletAvatar(address: String, size: Int = 52, avatar: String? = null, genesis: Boolean = false,
    modifier: Modifier = Modifier) {
    val (emblem, plate) = AvatarArt.resolve(address, avatar)
    androidx.compose.foundation.Canvas(modifier.size(size.dp).clearAndSetSemantics { }) {
        drawIntoCanvas { AvatarArt.draw(it.nativeCanvas, this.size.minDimension, emblem, plate, genesis) }
    }
}

/** The picker's preview of one emblem on a plate. */
@Composable internal fun CoinPreview(emblem: String, plate: String, size: Int, genesis: Boolean = false, modifier: Modifier = Modifier) {
    androidx.compose.foundation.Canvas(modifier.size(size.dp)) {
        drawIntoCanvas { AvatarArt.draw(it.nativeCanvas, this.size.minDimension, emblem, plate, genesis) }
    }
}
