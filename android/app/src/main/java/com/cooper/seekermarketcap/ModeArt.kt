package com.cooper.seekermarketcap

import androidx.annotation.DrawableRes
import androidx.compose.foundation.Canvas
import androidx.compose.foundation.Image
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.offset
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.runtime.Composable
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.geometry.Size
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.Path
import androidx.compose.ui.graphics.StrokeCap
import androidx.compose.ui.graphics.StrokeJoin
import androidx.compose.ui.graphics.drawscope.Stroke
import androidx.compose.ui.graphics.drawscope.clipPath
import androidx.compose.ui.graphics.drawscope.drawIntoCanvas
import androidx.compose.ui.graphics.nativeCanvas
import androidx.compose.ui.graphics.toArgb
import androidx.compose.ui.graphics.drawscope.rotate
import androidx.compose.ui.graphics.drawscope.translate
import androidx.compose.ui.graphics.graphicsLayer
import androidx.compose.ui.layout.ContentScale
import androidx.compose.ui.res.painterResource
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.dp
import kotlin.math.PI
import kotlin.math.cos
import kotlin.math.sin

/** Free play: two face-down token cards dealt against each other, the yellow VS seal between them. */
@Composable internal fun FreeCover(modifier: Modifier = Modifier) {
    val context = androidx.compose.ui.platform.LocalContext.current
    val face = androidx.compose.runtime.remember {
        runCatching { androidx.core.content.res.ResourcesCompat.getFont(context, R.font.archivo_italic) }.getOrNull()
    }
    Canvas(modifier.size(124.dp, 92.dp)) {
        val w = size.width; val h = size.height
        drawOval(Color(0xE61E1E1E), Offset(w * .12f, h * .82f), Size(w * .76f, h * .16f))
        val corner = androidx.compose.ui.geometry.CornerRadius(5.dp.toPx())
        fun card(cx: Float, degrees: Float) = rotate(degrees, Offset(cx, h * .47f)) {
            val cw = w * .36f; val ch = h * .8f
            val left = cx - cw / 2; val top = h * .47f - ch / 2
            drawRoundRect(Ink.paper, Offset(left, top), Size(cw, ch), corner)
            drawRoundRect(Ink.foil, Offset(left, top), Size(cw, ch), corner, style = Stroke(1.5.dp.toPx()))
            val pad = cw * .13f
            drawRoundRect(Ink.paperShade, Offset(left + pad, top + ch * .14f), Size(cw - 2 * pad, cw - 2 * pad), corner)
            for (i in 0..1) drawRoundRect(Ink.mat, Offset(left + cw * .42f, top + ch * (.72f + i * .12f)), Size(cw * .45f, ch * .07f),
                androidx.compose.ui.geometry.CornerRadius(1.5.dp.toPx()))
        }
        card(w * .31f, -8f)
        card(w * .69f, 7f)
        val r = h * .19f; val c = Offset(w * .5f, h * .34f)
        drawCircle(Ink.signal, r, c)
        drawCircle(Ink.ink, r, c, style = Stroke(1.8.dp.toPx()))
        drawIntoCanvas {
            it.nativeCanvas.drawText("VS", c.x, c.y + r * .36f, android.graphics.Paint(android.graphics.Paint.ANTI_ALIAS_FLAG).apply {
                typeface = face; textSize = r * 1.05f; textAlign = android.graphics.Paint.Align.CENTER; color = Ink.ink.toArgb()
                fontVariationSettings = "'wght' 900, 'wdth' 62"
            })
        }
    }
}

