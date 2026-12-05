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
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp

private fun nameLabel(value: String) = if (value.endsWith(".skr")) value else "@$value"

@Composable private fun WalletAvatar(address: String) {
    val hash = address.hashCode()
    val tint = listOf(Ink.purple, Ink.lime, Ink.peach, Ink.red)[(hash ushr 24) % 4]
    Box(Modifier.size(54.dp).clip(RoundedCornerShape(16.dp)).background(tint.copy(alpha = .15f)), contentAlignment = Alignment.Center) {
        Canvas(Modifier.size(31.dp)) {
            val cell = size.minDimension / 5
            for (x in 0..4) for (y in 0..4) {
                val index = y * 3 + minOf(x, 4 - x)
                if ((x == 2 && y == 2) || (hash ushr index) and 1 == 1) {
                    drawRect(tint, Offset(x * cell, y * cell), Size(cell, cell))
                }
            }
        }
    }
}

@Composable private fun StandingLine(row: Standing, me: Boolean, enabled: Boolean, onOpen: () -> Unit) {
    val shape = RoundedCornerShape(17.dp)
    val accent = if (me) Ink.lime else when (row.rank) {
        1 -> Ink.peach
        2 -> Ink.purple
        else -> Ink.soft
    }
    Row(Modifier.fillMaxWidth().clip(shape).background(if (me) Color(0xFF232920) else Ink.surface)
        .border(1.dp, if (me) Ink.lime.copy(alpha = .35f) else Ink.line.copy(alpha = .55f), shape)
        .clickable(enabled = enabled, role = Role.Button, onClick = onOpen).heightIn(min = 63.dp)
        .padding(horizontal = 14.dp, vertical = 9.dp), verticalAlignment = Alignment.CenterVertically,
        horizontalArrangement = Arrangement.spacedBy(12.dp)) {
        Box(Modifier.widthIn(min = 38.dp).heightIn(min = 36.dp).clip(RoundedCornerShape(10.dp))
            .background(accent.copy(alpha = .11f)).padding(horizontal = 5.dp), contentAlignment = Alignment.Center) {
            Text(row.rank?.let { "#$it" } ?: "—", color = accent, style = MaterialTheme.typography.titleLarge, fontSize = 20.sp)
        }
        Column(Modifier.weight(1f)) {
            val title = row.displayName?.let(::nameLabel) ?: if (me) "You" else shortWallet(row.address)
            Text(title, color = Ink.text, fontWeight = FontWeight.SemiBold, maxLines = 1, overflow = TextOverflow.Ellipsis)
            if (row.displayName != null || me) {
                val detail = listOfNotNull("You".takeIf { me && row.displayName != null }, shortWallet(row.address),
                    "Unranked".takeIf { me && row.rank == null }).joinToString(" · ")
                Text(detail, color = Ink.soft, style = MaterialTheme.typography.labelMedium, maxLines = 2, overflow = TextOverflow.Ellipsis)
            }
        }
        Text(if (row.points == 1) "1 pt" else "${row.points} pts", color = accent, style = MaterialTheme.typography.titleLarge)
    }
}

@Composable private fun PeriodSwitch(controller: GameSession) {
    Row(Modifier.fillMaxWidth().selectableGroup().clip(RoundedCornerShape(14.dp)).background(Ink.surface)
        .padding(3.dp), horizontalArrangement = Arrangement.spacedBy(3.dp)) {
        listOf(true to "This week", false to "All time").forEach { (weekly, label) ->
            val selected = controller.weekly == weekly
            Box(Modifier.weight(1f).heightIn(min = 44.dp).clip(RoundedCornerShape(11.dp))
                .background(if (selected) Ink.purple else Color.Transparent)
                .selectable(selected, enabled = !controller.busy, role = Role.Tab) { controller.board(weekly) },
                contentAlignment = Alignment.Center) {
                Text(label, color = if (selected) Ink.dark else Ink.soft, fontWeight = FontWeight.SemiBold)
            }
        }
    }
}

@OptIn(androidx.compose.foundation.ExperimentalFoundationApi::class)
@Composable internal fun BoardScreen(controller: GameSession, modifier: Modifier = Modifier) {
    val board = controller.standings
    key(controller.weekly) {
        LazyColumn(modifier.fillMaxWidth(), contentPadding = PaddingValues(start = 22.dp, end = 22.dp, top = 9.dp, bottom = 18.dp),
            state = rememberLazyListState(), verticalArrangement = Arrangement.spacedBy(11.dp)) {
            item { BrandBar() }
            item { Title("Leaderboard") }
            item { PeriodSwitch(controller) }
            if (board != null) {
                stickyHeader {
                    Column(Modifier.fillMaxWidth().background(Ink.bg).padding(vertical = 3.dp)) {
                        StandingLine(board.own, true, !controller.busy) { controller.profile(controller.address) }
                    }
                }
                item {
                    Row(Modifier.padding(top = 6.dp), verticalAlignment = Alignment.CenterVertically,
                        horizontalArrangement = Arrangement.spacedBy(7.dp)) {
                        CapIcon(CapGlyph.Calendar, Modifier.size(16.dp), Ink.purple)
                        SectionLabel(if (controller.weekly) "Points since Monday at 00:00 UTC" else "Points from all completed games")
                    }
                }
                if (board.rows.isEmpty()) item { Plate { BodyText("Finish a game to join the leaderboard.") } }
                items(board.rows, key = { it.address }) { row ->
                    StandingLine(row, false, !controller.busy) { controller.profile(row.address) }
                }
                if (board.next != null) item { SecondaryAction("Show more", !controller.busy, controller::moreRankings) }
            }
        }
    }
}

