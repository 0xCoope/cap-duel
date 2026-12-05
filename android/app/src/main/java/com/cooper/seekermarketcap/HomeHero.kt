package com.cooper.seekermarketcap

import androidx.compose.foundation.Image
import androidx.compose.foundation.layout.aspectRatio
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.runtime.Composable
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.layout.ContentScale
import androidx.compose.ui.res.painterResource
import androidx.compose.ui.unit.dp

@Composable
internal fun HomeHero(modifier: Modifier = Modifier) {
    Image(
        painter = painterResource(R.drawable.duel_hero),
        contentDescription = null,
        modifier = modifier.fillMaxWidth().aspectRatio(2.1f).clip(RoundedCornerShape(20.dp)),
        contentScale = ContentScale.Crop,
    )
}
