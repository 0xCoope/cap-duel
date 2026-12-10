package com.cooper.seekermarketcap

import androidx.compose.foundation.Canvas
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.lazy.rememberLazyListState
import androidx.compose.foundation.selection.selectable
import androidx.compose.foundation.selection.selectableGroup
import androidx.compose.foundation.selection.toggleable
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.geometry.Size
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp

private fun nameLabel(value: String) = if (value.endsWith(".skr")) value else "@$value"

@Composable private fun WalletAvatar(address: String, size: Int = 52) {
    val hash = address.hashCode()
    val tint = listOf(Ink.mat, Ink.redInk, Ink.ink, Ink.matDeep)[(hash ushr 24) % 4]
    Box(Modifier.size(size.dp).clip(RoundedCornerShape((size / 4).dp)).background(Ink.paperShade)
        .border(1.dp, Ink.foil, RoundedCornerShape((size / 4).dp)), contentAlignment = Alignment.Center) {
        Canvas(Modifier.size((size * .6f).dp)) {
            val cell = this.size.minDimension / 5
            for (x in 0..4) for (y in 0..4) {
                val index = y * 3 + minOf(x, 4 - x)
                if ((x == 2 && y == 2) || (hash ushr index) and 1 == 1) drawRect(tint, Offset(x * cell, y * cell), Size(cell, cell))
            }
        }
    }
}

@Composable private fun StandingLine(row: Standing, me: Boolean, enabled: Boolean, onOpen: () -> Unit) {
    val shape = RoundedCornerShape(14.dp)
    Row(Modifier.fillMaxWidth().paper(shape, if (me) 8.dp else 4.dp, if (me) Ink.signal else Ink.foil)
        .clickable(enabled = enabled, role = Role.Button, onClick = onOpen).heightIn(min = 62.dp)
        .padding(horizontal = 12.dp, vertical = 8.dp), verticalAlignment = Alignment.CenterVertically,
        horizontalArrangement = Arrangement.spacedBy(11.dp)) {
        val podium = row.rank != null && row.rank <= 3
        Box(Modifier.widthIn(min = 42.dp).heightIn(min = 36.dp).clip(RoundedCornerShape(8.dp))
            .background(if (podium) Ink.signal else Ink.paperShade).padding(horizontal = 5.dp), contentAlignment = Alignment.Center) {
            Text(row.rank?.let { "#$it" } ?: "—", style = cardStyle.copy(fontSize = 20.sp, lineHeight = 22.sp), color = Ink.ink)
        }
        WalletAvatar(row.address, 34)
        Column(Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(2.dp)) {
            val title = row.displayName?.let(::nameLabel) ?: if (me) "You" else shortWallet(row.address)
            Text(title, color = Ink.ink, style = MaterialTheme.typography.titleMedium, maxLines = 1, overflow = TextOverflow.Ellipsis)
            val detail = listOfNotNull("You".takeIf { me && row.displayName != null },
                shortWallet(row.address).takeIf { row.displayName != null || me }, "Unranked".takeIf { me && row.rank == null })
            if (detail.isNotEmpty() || row.genesis) Row(horizontalArrangement = Arrangement.spacedBy(6.dp),
                verticalAlignment = Alignment.CenterVertically) {
                if (row.genesis) GenesisBadge(compact = true)
                if (detail.isNotEmpty()) Text(detail.joinToString(" · "), color = Ink.inkSoft,
                    style = MaterialTheme.typography.labelSmall, maxLines = 1, overflow = TextOverflow.Ellipsis)
            }
        }
        Column(horizontalAlignment = Alignment.End) {
            Text("${row.points}", style = cardStyle.copy(fontSize = 22.sp, lineHeight = 24.sp), color = Ink.ink)
            Text("PTS", style = tagStyle, color = Ink.inkSoft)
        }
    }
}

@Composable private fun PeriodSwitch(controller: GameSession) {
    Row(Modifier.fillMaxWidth().selectableGroup().clip(RoundedCornerShape(14.dp)).background(Ink.matShade)
        .padding(4.dp), horizontalArrangement = Arrangement.spacedBy(4.dp)) {
        Period.entries.forEach { option ->
            val selected = controller.period == option
            Box(Modifier.weight(1f).heightIn(min = 44.dp).clip(RoundedCornerShape(10.dp))
                .background(if (selected) Ink.signal else Color.Transparent)
                .selectable(selected, enabled = !controller.busy, role = Role.Tab) { controller.board(option) },
                contentAlignment = Alignment.Center) {
                Text(option.label, color = if (selected) Ink.ink else Ink.onMat, style = MaterialTheme.typography.labelLarge)
            }
        }
    }
}

