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
import androidx.compose.foundation.text.BasicText
import androidx.compose.foundation.text.TextAutoSize
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.geometry.Size
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.semantics.clearAndSetSemantics
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.LiveRegionMode
import androidx.compose.ui.semantics.liveRegion
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp

internal fun nameLabel(value: String) = if (value.endsWith(".skr")) value else "@$value"

/** Avatar plates from the app palette: signal, the two launcher coins, foil, bronze and paper. */
private val avatarFaces = listOf(Ink.signal, Ink.teal, Ink.pink, Ink.foil, Ink.bronze, Ink.paperShade)

/** A 5x5 mirrored identicon printed in ink on a colored plate; both come from the wallet address. */
@Composable internal fun WalletAvatar(address: String, size: Int = 52) {
    val hash = address.hashCode()
    val face = avatarFaces[(hash ushr 25) % avatarFaces.size]
    val shape = RoundedCornerShape((size / 4).dp)
    Box(Modifier.size(size.dp).clip(shape).background(face).border(1.dp, Ink.ink.copy(alpha = .35f), shape),
        contentAlignment = Alignment.Center) {
        Canvas(Modifier.size((size * .6f).dp)) {
            val cell = this.size.minDimension / 5
            for (x in 0..4) for (y in 0..4) {
                val index = y * 3 + minOf(x, 4 - x)
                if ((x == 2 && y == 2) || (hash ushr index) and 1 == 1) drawRect(Ink.ink, Offset(x * cell, y * cell), Size(cell, cell))
            }
        }
    }
}

/** Gold, silver and bronze plates for the top three; everyone else gets plain paper. */
private fun podiumPlate(rank: Int?): Brush? = when (rank) {
    1 -> Brush.linearGradient(listOf(Ink.signal, Color(0xFFFFEC80), Ink.signal))
    2 -> Brush.linearGradient(listOf(Ink.foil, Color.White, Ink.foil))
    3 -> Brush.linearGradient(listOf(Ink.bronze, Color(0xFFF0B988), Ink.bronze))
    else -> null
}

/** The short line under a name: how many games and how accurate, so a board shows skill as well as volume. */
private fun standingStat(row: Standing, period: Period): String? = when {
    row.games <= 0 -> null
    period == Period.Day -> "${row.correct}/5 right"
    period == Period.Endless -> if (row.games == 1) "1 run" else "${row.games} runs"
    period == Period.Memes -> if (row.games == 1) "1 game" else "${row.games} games"
    else -> "${if (row.games == 1) "1 game" else "${row.games} games"} · ${Math.round(row.correct * 20.0 / row.games)}%"
}

