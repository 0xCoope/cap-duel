package com.cooper.seekermarketcap

import android.content.Context
import androidx.activity.compose.BackHandler
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.selection.selectable
import androidx.compose.foundation.selection.selectableGroup
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.draw.drawBehind
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.semantics.LiveRegionMode
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.liveRegion
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.unit.dp
import androidx.lifecycle.Lifecycle
import androidx.lifecycle.LifecycleEventObserver
import androidx.lifecycle.compose.LocalLifecycleOwner
import kotlinx.coroutines.flow.first

/** The play mat: graphite, lit from the middle, darker toward the edges. */
internal fun Modifier.mat() = drawBehind {
    drawRect(Brush.radialGradient(listOf(Ink.mat, Ink.matDeep),
        center = Offset(size.width / 2, size.height * .38f), radius = size.maxDimension * .72f))
}

@Composable fun MarketGameApp() {
    val auth = LocalWalletAuth.current
    val account by auth.state.collectAsState()
    val context = LocalContext.current
    val feel = remember { GameFeel(context.applicationContext) }
    DisposableEffect(feel) { onDispose { feel.release() } }
    val intro = remember { context.getSharedPreferences("cap_duel_intro", Context.MODE_PRIVATE) }
    var showIntro by rememberSaveable { mutableStateOf(!intro.getBoolean("seen", false)) }
    val closeIntro = { intro.edit().putBoolean("seen", true).apply(); showIntro = false }
    CompositionLocalProvider(LocalFeel provides feel) {
        Box(Modifier.fillMaxSize().mat()) {
            val address = account.address
            val token = account.token
            when {
                showIntro -> {
                    BackHandler { closeIntro() }
                    // Signed in, "How to play" goes on from the trial duel to the rules; a newcomer goes to the sign-in screen.
                    Onboarding(rules = address != null && token != null, done = closeIntro)
                }
                // The saved session is read from the Keystore first: the bare mat for that moment, where the
                // sign-in screen used to flash at every launch.
                account.restoring -> Unit
                address == null || token == null ->
                    FillPage(Modifier.safeDrawingPadding()) { Welcome(account, auth::connect) { showIntro = true } }
                else -> key(address, token) {
                    val scope = rememberCoroutineScope()
                    val game = remember { GameSession(MarketApi(token), address, scope, auth::invalidate) }
                    val lifecycle = LocalLifecycleOwner.current.lifecycle
                    DisposableEffect(lifecycle, game) {
                        val observer = LifecycleEventObserver { _, event -> if (event == Lifecycle.Event.ON_RESUME) game.foreground() }
                        lifecycle.addObserver(observer)
                        onDispose { lifecycle.removeObserver(observer) }
                    }
                    LaunchedEffect(game.home) { game.home?.let { PlayerSnapshot.save(context, it) } }
                    // Both alarms are armed again at every launch: a force stop drops them until the next reboot.
                    LaunchedEffect(game) {
                        ChallengeAlerts.schedule(context.applicationContext)
                        Reminders.schedule(context.applicationContext)
                    }
                    // The Seeker ID the wallet shared at sign-in becomes the player's name.
                    val seekerName by auth.seekerName.collectAsState()
                    LaunchedEffect(seekerName, game) {
                        val label = seekerName ?: return@LaunchedEffect
                        game.adoptSeekerName(label)
                        auth.seekerName.value = null
                    }
                    // A challenge link opens its challenge once the first visit has loaded, and never over a
                    // game: a tap on "X challenged you" mid-game used to swap the screen and burn the round, and
                    // then (0.9.5) to cover the result the moment the last duel was answered. Now the challenge
                    // is queued behind the game, whose result offers it; if that can't be done (no network),
                    // it opens once the player has left the game.
                    val link by DeepLinks.challenge.collectAsState()
                    LaunchedEffect(link, game) {
                        val code = link ?: return@LaunchedEffect
                        snapshotFlow { game.busy || game.home == null }.first { !it }
                        if (game.midGame) {
                            if (game.queueBehindGame(code)) { DeepLinks.challenge.value = null; return@LaunchedEffect }
                            snapshotFlow { game.busy || game.view == View.Play }.first { !it }
                        }
                        game.openChallenge(code)
                        DeepLinks.challenge.value = null
                    }
                    GameShell(game, auth::disconnect) { showIntro = true }
                }
            }
        }
    }
}

