package com.cooper.seekermarketcap

import androidx.compose.foundation.Image
import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.runtime.Composable
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.layout.ContentScale
import androidx.compose.ui.res.painterResource
import androidx.compose.ui.unit.Dp

// Listings can share a ticker. Resolve the same stable CoinGecko ID used by the game.
@Composable
internal fun TokenLogo(id: String, size: Dp) {
    val artwork = when (id) {
        "bonk" -> R.drawable.token_bonk
        "cat-in-a-dogs-world" -> R.drawable.token_cat_in_a_dogs_world
        "dogwifcoin" -> R.drawable.token_dogwifcoin
        "drift-protocol" -> R.drawable.token_drift_protocol
        "fartcoin" -> R.drawable.token_fartcoin
        "grass" -> R.drawable.token_grass
        "helium" -> R.drawable.token_helium
        "helium-iot" -> R.drawable.token_helium_iot
        "helium-mobile" -> R.drawable.token_helium_mobile
        "jito-governance-token" -> R.drawable.token_jito_governance_token
        "jito-staked-sol" -> R.drawable.token_jito_staked_sol
        "jupiter-exchange-solana" -> R.drawable.token_jupiter_exchange_solana
        "jupiter-staked-sol" -> R.drawable.token_jupiter_staked_sol
        "kamino" -> R.drawable.token_kamino
        "magic-eden" -> R.drawable.token_magic_eden
        "marinade" -> R.drawable.token_marinade
        "metaplex" -> R.drawable.token_metaplex
        "msol", "marinade-staked-sol" -> R.drawable.token_msol
        "official-trump" -> R.drawable.token_official_trump
        "orca" -> R.drawable.token_orca
        "popcat" -> R.drawable.token_popcat
        "pudgy-penguins" -> R.drawable.token_pudgy_penguins
        "pyth-network" -> R.drawable.token_pyth_network
        "raydium" -> R.drawable.token_raydium
        "render-token" -> R.drawable.token_render_token
        "sanctum-2" -> R.drawable.token_sanctum_2
        "solana" -> R.drawable.token_solana
        "tensor" -> R.drawable.token_tensor
        "wormhole" -> R.drawable.token_wormhole
        else -> return
    }
    // Nearby text already names the token, including for screen readers.
    Box(Modifier.size(size).clip(RoundedCornerShape(24)).background(Color(0xFFF5F4EF))) {
        Image(
            painter = painterResource(artwork),
            contentDescription = null,
            modifier = Modifier.fillMaxSize(),
            contentScale = ContentScale.Fit,
        )
    }
}