/** [onDuel]: the crossed-swords button on someone else's line, which plays a game and sends it to them. */
@Composable private fun StandingLine(row: Standing, me: Boolean, enabled: Boolean, unit: String = "PTS", stat: String? = null,
    onDuel: (() -> Unit)? = null, onOpen: () -> Unit) {
    val shape = RoundedCornerShape(14.dp)
    Row(Modifier.fillMaxWidth().paper(shape, if (me) 8.dp else 4.dp, if (me) Ink.signal else Ink.foil)
        .clickable(enabled = enabled, role = Role.Button, onClick = onOpen).heightIn(min = 62.dp)
        .padding(horizontal = 12.dp, vertical = 8.dp), verticalAlignment = Alignment.CenterVertically,
        horizontalArrangement = Arrangement.spacedBy(11.dp)) {
        val plate = podiumPlate(row.rank)
        val plateShape = RoundedCornerShape(8.dp)
        Box(Modifier.widthIn(min = 42.dp).heightIn(min = 36.dp).clip(plateShape)
            .then(if (plate != null) Modifier.background(plate).border(1.5.dp, Ink.ink, plateShape) else Modifier.background(Ink.paperShade))
            .padding(horizontal = 5.dp), contentAlignment = Alignment.Center) {
            Text(row.rank?.let { "#$it" } ?: "—", style = cardStyle.copy(fontSize = 20.sp, lineHeight = 22.sp), color = Ink.ink)
        }
        WalletAvatar(row.address, 34)
        Column(Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(2.dp)) {
            val name = row.displayName?.let(::nameLabel)
            val title = if (me) listOfNotNull("You", name).joinToString(" · ") else name ?: shortWallet(row.address)
            Text(title, color = Ink.ink, style = MaterialTheme.typography.titleMedium, maxLines = 1, overflow = TextOverflow.Ellipsis)
            val detail = listOfNotNull(stat, shortWallet(row.address).takeIf { stat == null && (row.displayName != null || me) })
            // Up to three of the player's badges, the rarest first; older servers send only the Genesis flag.
            val shown = boardBadges(row.badges.ifEmpty { if (row.genesis) listOf("genesis") else emptyList() })
            if (detail.isNotEmpty() || shown.isNotEmpty()) Row(horizontalArrangement = Arrangement.spacedBy(5.dp),
                verticalAlignment = Alignment.CenterVertically) {
                shown.forEach { BadgeChip(it) }
                if (detail.isNotEmpty()) Text(detail.joinToString(" · "), color = Ink.inkSoft,
                    style = MaterialTheme.typography.labelSmall, maxLines = 1, overflow = TextOverflow.Ellipsis)
            }
        }
        Column(horizontalAlignment = Alignment.End) {
            Text("${row.points}", style = cardStyle.copy(fontSize = 22.sp, lineHeight = 24.sp), color = Ink.ink)
            Text(unit, style = tagStyle, color = Ink.inkSoft)
        }
        if (onDuel != null) {
            val label = "Challenge " + (row.displayName?.let(::nameLabel) ?: shortWallet(row.address))
            Box(Modifier.size(44.dp).clip(RoundedCornerShape(10.dp)).border(1.5.dp, Ink.ink, RoundedCornerShape(10.dp))
                .clickable(enabled = enabled, role = Role.Button, onClickLabel = label, onClick = onDuel)
                .semantics { contentDescription = label }, contentAlignment = Alignment.Center) {
                CapIcon(CapGlyph.Arena, Modifier.size(22.dp), Ink.ink)
            }
        }
    }
}

/** Five boards in one tray: Today, Week and All time rank points; Memes and Endless rank each wallet's best, all time. */
@Composable private fun PeriodSwitch(controller: GameSession) {
    Row(Modifier.fillMaxWidth().selectableGroup().clip(RoundedCornerShape(14.dp)).background(Ink.matShade)
        .padding(4.dp), horizontalArrangement = Arrangement.spacedBy(4.dp)) {
        Period.entries.forEach { option ->
            val selected = controller.period == option
            Box(Modifier.weight(1f).heightIn(min = 48.dp).clip(RoundedCornerShape(10.dp))
                .background(if (selected) Ink.signal else Color.Transparent)
                .selectable(selected, enabled = !controller.busy, role = Role.Tab) { controller.board(option) }
                .padding(horizontal = 2.dp), contentAlignment = Alignment.Center) {
                // Five labels share a phone's width: a large system font shrinks a label instead of breaking it.
                BasicText(option.label, maxLines = 1, softWrap = false,
                    style = MaterialTheme.typography.labelLarge.copy(color = if (selected) Ink.ink else Ink.onMat),
                    autoSize = TextAutoSize.StepBased(minFontSize = 10.sp, maxFontSize = MaterialTheme.typography.labelLarge.fontSize,
                        stepSize = .5.sp))
            }
        }
    }
}