@OptIn(androidx.compose.foundation.ExperimentalFoundationApi::class)
@Composable internal fun BoardScreen(controller: GameSession, modifier: Modifier = Modifier) {
    val board = controller.standings
    key(controller.period) {
        LazyColumn(modifier.fillMaxWidth(), contentPadding = PaddingValues(start = 18.dp, end = 18.dp, top = 8.dp, bottom = 18.dp),
            state = rememberLazyListState(), verticalArrangement = Arrangement.spacedBy(10.dp)) {
            item { TopBar() }
            item { Title("Leaderboard") }
            item { PeriodSwitch(controller) }
            item {
                BodyText(when (controller.period) {
                    Period.Day -> "Today’s Daily Duel. Everyone plays the same five duels; resets at 00:00 UTC."
                    Period.Week -> "Points from every game since Monday 00:00 UTC."
                    Period.All -> "Points from every completed game."
                })
            }
            if (board != null) {
                // Pin your own line only while it is not already in the loaded rows.
                if (board.rows.none { it.address == board.own.address }) stickyHeader {
                    Column(Modifier.fillMaxWidth().background(Ink.mat).padding(vertical = 4.dp)) {
                        StandingLine(board.own, true, !controller.busy) { controller.profile(controller.address) }
                    }
                }
                if (board.rows.isEmpty()) item {
                    PaperPanel { BodyText(if (controller.period == Period.Day) "No one has played today’s Daily Duel yet. Be first."
                        else "Finish a game to join the leaderboard.", Ink.inkSoft) }
                }
                items(board.rows, key = { it.address }) { row ->
                    StandingLine(row, row.address == controller.address, !controller.busy) { controller.profile(row.address) }
                }
                if (board.next != null) item { SecondaryAction("Show more", !controller.busy, onClick = controller::moreRankings) }
            }
        }
    }
}

@Composable private fun EditDisplayName(controller: GameSession, player: Player) {
    var draft by rememberSaveable(player.address) { mutableStateOf(player.displayName.orEmpty()) }
    AlertDialog(
        onDismissRequest = { controller.editName(false) }, containerColor = Ink.paper,
        title = { Text("Display name", style = MaterialTheme.typography.headlineMedium, color = Ink.ink) },
        text = {
            Column(verticalArrangement = Arrangement.spacedBy(11.dp)) {
                OutlinedTextField(
                    value = draft, onValueChange = { draft = it }, singleLine = true, modifier = Modifier.fillMaxWidth(),
                    enabled = !controller.busy, label = { Text("Display name") }, shape = RoundedCornerShape(12.dp),
                    placeholder = { Text("Nickname or name.skr") }, isError = controller.nameError != null,
                    colors = OutlinedTextFieldDefaults.colors(focusedBorderColor = Ink.mat, focusedLabelColor = Ink.mat,
                        cursorColor = Ink.mat, focusedTextColor = Ink.ink, unfocusedTextColor = Ink.ink),
                )
                Text(controller.nameError ?: "Use a nickname or a .skr domain you own. Leave it blank to show your wallet address.",
                    color = if (controller.nameError == null) Ink.inkSoft else Ink.redInk, style = MaterialTheme.typography.bodySmall)
            }
        },
        confirmButton = {
            Button(onClick = { controller.saveName(draft) }, enabled = !controller.busy,
                colors = ButtonDefaults.buttonColors(containerColor = Ink.mat, contentColor = Ink.onMat)) {
                Text(if (controller.busy) "Saving…" else "Save")
            }
        },
        dismissButton = { TextButton({ controller.editName(false) }, enabled = !controller.busy) { Text("Cancel", color = Ink.ink) } }
    )
}

@Composable private fun HistoryLine(entry: GameEntry, own: Boolean, busy: Boolean, open: () -> Unit) {
    val openable = entry.canReview || (!entry.finished && own)
    Row(Modifier.fillMaxWidth().paper(RoundedCornerShape(14.dp), 4.dp)
        .clickable(enabled = !busy && openable, role = Role.Button, onClick = open).heightIn(min = 60.dp)
        .padding(horizontal = 13.dp, vertical = 9.dp), horizontalArrangement = Arrangement.spacedBy(10.dp),
        verticalAlignment = Alignment.CenterVertically) {
        Column(Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(3.dp)) {
            Row(horizontalArrangement = Arrangement.spacedBy(6.dp), verticalAlignment = Alignment.CenterVertically) {
                if (entry.mode == "daily") Tag("Daily")
                Text(if (entry.finished) whenText(entry.whenPlayed) else "In progress", color = Ink.ink,
                    style = MaterialTheme.typography.titleMedium, maxLines = 1)
            }
            val detail = when {
                !entry.finished -> "${entry.answered} of 5 played"
                entry.canReview -> "${entry.points} points · open the review"
                else -> "${entry.points} points · finish a game today to unlock the review"
            }
            Text(detail, color = Ink.inkSoft, style = MaterialTheme.typography.labelSmall)
        }
        if (entry.finished) Text("${entry.score}/5", style = cardStyle.copy(fontSize = 22.sp), color = Ink.ink)
        if (openable) CapIcon(CapGlyph.Chevron, Modifier.size(15.dp), Ink.inkSoft)
    }
}