/** Meme only: two thick coins with real Solana meme-token logos, leaning on each other over a shadow. */
@Composable internal fun MemeCover(modifier: Modifier = Modifier) {
    Box(modifier.size(124.dp, 92.dp)) {
        Canvas(Modifier.fillMaxSize()) {
            drawOval(Color(0xE61E1E1E), Offset(size.width * .1f, size.height * .8f), Size(size.width * .82f, size.height * .18f))
        }
        Coin(R.drawable.token_dogwifcoin, rim = Color(0xFFF3E6D8), edge = Color(0xFF9A6A48), size = 64.dp,
            modifier = Modifier.offset(54.dp, 4.dp).graphicsLayer { rotationZ = 8f })
        Coin(R.drawable.token_bonk, rim = Color(0xFFFFF1DE), edge = Color(0xFFF08A24), size = 70.dp,
            modifier = Modifier.offset(12.dp, 16.dp).graphicsLayer { rotationZ = -6f })
    }
}

/** A coin seen a little from above: its edge shows below the face; the logo sits in the face. */
@Composable private fun Coin(@DrawableRes logo: Int, rim: Color, edge: Color, size: Dp, modifier: Modifier = Modifier) {
    val depth = size * .09f
    val face = size - depth
    val art = face * .76f
    Box(modifier.size(size)) {
        Canvas(Modifier.fillMaxSize()) {
            val d = depth.toPx(); val r = face.toPx() / 2; val cx = this.size.width / 2
            val ink = Stroke(1.5.dp.toPx())
            drawCircle(edge, r, Offset(cx, r + d))
            drawCircle(Ink.ink, r, Offset(cx, r + d), style = ink)
            drawCircle(rim, r, Offset(cx, r))
            drawCircle(Ink.ink, r, Offset(cx, r), style = ink)
            drawCircle(Ink.ink, r * .84f, Offset(cx, r), style = Stroke(1.dp.toPx()))
        }
        Image(painterResource(logo), contentDescription = null, contentScale = ContentScale.Crop,
            modifier = Modifier.offset((size - art) / 2, (face - art) / 2).size(art).clip(CircleShape))
    }
}

/** Endless: a thick glossy loop of infinity, cyan through blue and violet to a hot orange end, over a soft shadow. */
@Composable internal fun EndlessCover(modifier: Modifier = Modifier) {
    Canvas(modifier.size(124.dp, 92.dp)) {
        val w = size.width; val h = size.height
        drawOval(Brush.radialGradient(listOf(Color(0x40000000), Color.Transparent), Offset(w / 2, h * .86f), w * .42f),
            Offset(w * .1f, h * .76f), Size(w * .8f, h * .2f))
        // The lemniscate of Bernoulli, as wide as the tile allows.
        val a = w * .4f
        val cy = h * .42f
        val loop = Path()
        for (i in 0..240) {
            val t = 2 * PI * i / 240
            val k = 1 + sin(t) * sin(t)
            val x = (w / 2 + a * cos(t) / k).toFloat(); val y = (cy + a * sin(t) * cos(t) / k * 1.15).toFloat()
            if (i == 0) loop.moveTo(x, y) else loop.lineTo(x, y)
        }
        val tube = h * .2f
        val colors = listOf(Color(0xFF27C6F2), Color(0xFF3B6CF2), Color(0xFF7A47EE), Color(0xFFFF4E2A))
        // A darker underside, the tube, then a highlight along its top: a rounded, lit tube.
        translate(0f, tube * .12f) {
            drawPath(loop, Color(0x33101030), style = Stroke(tube, cap = StrokeCap.Round, join = StrokeJoin.Round))
        }
        drawPath(loop, Brush.linearGradient(colors, Offset(w * .1f, cy - a * .4f), Offset(w * .9f, cy + a * .5f)),
            style = Stroke(tube, cap = StrokeCap.Round, join = StrokeJoin.Round))
        translate(-tube * .06f, -tube * .2f) {
            drawPath(loop, Color(0x59FFFFFF), style = Stroke(tube * .3f, cap = StrokeCap.Round, join = StrokeJoin.Round))
        }
    }
}