@OptIn(androidx.compose.foundation.ExperimentalFoundationApi::class)
@Composable internal fun BoardScreen(controller: GameSession, modifier: Modifier = Modifier) {
    val board = controller.standings
    val unit = if (controller.period.best) "BEST" else "PTS"
    key(controller.period) {
        LazyColumn(modifier.fillMaxWidth(), contentPadding = PaddingValues(start = 18.dp, end = 18.dp, top = 8.dp, bottom = 18.dp),
            state = rememberLazyListState(), verticalArrangement = Arrangement.spacedBy(10.dp)) {
            item { TopBar() }
            item { Title("Leaderboard") }
            item { PeriodSwitch(controller) }
            item {
                BodyText(when (controller.period) {
                    Period.Day -> "Today’s Daily Duel. Everyone plays the same five duels; resets at 00:00 UTC."
                    Period.Week -> "Daily Duel points since Monday 00:00 UTC. Same five duels for everyone, once a day."
                    Period.All -> "Daily Duel points, all time. Points from games before Daily-only scoring stay."
                    Period.Memes -> "Best Meme only game ever: five duels between meme tokens."
                    Period.Endless -> "Best Endless run ever: right answers in a row before the first miss."
                })
            }
            // How to challenge from here (0.9.3): the swords button on each row was never explained.
            if (board != null && board.rows.any { it.address != controller.address }) item { DuelHint() }
            if (board != null) {
                // Pin your own line only while it is not already in the loaded rows.
                // Not on this board yet: say how to get on it instead of pinning "unranked, 0".
                if (board.own.rank == null) item {
                    PaperPanel { BodyText(when (controller.period) {
                        Period.Memes -> "Finish a Meme only game to get on this board."
                        Period.Endless -> "Finish an Endless run to get on this board."
                        else -> "Play today’s Daily Duel to get on the board." }, Ink.ink) }
                } else if (board.rows.none { it.address == controller.address }) stickyHeader {
                    Column(Modifier.fillMaxWidth().padding(vertical = 4.dp)) {
                        StandingLine(board.own, true, !controller.busy, unit, standingStat(board.own, controller.period)) {
                            controller.profile(controller.address) }
                    }
                }
                if (board.rows.isEmpty()) item {
                    PaperPanel { BodyText(when {
                        controller.period == Period.Day -> "No one has played today’s Daily Duel yet. Be first."
                        controller.period == Period.Memes -> "No Meme only games yet. Start one from the home screen."
                        controller.period == Period.Endless -> "No Endless runs yet. Start one from the home screen."
                        else -> "Finish a game to join the leaderboard." }, Ink.inkSoft) }
                }
                items(board.rows, key = { it.address }) { row ->
                    val mine = row.address == controller.address
                    StandingLine(row, mine, !controller.busy, unit, standingStat(row, controller.period),
                        onDuel = if (mine) null
                            else ({ controller.challengePlayer(Friend(row.address, row.displayName)) })) {
                        controller.profile(row.address) }
                }
                if (board.next != null) item { SecondaryAction("Show more", !controller.busy, onClick = controller::moreRankings) }
                // A young board: ask players to bring rivals until there are ten.
                if (board.total < 10) item { InvitePanel(board.total, controller) }
            }
        }
    }
}

/** The swords from a row, drawn small beside one line saying what they do. Decorative: the text carries the meaning. */
@Composable private fun DuelHint() {
    Row(Modifier.fillMaxWidth().semantics(mergeDescendants = true) {}, verticalAlignment = Alignment.CenterVertically,
        horizontalArrangement = Arrangement.spacedBy(10.dp)) {
        Box(Modifier.size(30.dp).clip(RoundedCornerShape(8.dp)).border(1.5.dp, Ink.onMatSoft, RoundedCornerShape(8.dp)),
            contentAlignment = Alignment.Center) {
            CapIcon(CapGlyph.Arena, Modifier.size(16.dp), Ink.onMat)
        }
        Text("Tap the swords next to a player to challenge them.", style = MaterialTheme.typography.bodySmall, color = Ink.onMat)
    }
}

/** Challenge a friend by .skr, or send them the app. [players] is the board's size; null on Home, where it is not known. */
@Composable internal fun InvitePanel(players: Int?, controller: GameSession) {
    val context = androidx.compose.ui.platform.LocalContext.current
    FriendFinderDialog(controller)
    PaperPanel(Modifier.padding(top = 6.dp)) {
        Row(horizontalArrangement = Arrangement.spacedBy(12.dp), verticalAlignment = Alignment.CenterVertically) {
            FriendsArt()
            Column(Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(3.dp)) {
                Text("Bring a rival", style = MaterialTheme.typography.headlineSmall, color = Ink.ink)
                // Not only friends (0.9.3): a review asked to play "other Seekers", so name the board as the place to find one.
                val pitch = "Challenge any Seeker by their .skr name, or pick a rival from the leaderboard."
                Text(when {
                    players == null -> pitch
                    players <= 1 -> "The board is wide open. $pitch"
                    else -> "Only $players players here so far. $pitch"
                }, style = MaterialTheme.typography.bodySmall, color = Ink.inkSoft)
            }
        }
        // Not yellow: the screen's one yellow action is the Daily Duel (or the leaderboard's tab).
        SecondaryAction("Challenge a friend", !controller.busy, onPaper = true, onClick = controller::openFriendFinder)
        // On Home only: on the leaderboard the rivals are already on screen.
        // Chips, not underlined text (0.9.4): Dima asked for the small actions to look like buttons.
        if (players == null) ChipRow {
            ChipAction("From the board", CapGlyph.Trophy, !controller.busy, onPaper = true, modifier = Modifier.weight(1f)) {
                controller.board(Period.All)
            }
            ChipAction("Send app link", CapGlyph.Share, !controller.busy, onPaper = true, modifier = Modifier.weight(1f)) {
                shareInvite(context)
            }
        } else CenteredChip("Send the app link", CapGlyph.Share, !controller.busy, onPaper = true) { shareInvite(context) }
    }
}