@Composable private fun SettingSwitch(label: String, detail: String, checked: Boolean, onChange: (Boolean) -> Unit) {
    Row(Modifier.fillMaxWidth().heightIn(min = 56.dp)
        .toggleable(checked, role = Role.Switch, onValueChange = onChange), verticalAlignment = Alignment.CenterVertically,
        horizontalArrangement = Arrangement.spacedBy(12.dp)) {
        Column(Modifier.weight(1f)) {
            Text(label, style = MaterialTheme.typography.titleMedium, color = Ink.ink)
            Text(detail, style = MaterialTheme.typography.bodySmall, color = Ink.inkSoft)
        }
        Switch(checked, onCheckedChange = null, colors = SwitchDefaults.colors(
            checkedThumbColor = Ink.signal, checkedTrackColor = Ink.mat, checkedBorderColor = Ink.mat,
            uncheckedThumbColor = Ink.inkSoft, uncheckedTrackColor = Ink.paperShade, uncheckedBorderColor = Ink.inkSoft))
    }
}

@Composable private fun ReminderSettings() {
    val context = androidx.compose.ui.platform.LocalContext.current
    val reminders = remember { Reminders(context.applicationContext) }
    var refused by remember { mutableStateOf(false) }
    val ask = androidx.activity.compose.rememberLauncherForActivityResult(
        androidx.activity.result.contract.ActivityResultContracts.RequestPermission()) { granted ->
        refused = !granted
        if (granted) reminders.set(true)
    }
    PaperPanel {
        SettingSwitch("Daily reminder", "One notification a day, only if you haven’t played the Daily Duel yet",
            reminders.enabled && reminders.allowed) { on ->
            refused = false
            if (on && !reminders.allowed && android.os.Build.VERSION.SDK_INT >= 33) {
                ask.launch(android.Manifest.permission.POST_NOTIFICATIONS)
            } else reminders.set(on)
        }
        if (refused) Text("Notifications are off for Cap Duel. Turn them on in Android settings to get the reminder.",
            style = MaterialTheme.typography.bodySmall, color = Ink.redInk)
        if (reminders.enabled && reminders.allowed) {
            Row(Modifier.fillMaxWidth().selectableGroup(), horizontalArrangement = Arrangement.spacedBy(6.dp)) {
                listOf(9, 13, 19, 21).forEach { hour ->
                    val selected = reminders.hour == hour
                    Box(Modifier.weight(1f).heightIn(min = 44.dp).clip(RoundedCornerShape(10.dp))
                        .background(if (selected) Ink.mat else Ink.paperShade)
                        .selectable(selected, role = Role.RadioButton) { reminders.at(hour) },
                        contentAlignment = Alignment.Center) {
                        Text("%02d:00".format(hour), style = MaterialTheme.typography.labelLarge,
                            color = if (selected) Ink.onMat else Ink.ink)
                    }
                }
            }
        }
    }
}

