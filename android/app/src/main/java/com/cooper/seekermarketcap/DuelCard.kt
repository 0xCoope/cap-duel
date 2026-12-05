package com.cooper.seekermarketcap

import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.draw.drawBehind
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.drawscope.Stroke
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.text.font.FontFamily
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp

@Composable internal fun CoinCard(coin: Coin, tone: Color, cap: Double?, tag: String?, enabled: Boolean, onTap: () -> Unit) {
    val shape = RoundedCornerShape(20.dp)
    val paper = Ink.dark
    val face = Brush.linearGradient(listOf(tone, androidx.compose.ui.graphics.lerp(tone, Color.White, .17f)))
    Box(Modifier.fillMaxWidth().clip(shape).background(face)
        .drawBehind {
            val center = Offset(size.width + 14.dp.toPx(), -6.dp.toPx())
            for (i in 0 until 4) {
                drawCircle(paper.copy(alpha = .12f), (43 + i * 9).dp.toPx(), center, style = Stroke(.8.dp.toPx()))
            }
        }.clickable(enabled = enabled, role = Role.Button, onClick = onTap)) {
        Row(Modifier.fillMaxWidth().heightIn(min = 101.dp).padding(horizontal = 16.dp, vertical = 13.dp),
            horizontalArrangement = Arrangement.spacedBy(12.dp), verticalAlignment = Alignment.CenterVertically) {
            Box(Modifier.background(Color.White.copy(alpha = .7f), RoundedCornerShape(17.dp)).padding(3.dp)) {
                TokenLogo(coin.id, 49.dp, coin.image, coin.symbol)
            }
            Column(Modifier.weight(1f)) {
                if (tag != null) Text(tag, color = paper, style = MaterialTheme.typography.labelMedium, fontWeight = FontWeight.Bold)
                Text(coin.symbol, color = paper, fontFamily = DisplayFace, fontWeight = FontWeight.Bold,
                    fontSize = 33.sp, lineHeight = 34.sp, letterSpacing = (-.3).sp)
                Text(coin.name, color = paper.copy(alpha = .85f), style = MaterialTheme.typography.bodyMedium)
                if (cap != null) Text(dollars(cap), color = paper, fontFamily = FontFamily.Monospace,
                    fontSize = 13.sp, fontWeight = FontWeight.Bold)
            }
            if (cap == null) {
                Box(Modifier.size(32.dp).border(1.dp, paper.copy(alpha = .42f), CircleShape), contentAlignment = Alignment.Center) {
                    CapIcon(CapGlyph.Arrow, Modifier.size(16.dp), paper)
                }
            }
        }
    }
}
