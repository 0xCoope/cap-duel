package com.cooper.seekermarketcap

import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.lazy.rememberLazyListState
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp

@Composable private fun StandingLine(row: Standing, me: Boolean, enabled: Boolean, onOpen: () -> Unit) {
    Row(Modifier.fillMaxWidth().clip(RoundedCornerShape(14.dp)).background(if (me) Ink.surface else Ink.bg)
        .clickable(enabled = enabled, role = Role.Button, onClick = onOpen).heightIn(min = 56.dp)
        .padding(horizontal = 12.dp, vertical = 8.dp), verticalAlignment = Alignment.CenterVertically,
        horizontalArrangement = Arrangement.spacedBy(8.dp)) {
        Text(row.rank?.let { "#" + it } ?: "—", color = if (me) Ink.lime else Ink.soft, fontWeight = FontWeight.SemiBold)
        Column(Modifier.weight(1f)) {
            val title = row.displayName?.let(::nameLabel) ?: if (me) "You" else shortWallet(row.address)
            Text(title, color = Ink.text, fontWeight = FontWeight.SemiBold, maxLines = 1, overflow = TextOverflow.Ellipsis)
            if (row.displayName != null || me) BodyText(
                listOfNotNull("You".takeIf { me && row.displayName != null }, shortWallet(row.address),
                    "Unranked".takeIf { me && row.rank == null }).joinToString(" · ")
            )
        }
        Text(if (row.points == 1) "1 pt" else "${row.points} pts", color = Ink.text)
    }
}
@Composable internal fun BoardScreen(controller: GameSession, modifier: Modifier = Modifier) {
    val board = controller.standings
    Column(modifier.fillMaxWidth().padding(horizontal = 20.dp), verticalArrangement = Arrangement.spacedBy(12.dp)) {
        BrandBar()
        Title("Leaderboard")
        Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
            FilterChip(controller.weekly, { controller.board(true) }, { Text("This week") }, enabled = !controller.busy)
            FilterChip(!controller.weekly, { controller.board(false) }, { Text("All time") }, enabled = !controller.busy)
        }
        if (board != null) {
            StandingLine(board.own, true, !controller.busy) { controller.profile(controller.address) }
            SectionLabel(if (controller.weekly) "Points since Monday at 00:00 UTC" else "Points from all completed games")
            key(controller.weekly) {
                LazyColumn(state = rememberLazyListState(), contentPadding = PaddingValues(bottom = 16.dp),
                    verticalArrangement = Arrangement.spacedBy(2.dp)) {
                    if (board.rows.isEmpty()) item { BodyText("Finish a game to join the leaderboard.") }
                    items(board.rows, key = { it.address }) { row ->
                        StandingLine(row, false, !controller.busy) { controller.profile(row.address) }
                    }
                    if (board.next != null) item { SecondaryAction("Show more", !controller.busy, controller::moreRankings) }
                }
            }
        }
    }
}

private fun nameLabel(value: String) = if (value.endsWith(".skr")) value else "@$value"

@Composable private fun EditDisplayName(controller: GameSession, player: Player) {
    var draft by rememberSaveable(player.address) { mutableStateOf(player.displayName.orEmpty()) }
    AlertDialog(
        onDismissRequest = { controller.editName(false) },
        title = { Text("Edit display name") },
        text = {
            Column(verticalArrangement = Arrangement.spacedBy(10.dp)) {
                OutlinedTextField(
                    value = draft, onValueChange = { draft = it }, singleLine = true,
                    enabled = !controller.busy, label = { Text("Display name") },
                    placeholder = { Text("Nickname or name.skr") }, isError = controller.nameError != null
                )
                Text(controller.nameError ?: "Pick a nickname or enter a .skr domain owned by this wallet. Leave blank to display your wallet address.",
                    color = if (controller.nameError == null) Ink.soft else Ink.red, style = MaterialTheme.typography.bodySmall)
            }
        },
        confirmButton = {
            TextButton(onClick = { controller.saveName(draft) }, enabled = !controller.busy) {
                Text(if (controller.busy) "Saving…" else "Save")
            }
        },
        dismissButton = { TextButton({ controller.editName(false) }, enabled = !controller.busy) { Text("Cancel") } }
    )
}