@Composable internal fun ProfileScreen(controller: GameSession, logout: () -> Unit, howTo: () -> Unit, modifier: Modifier = Modifier) {
    val player = controller.player
    val own = player?.address == controller.address
    val history = controller.history
    val feel = LocalFeel.current
    if (own && controller.editingName) EditDisplayName(controller, player)
    LazyColumn(modifier.fillMaxWidth(), contentPadding = PaddingValues(start = 18.dp, end = 18.dp, top = 8.dp, bottom = 18.dp),
        verticalArrangement = Arrangement.spacedBy(12.dp)) {
        item { TopBar() }
        item { Title(if (own || player == null) "Profile" else "Player") }
        if (player != null) {
            item {
                PaperPanel {
                    Row(horizontalArrangement = Arrangement.spacedBy(12.dp), verticalAlignment = Alignment.CenterVertically) {
                        WalletAvatar(player.address)
                        Column(Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(3.dp)) {
                            Text(player.displayName?.let(::nameLabel) ?: shortWallet(player.address), color = Ink.ink,
                                style = MaterialTheme.typography.headlineSmall, maxLines = 2, overflow = TextOverflow.Ellipsis)
                            if (player.displayName != null) Text(shortWallet(player.address), color = Ink.inkSoft,
                                style = MaterialTheme.typography.labelMedium)
                            if (player.genesis) GenesisBadge()
                        }
                    }
                    if (own) TextAction("Edit display name", !controller.busy, Ink.mat) { controller.editName(true) }
                    HorizontalDivider(color = Ink.foil)
                    Row(Modifier.fillMaxWidth()) {
                        Stat("day streak", player.streak.toString(), Modifier.weight(1f))
                        Stat("best streak", player.best.toString(), Modifier.weight(1f))
                        Stat("points", player.points.toString(), Modifier.weight(1f))
                    }
                    Row(Modifier.fillMaxWidth()) {
                        Stat("games", player.games.toString(), Modifier.weight(1f))
                        Stat("accuracy", player.accuracy?.let(::percent) ?: "—", Modifier.weight(1f))
                        Stat("perfect", player.perfect.toString(), Modifier.weight(1f))
                    }
                }
            }
            if (own && controller.home?.active != null) item { PrimaryAction("Resume game", !controller.busy, onClick = { controller.play() }) }
            if (own && feel != null) item {
                PaperPanel {
                    Text("Feel", style = MaterialTheme.typography.titleLarge, color = Ink.ink)
                    SettingSwitch("Sound effects", "Card taps, the last three seconds, wins and misses", feel.soundOn, feel::setSound)
                    SettingSwitch("Vibration", "A short buzz when you play a card and on the reveal", feel.hapticsOn, feel::setHaptics)
                }
            }
            if (own) item { ReminderSettings() }
            item { Text("Games", style = MaterialTheme.typography.headlineSmall, color = Ink.onMat) }
            if (history != null && history.games.isEmpty()) item {
                PaperPanel { BodyText(if (own) "Your finished games will show up here." else "No games yet.", Ink.inkSoft) }
            }
            items(history?.games.orEmpty(), key = { it.id }) { entry ->
                HistoryLine(entry, own, controller.busy) {
                    if (entry.finished) controller.openReview(entry.id) else controller.play()
                }
            }
            if (history?.next != null) item { SecondaryAction("More games", !controller.busy, onClick = controller::moreHistory) }
            if (own) item {
                Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                    TextAction("How to play", onClick = howTo)
                    TextAction("Sign out", !controller.busy, onClick = logout)
                }
            }
        }
    }
}

@Composable internal fun ReviewScreen(controller: GameSession) {
    val review = controller.review
    var errorsOnly by rememberSaveable { mutableStateOf(false) }
    TopBar()
    Title("Game review")
    if (review != null) {
        Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.SpaceBetween, verticalAlignment = Alignment.CenterVertically) {
            Text("${review.score}/5 · ${review.points} pts", color = Ink.onMat, style = MaterialTheme.typography.headlineSmall)
            FilterChip(errorsOnly, { errorsOnly = !errorsOnly }, { Text("Misses only") },
                colors = FilterChipDefaults.filterChipColors(containerColor = Ink.matShade, labelColor = Ink.onMat,
                    selectedContainerColor = Ink.signal, selectedLabelColor = Ink.ink),
                border = FilterChipDefaults.filterChipBorder(true, errorsOnly, borderColor = Ink.onMatSoft))
        }
        val picks = review.answers.filter { !errorsOnly || !it.correct }
        if (picks.isEmpty()) BodyText("All five picks were right.")
        val whose = if (review.address == controller.address) "Your pick" else "Their pick"
        picks.forEach { a ->
            PaperPanel(edge = if (a.correct) Ink.foil else Ink.red) {
                Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                    Text("Round ${a.index}", style = MaterialTheme.typography.titleMedium, color = Ink.ink)
                    Spacer(Modifier.weight(1f))
                    Tag(when { a.correct -> "+${a.points}"; a.selected == null -> "Time’s up"; else -> "Miss" },
                        if (a.correct) Ink.signal else Ink.red, if (a.correct) Ink.ink else Ink.onMat)
                }
                listOf(a.pair.left to a.leftCap, a.pair.right to a.rightCap).forEach { (coin, cap) ->
                    Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(10.dp)) {
                        TokenLogo(coin.id, 34.dp, coin.image, coin.symbol, CircleShape)
                        Column(Modifier.weight(1f)) {
                            Text(coin.symbol, style = cardStyle.copy(fontSize = 18.sp), color = Ink.ink)
                            val labels = listOfNotNull(whose.takeIf { a.selected == coin.id }, "Bigger".takeIf { a.winner == coin.id })
                            if (labels.isNotEmpty()) Text(labels.joinToString(" · "), color = Ink.inkSoft,
                                style = MaterialTheme.typography.labelSmall)
                        }
                        Text(compactDollars(cap), style = cardStyle.copy(fontSize = 18.sp), color = Ink.ink)
                    }
                }
                BodyText(marketCapComparison(a), Ink.inkSoft)
            }
        }
        SourceLine(review.snapshot)
    }
    SecondaryAction("Back", !controller.busy, onClick = controller::back)
}
