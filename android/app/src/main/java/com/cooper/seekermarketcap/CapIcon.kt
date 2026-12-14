package com.cooper.seekermarketcap

import androidx.compose.foundation.layout.size
import androidx.compose.material3.Icon
import androidx.compose.runtime.Composable
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.res.painterResource
import androidx.compose.ui.unit.dp

// Native vectors adapted from Lucide 0.468.0. See assets/licenses/Lucide.txt.
internal enum class CapGlyph(val drawable: Int) {
    Arena(R.drawable.glyph_arena),
    Trophy(R.drawable.glyph_trophy),
    User(R.drawable.glyph_user),
    Wallet(R.drawable.glyph_wallet),
    Flame(R.drawable.glyph_flame),
    Target(R.drawable.glyph_target),
    Medal(R.drawable.glyph_medal),
    Bolt(R.drawable.glyph_bolt),
    Calendar(R.drawable.glyph_calendar),
    Edit(R.drawable.glyph_edit),
    Chevron(R.drawable.glyph_chevron),
    Arrow(R.drawable.glyph_arrow),
    Check(R.drawable.glyph_check),
    Close(R.drawable.glyph_close),
    History(R.drawable.glyph_history),
    Layers(R.drawable.glyph_layers),
    Settings(R.drawable.glyph_settings),
    Help(R.drawable.glyph_help),
    Users(R.drawable.glyph_users),
    Bell(R.drawable.glyph_bell),
    Share(R.drawable.glyph_share),
    Lock(R.drawable.glyph_lock),
    Undo(R.drawable.glyph_undo)
}

@Composable internal fun CapIcon(glyph: CapGlyph, modifier: Modifier = Modifier.size(24.dp), tint: Color = Ink.onMatSoft) {
    Icon(painterResource(glyph.drawable), contentDescription = null, modifier = modifier, tint = tint)
}