@Composable private fun EditDisplayName(controller: GameSession, player: Player) {
    // Opened from a .skr name, the dialog hides it behind a nickname (0.9.1, privacy).
    val hiding = remember(player.address) { player.displayName?.endsWith(".skr") == true }
    var draft by rememberSaveable(player.address) { mutableStateOf(if (hiding) "" else player.displayName.orEmpty()) }
    AlertDialog(
        onDismissRequest = { controller.editName(false) }, containerColor = Ink.paper,
        title = { Text(when { hiding -> "Use a nickname"; player.displayName == null -> "Claim your name"; else -> "Display name" },
            style = MaterialTheme.typography.headlineMedium, color = Ink.ink) },
        text = {
            Column(verticalArrangement = Arrangement.spacedBy(11.dp)) {
                OutlinedTextField(
                    value = draft, onValueChange = { draft = it }, singleLine = true, modifier = Modifier.fillMaxWidth(),
                    enabled = !controller.busy, label = { Text(if (hiding) "Nickname" else "Display name") }, shape = RoundedCornerShape(12.dp),
                    placeholder = { Text(if (hiding) "e.g. capking" else "Nickname or name.skr") }, isError = controller.nameError != null,
                    colors = OutlinedTextFieldDefaults.colors(focusedBorderColor = Ink.mat, focusedLabelColor = Ink.mat,
                        cursorColor = Ink.mat, focusedTextColor = Ink.ink, unfocusedTextColor = Ink.ink),
                )
                Text(controller.nameError ?: if (hiding) "Other players see this instead of ${player.displayName}, and friends can’t find you by your .skr. Switch back anytime from your profile."
                    else "Use a nickname or a .skr domain you own. Leave it blank to show your wallet address.",
                    color = if (controller.nameError == null) Ink.inkSoft else Ink.redInk, style = MaterialTheme.typography.bodySmall)
            }
        },
        confirmButton = {
            Button(onClick = { controller.saveName(draft) }, enabled = !controller.busy,
                colors = ButtonDefaults.buttonColors(containerColor = Ink.signal, contentColor = Ink.ink,
                    disabledContainerColor = Ink.paperShade, disabledContentColor = Ink.inkSoft)) {
                Text(if (controller.busy) "Saving…" else "Save", style = MaterialTheme.typography.labelLarge)
            }
        },
        dismissButton = { TextButton({ controller.editName(false) }, enabled = !controller.busy) { Text("Cancel", color = Ink.ink) } }
    )
}

/** Five small squares, one per round: yellow check for right, red cross for a miss, blank if not played. */
@Composable private fun RoundMarks(marks: List<Boolean>) {
    Row(horizontalArrangement = Arrangement.spacedBy(4.dp)) {
        for (i in 0 until 5) {
            val mark = marks.getOrNull(i)
            val shape = RoundedCornerShape(4.dp)
            Box(Modifier.size(18.dp).clip(shape).background(when (mark) { true -> Ink.signal; false -> Ink.red; null -> Ink.paperShade })
                .border(1.dp, if (mark == null) Ink.foil else Ink.ink, shape), contentAlignment = Alignment.Center) {
                if (mark != null) CapIcon(if (mark) CapGlyph.Check else CapGlyph.Close, Modifier.size(12.dp), if (mark) Ink.ink else Ink.onMat)
            }
        }
    }
}