@Composable private fun EditDisplayName(controller: GameSession, player: Player) {
    var draft by rememberSaveable(player.address) { mutableStateOf(player.displayName.orEmpty()) }
    AlertDialog(
        onDismissRequest = { controller.editName(false) }, containerColor = Ink.surface,
        title = { Text("Edit display name", style = MaterialTheme.typography.headlineMedium, color = Ink.text) },
        text = {
            Column(verticalArrangement = Arrangement.spacedBy(11.dp)) {
                OutlinedTextField(
                    value = draft, onValueChange = { draft = it }, singleLine = true, modifier = Modifier.fillMaxWidth(),
                    enabled = !controller.busy, label = { Text("Display name") }, shape = RoundedCornerShape(12.dp),
                    placeholder = { Text("Nickname or name.skr") }, isError = controller.nameError != null
                )
                Text(controller.nameError ?: "Use a nickname or a .skr domain you own. Leave blank to show your wallet address.",
                    color = if (controller.nameError == null) Ink.soft else Ink.red, style = MaterialTheme.typography.bodySmall)
            }
        },
        confirmButton = {
            Button(onClick = { controller.saveName(draft) }, enabled = !controller.busy) {
                Text(if (controller.busy) "Saving…" else "Save")
            }
        },
        dismissButton = { TextButton({ controller.editName(false) }, enabled = !controller.busy) { Text("Cancel", color = Ink.soft) } }
    )
}

@Composable private fun StreakTile(label: String, days: Int, icon: CapGlyph, accent: Color, modifier: Modifier) {
    val shape = RoundedCornerShape(18.dp)
    Column(modifier.clip(shape).background(Ink.surface).border(1.dp, Ink.line.copy(alpha = .65f), shape)
        .padding(13.dp), verticalArrangement = Arrangement.spacedBy(3.dp)) {
        CapIcon(icon, Modifier.size(21.dp), accent)
        Text("$days " + if (days == 1) "day" else "days", color = Ink.text, style = MaterialTheme.typography.headlineSmall)
        Text(label, color = Ink.soft, style = MaterialTheme.typography.labelMedium)
    }
}

@Composable private fun HistoryLine(entry: GameEntry, own: Boolean, busy: Boolean, open: () -> Unit) {
    val shape = RoundedCornerShape(16.dp)
    val openable = entry.canReview || (!entry.finished && own)
    Row(Modifier.fillMaxWidth().clip(shape).background(Ink.surface)
        .clickable(enabled = !busy && openable, role = Role.Button, onClick = open)
        .padding(13.dp), horizontalArrangement = Arrangement.spacedBy(10.dp), verticalAlignment = Alignment.CenterVertically) {
        CapIcon(if (entry.finished) CapGlyph.History else CapGlyph.Arena, Modifier.size(20.dp), Ink.purple)
        Column(Modifier.weight(1f)) {
            Text(if (entry.finished) whenText(entry.whenPlayed) else "In progress", color = Ink.text, fontWeight = FontWeight.Medium)
            val detail = when {
                !entry.finished -> "${entry.answered} of 5 answered"
                entry.canReview -> "Game review"
                else -> "Finish a game today to unlock this review"
            }
            Text(detail, color = Ink.soft, style = MaterialTheme.typography.labelMedium)
        }
        if (entry.finished) Text("${entry.score} / 5", color = Ink.lime, style = MaterialTheme.typography.titleLarge)
        if (openable) CapIcon(CapGlyph.Chevron, Modifier.size(15.dp), Ink.soft)
    }
}

