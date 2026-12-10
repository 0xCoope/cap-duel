package com.cooper.seekermarketcap

import androidx.compose.foundation.Image
import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.remember
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.layout.ContentScale
import androidx.compose.ui.res.painterResource
import androidx.compose.ui.semantics.clearAndSetSemantics
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.sp
import coil.compose.SubcomposeAsyncImage
import java.net.URI

private fun listingArtwork(url: String?): String? {
    val uri = url?.let { runCatching { URI(it) }.getOrNull() } ?: return null
    val isImageHost = uri.host == "coin-images.coingecko.com" || uri.host == "assets.coingecko.com"
    return url.takeIf {
        uri.scheme == "https" && isImageHost && uri.rawUserInfo == null && uri.port == -1 &&
            uri.path.startsWith("/coins/images/") && uri.normalize().path == uri.path
    }
}

@Composable
internal fun TokenLogo(id: String, size: Dp, imageUrl: String? = null, symbol: String = id,
    shape: androidx.compose.ui.graphics.Shape = RoundedCornerShape(24)) {
    val artwork = bundledTokenArtwork(id)
    val source = remember(imageUrl) { listingArtwork(imageUrl) }
    // Card text names the token. Keep its decorative image out of the accessibility tree.
    Box(Modifier.size(size).clip(shape).background(Color.White)
        .clearAndSetSemantics {}, contentAlignment = Alignment.Center) {
        if (artwork != null) {
            Image(painterResource(artwork), contentDescription = null,
                modifier = Modifier.fillMaxSize(), contentScale = ContentScale.Fit)
        } else if (source != null) {
            SubcomposeAsyncImage(
                model = source, contentDescription = null, modifier = Modifier.fillMaxSize(),
                contentScale = ContentScale.Fit,
                loading = { TokenInitials(symbol, size) }, error = { TokenInitials(symbol, size) },
            )
        } else {
            TokenInitials(symbol, size)
        }
    }
}

@Composable
private fun TokenInitials(symbol: String, size: Dp) {
    Box(Modifier.fillMaxSize(), contentAlignment = Alignment.Center) {
        Text(symbol.take(2).uppercase(), color = Ink.ink, fontWeight = FontWeight.Bold,
            fontSize = (size.value * 0.34f).sp, maxLines = 1)
    }
}