@Composable private fun HistoryLine(entry: GameEntry, own: Boolean, busy: Boolean, open: () -> Unit) {
    val openable = entry.canReview || (!entry.finished && own)
    val right = entry.marks.count { it }
    val endless = entry.kind == "endless"
    val label = kindLabel(entry.mode, entry.kind, entry.challenge != null)
    val spoken = buildString {
        append("$label, ")
        append(when {
            endless && entry.finished -> whenText(entry.whenPlayed) + ", ${entry.score} in a row"
            entry.finished -> whenText(entry.whenPlayed) + ", ${entry.score} of 5, ${entry.points} points"
            else -> "in progress, ${entry.answered} played, $right right" })
        if (entry.finished && !entry.canReview) append(". Finish a game today to unlock the review")
    }
    Row(Modifier.fillMaxWidth().paper(RoundedCornerShape(14.dp), 4.dp)
        .clickable(enabled = !busy && openable, role = Role.Button, onClick = open).heightIn(min = 64.dp)
        .clearAndSetSemantics { contentDescription = spoken }
        .padding(horizontal = 13.dp, vertical = 9.dp), horizontalArrangement = Arrangement.spacedBy(10.dp),
        verticalAlignment = Alignment.CenterVertically) {
        Column(Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(6.dp)) {
            Row(horizontalArrangement = Arrangement.spacedBy(6.dp), verticalAlignment = Alignment.CenterVertically) {
                if (entry.mode == "daily") Tag("Daily")
                else if (label != "Free play") Tag(label, background = if (endless) Ink.teal else Ink.pink)
                Text(if (entry.finished) whenText(entry.whenPlayed) else "In progress", color = Ink.ink,
                    style = MaterialTheme.typography.titleSmall, maxLines = 1, overflow = TextOverflow.Ellipsis)
            }
            if (!endless) RoundMarks(entry.marks)
        }
        Column(horizontalAlignment = Alignment.End) {
            Text(when { endless -> "${entry.score}"; entry.finished -> "${entry.score}/5"; else -> "${entry.answered}/5" },
                style = cardStyle.copy(fontSize = 22.sp, lineHeight = 24.sp), color = if (entry.finished) Ink.ink else Ink.inkSoft)
            Text(if (endless) "IN A ROW" else "${entry.points} PTS", style = tagStyle, color = Ink.inkSoft, maxLines = 1)
        }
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
                    Box(Modifier.weight(1f).heightIn(min = 48.dp).clip(RoundedCornerShape(10.dp))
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

@Composable internal fun ProfileScreen(controller: GameSession, modifier: Modifier = Modifier) {
    val player = controller.player
    val own = player?.address == controller.address
    val history = controller.history
    if (own && controller.editingName) EditDisplayName(controller, player)
    LazyColumn(modifier.fillMaxWidth(), contentPadding = PaddingValues(start = 18.dp, end = 18.dp, top = 8.dp, bottom = 18.dp),
        verticalArrangement = Arrangement.spacedBy(12.dp)) {
        item {
            TopBar {
                if (own) IconButton(controller::settings, enabled = !controller.busy, modifier = Modifier.size(48.dp)) {
                    CapIcon(CapGlyph.Settings, Modifier.size(24.dp), Ink.onMat)
                }
            }
        }
        item { Title(if (own || player == null) "Profile" else "Player") }
        if (player != null) {
            item {
                PaperPanel {
                    Row(horizontalArrangement = Arrangement.spacedBy(14.dp), verticalAlignment = Alignment.CenterVertically) {
                        WalletAvatar(player.address, 64)
                        Column(Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(4.dp)) {
                            Text(player.displayName?.let(::nameLabel) ?: shortWallet(player.address), color = Ink.ink,
                                style = cardStyle.copy(fontSize = 32.sp, lineHeight = 34.sp), maxLines = 2, overflow = TextOverflow.Ellipsis)
                            if (player.displayName != null) Text(shortWallet(player.address), color = Ink.inkSoft,
                                style = MaterialTheme.typography.labelMedium)
                            if (player.genesis) GenesisBadge()
                        }
                        // A nickname is edited in place; a .skr is hidden with "Use a nickname instead" below.
                        if (own && player.displayName != null && !player.displayName.endsWith(".skr")) IconButton({ controller.editName(true) }, enabled = !controller.busy,
                            modifier = Modifier.size(48.dp)) {
                            CapIcon(CapGlyph.Edit, Modifier.size(20.dp), Ink.inkSoft)
                        }
                    }
                    // Privacy (0.9.1): a Seeker can show a nickname instead of their .skr, and switch back.
                    if (own && player.displayName?.endsWith(".skr") == true) {
                        CenteredChip("Use a nickname instead", CapGlyph.Edit, !controller.busy, onPaper = true) { controller.editName(true) }
                    }
                    if (own && player.displayName?.endsWith(".skr") != true) {
                        if (player.skrHidden) Text("Your .skr is hidden from other players.", color = Ink.inkSoft,
                            style = MaterialTheme.typography.bodySmall)
                        // The Seeker ID from the wallet; typing a name stays as the fallback.
                        val auth = LocalWalletAuth.current
                        val useSeekerId = { controller.useSeekerId { auth.readSeekerName(controller.address) } }
                        if (player.displayName == null) PrimaryAction("Use my Seeker ID name", !controller.busy, onClick = useSeekerId)
                        else SecondaryAction("Use my Seeker ID name", !controller.busy, onPaper = true, onClick = useSeekerId)
                        controller.seekerNote?.let {
                            Text(it, style = MaterialTheme.typography.bodySmall, color = Ink.redInk,
                                modifier = Modifier.semantics { liveRegion = LiveRegionMode.Polite })
                        }
                        if (player.displayName == null) CenteredChip("Type a name instead", CapGlyph.Edit, !controller.busy, onPaper = true) {
                            controller.editName(true)
                        }
                    }
                    if (!own) PrimaryAction("Challenge ${who(player.displayName, player.address)}", !controller.busy) {
                        controller.challengePlayer(Friend(player.address, player.displayName))
                    }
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
                    Row(Modifier.fillMaxWidth()) {
                        Stat("endless best", player.bestEndless?.toString() ?: "—", Modifier.weight(1f))
                        Stat("badges", "${player.badges.size}/${badgeCatalog.size}", Modifier.weight(1f))
                        Spacer(Modifier.weight(1f))
                    }
                    if (own) {
                        val context = androidx.compose.ui.platform.LocalContext.current
                        SecondaryAction("Share my profile", !controller.busy, onPaper = true) { shareProfile(context, player) }
                    }
                }
            }
            item { BadgesPanel(player.badges) }
            if (own && controller.home?.active != null) item { PrimaryAction("Resume game", !controller.busy, onClick = { controller.play() }) }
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
        }
    }
}

/** A plain settings row: label, optional detail, chevron; a 56dp target. */
@Composable private fun SettingLink(label: String, detail: String? = null, color: Color = Ink.ink, enabled: Boolean = true,
    onClick: () -> Unit) {
    Row(Modifier.fillMaxWidth().heightIn(min = 56.dp).clip(RoundedCornerShape(10.dp))
        .clickable(enabled = enabled, role = Role.Button, onClick = onClick).padding(vertical = 6.dp),
        verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(12.dp)) {
        Column(Modifier.weight(1f)) {
            Text(label, style = MaterialTheme.typography.titleMedium, color = color)
            detail?.let { Text(it, style = MaterialTheme.typography.bodySmall, color = Ink.inkSoft) }
        }
        CapIcon(CapGlyph.Chevron, Modifier.size(15.dp), Ink.inkSoft)
    }
}

/** Sound, vibration, the daily reminder, How to play and Sign out: everything that used to crowd the profile. */
@Composable private fun ChallengeAlertSettings() {
    val context = androidx.compose.ui.platform.LocalContext.current
    var on by remember { mutableStateOf(ChallengeAlerts.enabled(context) && ChallengeAlerts.allowed(context)) }
    var refused by remember { mutableStateOf(false) }
    val ask = androidx.activity.compose.rememberLauncherForActivityResult(
        androidx.activity.result.contract.ActivityResultContracts.RequestPermission()) { granted ->
        refused = !granted
        on = granted
        if (granted) ChallengeAlerts.set(context.applicationContext, true)
    }
    PaperPanel {
        SettingSwitch("Challenge alerts", "When a friend challenges you or plays your challenge. Checked about once an hour", on) { next ->
            refused = false
            if (next && !ChallengeAlerts.allowed(context) && android.os.Build.VERSION.SDK_INT >= 33) {
                ask.launch(android.Manifest.permission.POST_NOTIFICATIONS)
            } else {
                ChallengeAlerts.set(context.applicationContext, next)
                on = next
            }
        }
        if (refused) Text("Notifications are off for Cap Duel. Turn them on in Android settings to get challenge alerts.",
            style = MaterialTheme.typography.bodySmall, color = Ink.redInk)
    }
}

@Composable internal fun SettingsScreen(controller: GameSession, logout: () -> Unit, howTo: () -> Unit) {
    val feel = LocalFeel.current
    TopBar()
    Title("Settings")
    if (feel != null) PaperPanel {
        Text("Feel", style = MaterialTheme.typography.titleLarge, color = Ink.ink)
        SettingSwitch("Sound effects", "Card taps, the last three seconds, wins and misses", feel.soundOn, feel::setSound)
        SettingSwitch("Vibration", "A short buzz when you play a card and on the reveal", feel.hapticsOn, feel::setHaptics)
    }
    ReminderSettings()
    ChallengeAlertSettings()
    PaperPanel {
        SettingLink("How to play", "The rules, points and the Daily Duel", onClick = howTo)
        HorizontalDivider(color = Ink.foil)
        SettingLink("Sign out", "Disconnect this wallet from Cap Duel", Ink.redInk, !controller.busy, onClick = logout)
    }
    SecondaryAction("Back", !controller.busy, onClick = controller::back)
}

private fun coinGeckoPage(id: String) = "https://www.coingecko.com/en/coins/$id?utm_source=cap-duel&utm_medium=referral"

@Composable internal fun ReviewScreen(controller: GameSession) {
    val review = controller.review
    val uri = androidx.compose.ui.platform.LocalUriHandler.current
    var errorsOnly by rememberSaveable { mutableStateOf(false) }
    TopBar()
    Title("Game review")
    if (review != null) {
        Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.SpaceBetween, verticalAlignment = Alignment.CenterVertically) {
            Text(if (review.kind == "endless") "${review.score} in a row" else "${review.score}/5 · ${review.points} pts",
                color = Ink.onMat, style = MaterialTheme.typography.headlineSmall)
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
                listOf(Triple(a.pair.left, a.leftCap, a.leftStats), Triple(a.pair.right, a.rightCap, a.rightStats)).forEach { (coin, cap, stats) ->
                    // Each token opens its CoinGecko page.
                    Row(Modifier.fillMaxWidth().heightIn(min = 56.dp).clip(RoundedCornerShape(10.dp))
                        .clickable(onClickLabel = "Open ${coin.symbol} on CoinGecko", role = Role.Button) { uri.openUri(coinGeckoPage(coin.id)) },
                        verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(10.dp)) {
                        TokenLogo(coin.id, 34.dp, coin.image, coin.symbol, CircleShape)
                        Column(Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(1.dp)) {
                            Text(coin.symbol, style = cardStyle.copy(fontSize = 18.sp), color = Ink.ink)
                            val numbers = listOfNotNull(stats?.price?.let(::priceText), stats?.change24h?.let(::changeText),
                                stats?.rank?.let { "#$it" })
                            if (numbers.isNotEmpty()) Text(numbers.joinToString(" · "), color = Ink.inkSoft,
                                style = MaterialTheme.typography.labelSmall, maxLines = 1)
                            val labels = listOfNotNull(whose.takeIf { a.selected == coin.id }, "Bigger".takeIf { a.winner == coin.id })
                            if (labels.isNotEmpty()) Text(labels.joinToString(" · "), color = Ink.ink,
                                style = MaterialTheme.typography.labelSmall)
                        }
                        Text(compactDollars(cap), style = cardStyle.copy(fontSize = 18.sp), color = Ink.ink)
                        CapIcon(CapGlyph.Arrow, Modifier.size(14.dp), Ink.inkSoft)
                    }
                }
                BodyText(marketCapComparison(a), Ink.inkSoft)
            }
        }
        SourceLine(review.snapshot)
    }
    SecondaryAction("Back", !controller.busy, onClick = controller::back)
}