/** Daily Duel: a comic-book VS burst. Speed lines, halftone dots, a three-color blast, two shooting stars and the letters. */
@Composable internal fun VsBurst(modifier: Modifier = Modifier) {
    val context = androidx.compose.ui.platform.LocalContext.current
    val face = androidx.compose.runtime.remember {
        runCatching { androidx.core.content.res.ResourcesCompat.getFont(context, R.font.archivo_italic) }.getOrNull()
    }
    Canvas(modifier.size(100.dp, 86.dp)) {
        val w = size.width; val h = size.height
        val cx = w * .5f; val cy = h * .52f
        val ink = Ink.ink
        val line = 1.4.dp.toPx()
        // Speed lines out past the blast.
        listOf(-160.0 to .5f, -20.0 to .5f, 155.0 to .46f, 25.0 to .46f, 200.0 to .4f, -60.0 to .44f, 60.0 to .42f).forEach { (deg, r) ->
            val a = deg * PI / 180
            val from = Offset((cx + w * r * cos(a)).toFloat(), (cy + h * r * sin(a)).toFloat())
            val to = Offset((cx + w * (r + .1f) * cos(a)).toFloat(), (cy + h * (r + .1f) * sin(a)).toFloat())
            drawLine(ink, from, to, line, StrokeCap.Round)
        }
        // Halftone dots behind the lower half.
        for (row in 0..5) for (col in 0..13) {
            val x = w * (.18f + col * .05f + (row % 2) * .025f); val y = h * (.62f + row * .06f)
            val dx = (x - cx) / (w * .4f); val dy = (y - cy) / (h * .45f)
            val d = dx * dx + dy * dy
            if (d < 1f) drawCircle(ink, (1 - d) * 1.4.dp.toPx(), Offset(x, y))
        }
        // The blast: red, orange, yellow, each a jagged star.
        val spikes = floatArrayOf(1f, .74f, .92f, .7f, 1f, .78f, .88f, .72f, .98f, .76f, .9f, .7f, .96f, .74f)
        fun blast(scale: Float): Path = Path().apply {
            val n = spikes.size * 2
            for (i in 0 until n) {
                val a = -PI / 2 + 2 * PI * i / n
                val r = if (i % 2 == 0) spikes[i / 2] * scale else scale * .52f
                val x = (cx + w * .46f * r * cos(a)).toFloat(); val y = (cy + h * .5f * r * sin(a)).toFloat()
                if (i == 0) moveTo(x, y) else lineTo(x, y)
            }
            close()
        }
        val outer = blast(1f)
        drawPath(outer, Color(0xFFE5322D))
        drawPath(outer, ink, style = Stroke(line, join = StrokeJoin.Round))
        drawPath(blast(.8f), Color(0xFFFF8A1F))
        drawPath(blast(.6f), Ink.signal)
        // Two shooting stars with trails.
        listOf(Offset(w * .14f, h * .14f) to Offset(w * .3f, h * .3f), Offset(w * .87f, h * .16f) to Offset(w * .72f, h * .32f))
            .forEach { (tip, tail) ->
                drawLine(Ink.signal, tip, tail, 3.dp.toPx(), StrokeCap.Round)
                val star = Path().apply {
                    for (i in 0 until 10) {
                        val a = -PI / 2 + PI * i / 5
                        val r = if (i % 2 == 0) 7.dp.toPx() else 3.dp.toPx()
                        val x = (tip.x + r * cos(a)).toFloat(); val y = (tip.y + r * sin(a)).toFloat()
                        if (i == 0) moveTo(x, y) else lineTo(x, y)
                    }
                    close()
                }
                drawPath(star, Ink.signal)
                drawPath(star, ink, style = Stroke(line, join = StrokeJoin.Round))
            }
        // The letters: V in red, S from blue into red; an ink outline and a drop under each.
        drawIntoCanvas { canvas ->
            val c = canvas.nativeCanvas
            val text = android.graphics.Paint(android.graphics.Paint.ANTI_ALIAS_FLAG).apply {
                typeface = face ?: android.graphics.Typeface.DEFAULT_BOLD; textSize = h * .56f
                fontVariationSettings = "'wght' 900, 'wdth' 80"
            }
            val base = cy + text.textSize * .36f
            val v = "V"; val s = "S"
            val vx = cx - text.measureText(v) * .92f; val sx = cx - text.measureText(v) * .02f
            fun letter(t: String, x: Float, fill: android.graphics.Shader) {
                text.shader = null; text.style = android.graphics.Paint.Style.FILL; text.color = ink.toArgb()
                c.drawText(t, x + 2.dp.toPx(), base + 2.dp.toPx(), text)
                text.shader = fill
                c.drawText(t, x, base, text)
                text.shader = null; text.style = android.graphics.Paint.Style.STROKE; text.strokeWidth = line * 1.3f
                text.strokeJoin = android.graphics.Paint.Join.ROUND
                c.drawText(t, x, base, text)
            }
            val top = base - text.textSize * .75f
            letter(v, vx, android.graphics.LinearGradient(0f, top, 0f, base, 0xFFFF3B30.toInt(), 0xFFB3141A.toInt(),
                android.graphics.Shader.TileMode.CLAMP))
            letter(s, sx, android.graphics.LinearGradient(0f, top, 0f, base, 0xFF2BB8F5.toInt(), 0xFFD0242A.toInt(),
                android.graphics.Shader.TileMode.CLAMP))
        }
    }
}

