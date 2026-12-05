package com.cooper.seekermarketcap

import androidx.activity.compose.BackHandler
import androidx.compose.foundation.Canvas
import androidx.compose.foundation.background
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.geometry.Size
import androidx.compose.ui.graphics.Path
import androidx.compose.ui.graphics.drawscope.Stroke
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
    MaterialTheme(colorScheme = gameColors) {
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
}

@Composable private fun GameShell(c: GameSession, logout: () -> Unit) {
    BackHandler(enabled = c.view != View.Home) { c.back() }
    Column(Modifier.fillMaxSize().safeDrawingPadding()) {
        Spacer(Modifier.height(12.dp))
        if (c.busy) LinearProgressIndicator(modifier = Modifier.fillMaxWidth().height(3.dp), color = Ink.lime, trackColor = Ink.bg)
        else Spacer(Modifier.height(3.dp))
        c.issue?.let { problem ->
            Column(Modifier.fillMaxWidth().padding(horizontal = 18.dp, vertical = 8.dp).semantics { liveRegion = LiveRegionMode.Polite }) {
                Text(problem, color = Ink.red, style = MaterialTheme.typography.bodyMedium)
                TextButton(c::retry) { Text("Try again") }
            }
        }
        Box(Modifier.weight(1f).fillMaxWidth()) {
            when(c.view) {
                View.Board -> BoardScreen(c, Modifier.fillMaxSize())
                View.Profile -> ProfileScreen(c, logout, Modifier.fillMaxSize())
                View.Home -> ScrollPage { HomeScreen(c) }
                View.Play -> key(c.game?.id, c.game?.index, c.game?.phase) { ScrollPage { PlayScreen(c) } }
                View.Review -> ScrollPage { ReviewScreen(c) }
            }
        }
        HorizontalDivider(color = Ink.line)
        NavigationBar(containerColor = Ink.bg, windowInsets = WindowInsets(0,0,0,0)) {
            listOf(View.Home to "Play", View.Board to "Leaderboard", View.Profile to "Profile").forEach { (tab, label) ->
                val selected = when(tab) {
                    View.Home -> c.view == View.Home || c.view == View.Play
                    View.Profile -> (c.view == View.Profile && (c.player == null || c.player?.address == c.address))
                    else -> tab == c.view
                }
                NavigationBarItem(selected, {
                    when(tab) { View.Home -> c.goHome(); View.Board -> c.board(); View.Profile -> c.profile(c.address); else -> Unit }
                }, icon = { TabIcon(tab, selected) }, enabled = !c.busy, label = { Text(label) },
                    colors = NavigationBarItemDefaults.colors(selectedTextColor = Ink.lime, unselectedTextColor = Ink.soft,
                        indicatorColor = Ink.surface, selectedIconColor = Ink.lime, unselectedIconColor = Ink.soft))
            }
        }
    }
}
@Composable private fun ScrollPage(modifier: Modifier = Modifier, content: @Composable ColumnScope.() -> Unit) {
    Column(modifier.fillMaxSize().verticalScroll(rememberScrollState())
        .padding(start = 22.dp, end = 22.dp, top = 9.dp, bottom = 24.dp),
        verticalArrangement = Arrangement.spacedBy(15.dp), content = content)
}
@Composable private fun TabIcon(tab: View, selected: Boolean) {
    val ink = if (selected) Ink.lime else Ink.soft
    Canvas(Modifier.size(23.dp)) {
        val u = size.width / 24f
        when(tab) {
            View.Home -> {
                val p = Path().apply { moveTo(5*u,5*u); lineTo(13*u,5*u); lineTo(20*u,12*u); lineTo(13*u,19*u); lineTo(5*u,19*u); close() }
                drawPath(p, ink, style = Stroke(1.7f*u))
                drawCircle(ink, 1.6f*u, Offset(9*u,12*u))
            }
            View.Board -> listOf(9,15,12).forEachIndexed { i, h ->
                drawRect(ink, Offset((3+i*6)*u,(20-h)*u), Size(4*u,h*u))
            }
            View.Profile -> {
                drawCircle(ink, 3.5f*u, Offset(12*u,7*u), style = Stroke(1.7f*u))
                drawArc(ink, 180f, 180f, false, Offset(4*u,13*u), Size(16*u,12*u), style = Stroke(1.7f*u))
            }
            else -> Unit
        }
    }
}