@Composable internal fun ProfileScreen(controller: GameSession, logout: () -> Unit, modifier: Modifier = Modifier) {
    val player = controller.player
    val own = player?.address == controller.address
    val history = controller.history
    if (own && controller.editingName) EditDisplayName(controller, player)
    LazyColumn(modifier.fillMaxWidth(), contentPadding = PaddingValues(start = 22.dp, end = 22.dp, top = 9.dp, bottom = 18.dp),
        verticalArrangement = Arrangement.spacedBy(11.dp)) {
        item { BrandBar() }
        item { Title(if (own || player == null) "Profile" else "Player profile") }
        if (player != null) {
            item {
                Plate {
                    Row(horizontalArrangement = Arrangement.spacedBy(12.dp), verticalAlignment = Alignment.CenterVertically) {
                        WalletAvatar(player.address)
                        Column(Modifier.weight(1f)) {
                            Text(player.displayName?.let(::nameLabel) ?: shortWallet(player.address), color = Ink.text,
                                style = MaterialTheme.typography.titleLarge, maxLines = 2, overflow = TextOverflow.Ellipsis)
                            if (player.displayName != null) Text(shortWallet(player.address), color = Ink.soft,
                                style = MaterialTheme.typography.labelMedium)
                            if (own) TextButton({ controller.editName(true) }, enabled = !controller.busy,
                                contentPadding = PaddingValues(horizontal = 0.dp, vertical = 0.dp), modifier = Modifier.heightIn(min = 42.dp)) {
                                CapIcon(CapGlyph.Edit, Modifier.size(15.dp), Ink.purple)
                                Spacer(Modifier.width(5.dp))
                                Text("Edit display name", color = Ink.purple)
                            }
                        }
                    }
                }
            }
            item {
                Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.spacedBy(9.dp)) {
                    StreakTile("Current streak", player.streak, CapGlyph.Flame, Ink.peach, Modifier.weight(1f))
                    StreakTile("Best streak", player.best, CapGlyph.Medal, Ink.purple, Modifier.weight(1f))
                }
            }
            item {
                Plate {
                    Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.spacedBy(6.dp)) {
                        Stat("Games", player.games.toString(), Modifier.weight(1f))
                        Stat("Accuracy", player.accuracy?.let(::percent) ?: "—", Modifier.weight(1.1f))
                        Stat("Perfect games", player.perfect.toString(), Modifier.weight(1.15f))
                    }
                }
            }
            if (own && controller.home?.active != null) item { PrimaryAction("Resume game", !controller.busy, controller::play) }
            item { Text("Game history", color = Ink.text, style = MaterialTheme.typography.titleLarge) }
            if (history != null && history.games.isEmpty()) item { Plate { BodyText(if (own) "Your completed games will appear here." else "No games yet.") } }
            items(history?.games.orEmpty(), key = { it.id }) { entry ->
                HistoryLine(entry, own, controller.busy) {
                    if (entry.finished) controller.openReview(entry.id) else controller.play()
                }
            }
            if (history?.next != null) item { SecondaryAction("More games", !controller.busy, controller::moreHistory) }
            if (own) item { SecondaryAction("Sign out", !controller.busy, logout) }
        }
    }
}

@Composable internal fun ReviewScreen(controller: GameSession) {
    val review = controller.review
    var errorsOnly by rememberSaveable { mutableStateOf(false) }
    BrandBar()
    Title("Game review")
    if (review != null) {
        Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.SpaceBetween, verticalAlignment = Alignment.CenterVertically) {
            Text("Score ${review.score} / 5", color = Ink.text, style = MaterialTheme.typography.titleLarge)
            FilterChip(errorsOnly, { errorsOnly = !errorsOnly }, { Text("Mistakes only") })
        }
        val picks = review.answers.filter { !errorsOnly || !it.correct }
        if (picks.isEmpty()) BodyText("All five picks were correct.")
        picks.forEach { a ->
            Plate {
                val tint = if (a.correct) Ink.lime else Ink.red
                Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(7.dp)) {
                    Box(Modifier.size(25.dp).clip(CircleShape).background(tint.copy(alpha = .15f)), contentAlignment = Alignment.Center) {
                        CapIcon(if (a.correct) CapGlyph.Check else CapGlyph.Close, Modifier.size(15.dp), tint)
                    }
                    Text("Question ${a.index}", color = Ink.text, fontWeight = FontWeight.Bold)
                    Spacer(Modifier.weight(1f))
                    Text(if (a.correct) "Correct" else "Incorrect", color = tint, style = MaterialTheme.typography.labelLarge)
                }
                HorizontalDivider(color = Ink.line)
                listOf(a.pair.left to a.leftCap, a.pair.right to a.rightCap).forEach { (coin, cap) ->
                    Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(10.dp)) {
                        TokenLogo(coin.id, 32.dp, coin.image, coin.symbol)
                        Column {
                            Text(coin.symbol + "  " + dollars(cap), color = Ink.text, fontWeight = FontWeight.Medium)
                            val selectedLabel = if (review.address == controller.address) "Your pick" else "Player’s pick"
                            val labels = listOfNotNull(selectedLabel.takeIf { a.selected == coin.id }, "Correct answer".takeIf { a.winner == coin.id })
                            if (labels.isNotEmpty()) Text(labels.joinToString(" · "), color = Ink.soft, style = MaterialTheme.typography.labelMedium)
                        }
                    }
                }
                BodyText(marketCapComparison(a))
            }
        }
        SourceLine(review.snapshot)
    }
    SecondaryAction("Back", !controller.busy, controller::back)
}