@Composable private fun GameShell(c: GameSession, logout: () -> Unit, howTo: () -> Unit) {
    BackHandler(enabled = c.view != View.Home) { c.back() }
    Column(Modifier.fillMaxSize()) {
        Column(Modifier.weight(1f).fillMaxWidth()
            .windowInsetsPadding(WindowInsets.safeDrawing.only(WindowInsetsSides.Top + WindowInsetsSides.Horizontal))) {
            if (c.busy) LinearProgressIndicator(modifier = Modifier.fillMaxWidth().height(3.dp), color = Ink.signal, trackColor = Color.Transparent)
            else Spacer(Modifier.height(3.dp))
            c.issue?.let { problem ->
                Row(Modifier.fillMaxWidth().padding(horizontal = 16.dp, vertical = 6.dp)
                    .paper(RoundedCornerShape(12.dp), 4.dp, Ink.red)
                    .padding(start = 14.dp, end = 4.dp, top = 4.dp, bottom = 4.dp)
                    .semantics { liveRegion = LiveRegionMode.Polite },
                    verticalAlignment = Alignment.CenterVertically) {
                    Text(problem, Modifier.weight(1f), color = Ink.ink, style = MaterialTheme.typography.bodyMedium)
                    // Only when there is something to repeat: a refusal ("This challenge has expired") has nothing.
                    if (c.canRetry) TextButton(c::retry, modifier = Modifier.heightIn(min = 48.dp)) { Text("Try again", color = Ink.redInk) }
                }
            }
            Box(Modifier.weight(1f).fillMaxWidth()) {
                when (c.view) {
                    View.Board -> BoardScreen(c, Modifier.fillMaxSize())
                    View.Profile -> ProfileScreen(c, Modifier.fillMaxSize())
                    View.Settings -> ScrollPage { SettingsScreen(c, logout, howTo) }
                    View.Home -> ScrollPage { HomeScreen(c, howTo) }
                    View.Play -> key(c.game?.id, c.game?.index) { PlayScreen(c) }
                    View.Review -> ScrollPage { ReviewScreen(c) }
                    View.Challenge -> ScrollPage { ChallengeScreen(c) }
                    View.Challenges -> ScrollPage { ChallengesScreen(c) }
                }
            }
        }
        // Mid-game the tabs are hidden: switching away during a question used to burn the round.
        if (c.midGame) Spacer(Modifier.fillMaxWidth().background(Ink.matShade)
            .windowInsetsBottomHeight(WindowInsets.safeDrawing))
        else FontCap { GameNavigation(c) }
    }
}

private enum class Destination(val label: String, val glyph: CapGlyph) {
    Play("Play", CapGlyph.Arena), Challenges("Challenges", CapGlyph.Users), Leaderboard("Leaderboard", CapGlyph.Trophy),
    Profile("Profile", CapGlyph.User)
}

@Composable private fun GameNavigation(c: GameSession) {
    val selected = when (c.navigationRoot) {
        View.Board -> Destination.Leaderboard
        View.Challenges -> Destination.Challenges
        View.Profile -> Destination.Profile
        else -> Destination.Play
    }
    Row(Modifier.fillMaxWidth().background(Ink.matShade)
        .windowInsetsPadding(WindowInsets.safeDrawing.only(WindowInsetsSides.Bottom + WindowInsetsSides.Horizontal))
        .selectableGroup().padding(horizontal = 10.dp, vertical = 6.dp),
        horizontalArrangement = Arrangement.spacedBy(4.dp)) {
        Destination.entries.forEach { tab ->
            val active = tab == selected
            Column(Modifier.weight(1f).clip(RoundedCornerShape(14.dp))
                .selectable(selected = active, role = Role.Tab, enabled = !c.busy) {
                    when (tab) {
                        Destination.Play -> c.goHome()
                        Destination.Challenges -> c.challenges()
                        Destination.Leaderboard -> c.board()
                        Destination.Profile -> c.profile(c.address, View.Home)
                    }
                }
                .heightIn(min = 58.dp).padding(vertical = 4.dp),
                verticalArrangement = Arrangement.spacedBy(3.dp, Alignment.CenterVertically),
                horizontalAlignment = Alignment.CenterHorizontally) {
                // Challenges waiting for you, counted on the tab (0.9.4); TalkBack reads the count with the label.
                val waiting = if (tab == Destination.Challenges) c.home?.incoming?.size ?: 0 else 0
                Box {
                    Box(Modifier.clip(RoundedCornerShape(50)).background(if (active) Ink.signal else Color.Transparent)
                        .padding(horizontal = 18.dp, vertical = 4.dp)) {
                        CapIcon(tab.glyph, Modifier.size(22.dp), if (active) Ink.ink else Ink.onMatSoft)
                    }
                    if (waiting > 0) Text(if (waiting > 9) "9+" else "$waiting", color = Ink.onMat, style = tagStyle,
                        textAlign = androidx.compose.ui.text.style.TextAlign.Center,
                        modifier = Modifier.align(Alignment.TopEnd).offset(x = (-6).dp, y = (-3).dp)
                            .defaultMinSize(minWidth = 18.dp).clip(RoundedCornerShape(50)).background(Ink.redInk)
                            .border(1.5.dp, Ink.matShade, RoundedCornerShape(50))
                            .padding(horizontal = 5.dp, vertical = 1.dp)
                            .semantics { contentDescription = "$waiting waiting" })
                }
                Text(tab.label, color = if (active) Ink.onMat else Ink.onMatSoft, style = MaterialTheme.typography.labelMedium)
            }
        }
    }
}
