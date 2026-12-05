package com.cooper.seekermarketcap

import androidx.activity.compose.BackHandler
import androidx.compose.foundation.border
import androidx.compose.foundation.selection.selectable
import androidx.compose.foundation.selection.selectableGroup
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.background
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.semantics.LiveRegionMode
import androidx.compose.ui.semantics.liveRegion
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.unit.dp
import androidx.lifecycle.Lifecycle
import androidx.lifecycle.LifecycleEventObserver
import androidx.lifecycle.compose.LocalLifecycleOwner

@Composable fun MarketGameApp() {
    val auth = LocalWalletAuth.current
    val account by auth.state.collectAsState()
    Surface(modifier = Modifier.fillMaxSize(), color = Ink.bg) {
        val address = account.address
        val token = account.token
        if (address == null || token == null) {
            ScrollPage(Modifier.safeDrawingPadding()) { Welcome(account, auth::connect) }
        } else key(address, token) {
            val scope = rememberCoroutineScope()
            val game = remember { GameSession(MarketApi(token), address, scope, auth::invalidate) }
            val lifecycle = LocalLifecycleOwner.current.lifecycle
            DisposableEffect(lifecycle, game) {
                val observer = LifecycleEventObserver { _, event -> if (event == Lifecycle.Event.ON_RESUME) game.foreground() }
                lifecycle.addObserver(observer)
                onDispose { lifecycle.removeObserver(observer) }
            }
            GameShell(game, auth::disconnect)
        }
    }
}

@Composable private fun GameShell(c: GameSession, logout: () -> Unit) {
    BackHandler(enabled = c.view != View.Home) { c.back() }
    Column(Modifier.fillMaxSize().safeDrawingPadding()) {
        Spacer(Modifier.height(5.dp))
        if (c.busy) LinearProgressIndicator(modifier = Modifier.fillMaxWidth().height(3.dp), color = Ink.lime, trackColor = Ink.bg)
        else Spacer(Modifier.height(3.dp))
        c.issue?.let { problem ->
            Row(
                Modifier.fillMaxWidth().padding(horizontal = 16.dp, vertical = 6.dp)
                    .background(Ink.red.copy(alpha = 0.10f), RoundedCornerShape(14.dp))
                    .padding(start = 14.dp, end = 4.dp, top = 4.dp, bottom = 4.dp)
                    .semantics { liveRegion = LiveRegionMode.Polite },
                verticalAlignment = Alignment.CenterVertically,
            ) {
                Text(problem, Modifier.weight(1f), color = Ink.text, style = MaterialTheme.typography.bodyMedium)
                TextButton(c::retry) { Text("Try again", color = Ink.red) }
            }
        }
        Box(Modifier.weight(1f).fillMaxWidth()) {
            when(c.view) {
                View.Board -> BoardScreen(c, Modifier.fillMaxSize())
                View.Profile -> ProfileScreen(c, logout, Modifier.fillMaxSize())
                View.Home -> ScrollPage { HomeScreen(c) }
                View.Play -> key(c.game?.id, c.game?.index) { PlayScreen(c) }
                View.Review -> ScrollPage { ReviewScreen(c) }
            }
        }
        GameNavigation(c)
    }
}

private enum class Destination(val label: String, val glyph: CapGlyph) {
    Play("Play", CapGlyph.Arena), Leaderboard("Leaderboard", CapGlyph.Trophy), Profile("Profile", CapGlyph.User)
}

@Composable private fun GameNavigation(c: GameSession) {
    val selected = when (c.navigationRoot) {
        View.Board -> Destination.Leaderboard
        View.Profile -> Destination.Profile
        else -> Destination.Play
    }
    val dockShape = RoundedCornerShape(23.dp)
    Row(
        Modifier.fillMaxWidth().padding(start = 16.dp, end = 16.dp, top = 4.dp, bottom = 6.dp)
            .clip(dockShape).background(Ink.surface).border(1.dp, Ink.line, dockShape)
            .selectableGroup().padding(4.dp),
        horizontalArrangement = Arrangement.spacedBy(4.dp)
    ) {
        Destination.entries.forEach { tab ->
            val active = tab == selected
            val color = if (active) Ink.lime else Ink.soft
            val shape = RoundedCornerShape(19.dp)
            Column(
                Modifier.weight(1f).clip(shape)
                    .background(if (active) Ink.lime.copy(alpha = 0.10f) else Ink.surface)
                    .selectable(selected = active, role = Role.Tab, enabled = !c.busy) {
                        when (tab) {
                            Destination.Play -> c.goHome()
                            Destination.Leaderboard -> c.board()
                            Destination.Profile -> c.profile(c.address, View.Home)
                        }
                    }
                    .heightIn(min = 55.dp).padding(vertical = 5.dp),
                verticalArrangement = Arrangement.spacedBy(2.dp, Alignment.CenterVertically),
                horizontalAlignment = Alignment.CenterHorizontally,
            ) {
                CapIcon(tab.glyph, modifier = Modifier.size(22.dp), tint = color)
                Text(tab.label, color = color, style = MaterialTheme.typography.labelMedium, fontWeight = FontWeight.SemiBold)
            }
        }
    }
}
@Composable internal fun ScrollPage(modifier: Modifier = Modifier, content: @Composable ColumnScope.() -> Unit) {
    Column(modifier.fillMaxSize().verticalScroll(rememberScrollState())
        .padding(start = 22.dp, end = 22.dp, top = 9.dp, bottom = 24.dp),
        verticalArrangement = Arrangement.spacedBy(15.dp), content = content)
}