@Composable internal fun ProfileScreen(controller: GameSession, logout: () -> Unit, modifier: Modifier = Modifier) {
    val player = controller.player
    val own = player?.address == controller.address
    val history = controller.history
    if (own && player != null && controller.editingName) EditDisplayName(controller, player)
    LazyColumn(modifier.fillMaxWidth(), contentPadding = PaddingValues(start = 20.dp, end = 20.dp, bottom = 24.dp),
        verticalArrangement = Arrangement.spacedBy(12.dp)) {
        item { BrandBar() }
        item { Title(if (own || player == null) "Profile" else "Player profile") }
        if (player != null) {
            item {
                player.displayName?.let {
                    Text(nameLabel(it), color = Ink.lime, fontSize = 21.sp, fontWeight = FontWeight.SemiBold)
                }
                SectionLabel(shortWallet(player.address))
                if (own) TextButton({ controller.editName(true) }, enabled = !controller.busy) { Text("Edit display name") }
            }
            item {
                Plate {
                    Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.spacedBy(6.dp)) {
                        Stat("streak (days)", player.streak.toString(), Modifier.weight(1f))
                        Stat("best streak (days)", player.best.toString(), Modifier.weight(1f))
                    }
                    HorizontalDivider(color = Ink.line)
                    Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.spacedBy(6.dp)) {
                        Stat("games", player.games.toString(), Modifier.weight(1f))
                        Stat("accuracy", player.accuracy?.let(::percent) ?: "—", Modifier.weight(1.2f))
                        Stat("perfect games", player.perfect.toString(), Modifier.weight(1f))
                    }
                }
            }
            if (own && controller.home?.active != null) item { PrimaryAction("Resume game", !controller.busy, controller::play) }
            item { Text("Game history", color = Ink.text, fontSize = 21.sp, fontWeight = FontWeight.Bold) }
            if (history != null && history.games.isEmpty()) item { BodyText("No games yet.") }
            items(history?.games.orEmpty(), key = { it.id }) { entry ->
                Row(Modifier.fillMaxWidth().clip(RoundedCornerShape(15.dp)).background(Ink.surface)
                    .clickable(enabled = !controller.busy && (entry.canReview || (!entry.finished && own)), role = Role.Button) {
                        if (entry.finished) controller.openReview(entry.id) else controller.play()
                    }.padding(14.dp), verticalAlignment = Alignment.CenterVertically) {
                    Column(Modifier.weight(1f)) {
                        Text(if (entry.finished) whenText(entry.whenPlayed) else "In progress", color = Ink.text, fontWeight = FontWeight.Medium)
                        Text(if (!entry.finished) "${entry.answered} of 5 answered" else if (entry.canReview) "Game review" else "Finish a game today to unlock this review",
                            color = Ink.soft, style = MaterialTheme.typography.labelMedium)
                    }
                    Text(if (entry.finished) entry.score.toString() + " / 5" else "→", color = Ink.lime, fontWeight = FontWeight.Bold)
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
        SectionLabel("Score " + review.score + " / 5")
        FilterChip(errorsOnly, { errorsOnly = !errorsOnly }, { Text("Mistakes only") })
        val picks = review.answers.filter { !errorsOnly || !it.correct }
        if (picks.isEmpty()) BodyText("All five picks were correct.")
        picks.forEach { a ->
            Plate {
                Text("Question " + a.index + if (a.correct) "  ·  ✓ Correct" else "  ·  × Incorrect",
                    color = if (a.correct) Ink.lime else Ink.red, fontWeight = FontWeight.Bold)
                listOf(a.pair.left to a.leftCap, a.pair.right to a.rightCap).forEach { (coin, cap) ->
                    Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(10.dp)) {
                        TokenLogo(coin.id, 30.dp, coin.image, coin.symbol)
                        Column {
                            Text(coin.symbol + "  " + dollars(cap), color = Ink.text, fontWeight = FontWeight.Medium)
                            val selectedLabel = if (review.address == controller.address) "your pick" else "player’s pick"
                            val labels = listOfNotNull(selectedLabel.takeIf { a.selected == coin.id }, "correct answer".takeIf { a.winner == coin.id })
                            if (labels.isNotEmpty()) BodyText(labels.joinToString(" · "))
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