/** Bring a rival: two player tokens, teal and pink, side by side over a shadow, with a signal "+" for the one you invite. */
@Composable internal fun FriendsArt(modifier: Modifier = Modifier) {
    Canvas(modifier.size(96.dp, 84.dp)) {
        val w = size.width; val h = size.height
        val line = 1.5.dp.toPx()
        drawOval(Color(0xE61E1E1E), Offset(w * .08f, h * .82f), Size(w * .84f, h * .16f))
        fun token(cx: Float, cy: Float, r: Float, face: Color, edge: Color, person: Color) {
            val depth = r * .18f
            drawCircle(edge, r, Offset(cx, cy + depth))
            drawCircle(Ink.ink, r, Offset(cx, cy + depth), style = Stroke(line))
            drawCircle(face, r, Offset(cx, cy))
            // The player: a head and shoulders, cut off by the rim.
            val rim = Path().apply { addOval(androidx.compose.ui.geometry.Rect(Offset(cx, cy), r * .9f)) }
            clipPath(rim) {
                drawCircle(person, r * .3f, Offset(cx, cy - r * .2f))
                drawCircle(Ink.ink, r * .3f, Offset(cx, cy - r * .2f), style = Stroke(line))
                drawOval(person, Offset(cx - r * .58f, cy + r * .2f), Size(r * 1.16f, r * 1.1f))
                drawOval(Ink.ink, Offset(cx - r * .58f, cy + r * .2f), Size(r * 1.16f, r * 1.1f), style = Stroke(line))
            }
            drawCircle(Ink.ink, r * .9f, Offset(cx, cy), style = Stroke(1.dp.toPx()))
            drawCircle(Ink.ink, r, Offset(cx, cy), style = Stroke(line))
        }
        token(w * .64f, h * .44f, w * .25f, Color(0xFFF2466B), Color(0xFFA82A47), Ink.paper)
        token(w * .34f, h * .52f, w * .27f, Color(0xFF14D3A4), Color(0xFF0B8A6B), Ink.paper)
        // The invite: a signal "+" sticker on the top right.
        val c = Offset(w * .86f, h * .17f); val r = w * .11f
        drawCircle(Ink.signal, r, c)
        drawCircle(Ink.ink, r, c, style = Stroke(line))
        drawLine(Ink.ink, Offset(c.x - r * .5f, c.y), Offset(c.x + r * .5f, c.y), 2.2.dp.toPx(), StrokeCap.Round)
        drawLine(Ink.ink, Offset(c.x, c.y - r * .5f), Offset(c.x, c.y + r * .5f), 2.2.dp.toPx(), StrokeCap.Round)
    }
}
