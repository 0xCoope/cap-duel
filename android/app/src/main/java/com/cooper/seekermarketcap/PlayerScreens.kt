package com.cooper.seekermarketcap

import androidx.compose.foundation.Canvas
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.verticalScroll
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
import androidx.compose.ui.draw.alpha
import androidx.compose.ui.draw.clip
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.geometry.Size
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.semantics.clearAndSetSemantics
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.LiveRegionMode
import androidx.compose.ui.semantics.heading
import androidx.compose.ui.semantics.liveRegion
import androidx.compose.ui.semantics.onClick
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp

internal fun nameLabel(value: String) = if (value.endsWith(".skr")) value else "@$value"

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
    onDuel: (() -> Unit)? = null, onOpen: () -> Unit) = FontCap(1.5f) {
    // A line of the table: rank, coin, name, points and the swords share one row, so the font follows the
    // system setting to 150% and no further (at 200% the name was down to its first eight letters).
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
        WalletAvatar(row.address, 34, row.avatar, row.genesis)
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
            Text(grouped(row.points), style = cardStyle.copy(fontSize = 22.sp, lineHeight = 24.sp), color = Ink.ink)
            Text(unit, style = tagStyle, color = Ink.inkSoft)
        }
        if (onDuel != null) {
            val label = "Challenge " + (row.displayName?.let(::nameLabel) ?: shortWallet(row.address))
            Box(Modifier.size(48.dp).clip(RoundedCornerShape(10.dp)).border(1.5.dp, Ink.ink, RoundedCornerShape(10.dp))
                .clickable(enabled = enabled, role = Role.Button, onClickLabel = label, onClick = onDuel)
                .semantics { contentDescription = label }, contentAlignment = Alignment.Center) {
                CapIcon(CapGlyph.Arena, Modifier.size(22.dp), Ink.ink)
            }
        }
    }
}

/** Five boards in one tray: Today, Week and All time rank points; Memes and Endless rank each wallet's best, all time. */
@Composable private fun PeriodSwitch(controller: GameSession) = FontCap {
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
                // An empty board says one thing ("…yet. Be first."), not that and how to get on it.
                if (board.own.rank == null && board.rows.isNotEmpty()) item {
                    PaperPanel { BodyText(when (controller.period) {
                        Period.Memes -> "Finish a Meme only game to get on this leaderboard."
                        Period.Endless -> "Finish an Endless run to get on this leaderboard."
                        else -> "Play today’s Daily Duel to get on the leaderboard." }, Ink.ink) }
                } else if (board.rows.none { it.address == controller.address }) stickyHeader {
                    Column(Modifier.fillMaxWidth().padding(vertical = 4.dp)) {
                        StandingLine(board.own, true, !controller.busy, unit, standingStat(board.own, controller.period)) {
                            controller.profile(controller.address) }
                    }
                }
                if (board.rows.isEmpty()) item {
                    PaperPanel { BodyText(when {
                        controller.period == Period.Day -> "No one has played today’s Daily Duel yet. Be first."
                        controller.period == Period.Memes -> "No Meme only games yet. Start one from the Play tab."
                        controller.period == Period.Endless -> "No Endless runs yet. Start one from the Play tab."
                        controller.period == Period.Week -> "No Daily Duel points this week yet. Be first."
                        else -> "No Daily Duel points yet. Be first." }, Ink.inkSoft) }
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
                Text("Bring a rival", style = MaterialTheme.typography.headlineSmall, color = Ink.ink, modifier = Modifier.semantics { heading() })
                // Not only friends (0.9.3): a review asked to play "other Seekers", so name the board as the place to find one.
                val pitch = "Challenge any Seeker by their .skr name, or pick a rival from the leaderboard."
                Text(when {
                    players == null -> pitch
                    players <= 1 -> "The leaderboard is wide open. $pitch"
                    else -> "Only $players players here so far. $pitch"
                }, style = MaterialTheme.typography.bodySmall, color = Ink.inkSoft)
            }
        }
        // Not yellow: the screen's one yellow action is the Daily Duel (or the leaderboard's tab).
        SecondaryAction("Challenge a friend", !controller.busy, onPaper = true, onClick = controller::openFriendFinder)
        // On Home only: on the leaderboard the rivals are already on screen.
        // Chips, not underlined text (0.9.4): Dima asked for the small actions to look like buttons.
        if (players == null) ChipRow {
            ChipAction("Leaderboard", CapGlyph.Trophy, !controller.busy, onPaper = true, clickLabel = "pick a rival on the leaderboard") {
                controller.board(Period.All)
            }
            ChipAction("Send app link", CapGlyph.Share, !controller.busy, onPaper = true) {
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
            // Scrolls: with a large font and the keyboard up, the explanation under the field pushed the buttons out of reach.
            Column(Modifier.verticalScroll(rememberScrollState()), verticalArrangement = Arrangement.spacedBy(11.dp)) {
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
    // Someone else's game of today stays shut until you have played yours: said in the row, not only to TalkBack.
    val locked = when {
        !entry.finished || entry.canReview -> null
        entry.mode == "daily" -> "Play today’s Daily Duel to unlock"
        else -> "Finish a game today to unlock"
    }
    val spoken = buildString {
        append("$label, ")
        append(when {
            endless && entry.finished -> whenText(entry.whenPlayed) + ", ${entry.score} in a row"
            entry.finished -> whenText(entry.whenPlayed) + ", ${entry.score} of 5, ${entry.points} points"
            else -> "in progress, ${entry.answered} played, $right right" })
        if (locked != null) append(". $locked")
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
            if (locked != null) Row(horizontalArrangement = Arrangement.spacedBy(5.dp), verticalAlignment = Alignment.CenterVertically) {
                CapIcon(CapGlyph.Lock, Modifier.size(12.dp), Ink.inkSoft)
                Text(locked, style = MaterialTheme.typography.labelSmall, color = Ink.inkSoft)
            }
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
                        Text(hourLabel(hour), style = MaterialTheme.typography.labelLarge,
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
    if (own && controller.pickingAvatar) AvatarPicker(controller, player)
    LazyColumn(modifier.fillMaxWidth(), contentPadding = PaddingValues(start = 18.dp, end = 18.dp, top = 8.dp, bottom = 18.dp),
        verticalArrangement = Arrangement.spacedBy(12.dp)) {
        item {
            TopBar {
                if (own) IconButton(controller::settings, enabled = !controller.busy,
                    modifier = Modifier.size(48.dp).semantics { contentDescription = "Settings" }) {
                    CapIcon(CapGlyph.Settings, Modifier.size(24.dp), Ink.onMat)
                }
            }
        }
        item { Title(if (own || player == null) "Profile" else "Player") }
        if (player != null) {
            item {
                TokenCard(controller, player, own)
            }
            item { BadgesPanel(player) }
            if (own && controller.home?.active != null) item { PrimaryAction("Resume game", !controller.busy, onClick = { controller.play() }) }
            item { Text("Games", style = MaterialTheme.typography.headlineSmall, color = Ink.onMat, modifier = Modifier.semantics { heading() }) }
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
        SettingSwitch("Challenge alerts", "When a friend challenges you or plays your challenge. Checked about once an hour.", on) { next ->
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

/** Sound, vibration, the daily reminder, How to play and Sign out: everything that used to crowd the profile. */
@Composable internal fun SettingsScreen(controller: GameSession, logout: () -> Unit, howTo: () -> Unit) {
    val feel = LocalFeel.current
    TopBar()
    Title("Settings")
    if (feel != null) PaperPanel {
        Text("Feel", style = MaterialTheme.typography.titleLarge, color = Ink.ink, modifier = Modifier.semantics { heading() })
        SettingSwitch("Sound effects", "Card taps, the last three seconds, wins and misses", feel.soundOn, feel::setSound)
        SettingSwitch("Vibration", "A short buzz when you play a card and on the reveal", feel.hapticsOn, feel::setHaptics)
    }
    ReminderSettings()
    ChallengeAlertSettings()
    val context = androidx.compose.ui.platform.LocalContext.current
    val uri = androidx.compose.ui.platform.LocalUriHandler.current
    // A phone with no mail app can't open the draft: the address is then written out under the row that was tapped.
    var noMail by remember { mutableStateOf(false) }
    PaperPanel {
        SettingLink("How to play", "The rules, points and the Daily Duel", onClick = howTo)
        HorizontalDivider(color = Ink.foil)
        SettingLink("Contact support", SUPPORT_EMAIL) {
            noMail = !emailSupport(context, "Cap Duel support", "\n\nWallet: ${controller.address}\nCap Duel ${BuildConfig.VERSION_NAME}")
        }
    }
    // The store's rules: the policy, the terms and a way to have your data deleted, all reachable inside the app.
    PaperPanel {
        Text("Your data", style = MaterialTheme.typography.titleLarge, color = Ink.ink, modifier = Modifier.semantics { heading() })
        SettingLink("Privacy Policy", "What the game keeps, and why") { runCatching { uri.openUri(PRIVACY_URL) } }
        HorizontalDivider(color = Ink.foil)
        SettingLink("Terms of Use") { runCatching { uri.openUri(TERMS_URL) } }
        HorizontalDivider(color = Ink.foil)
        SettingLink("Delete my data", "Email a request to remove your profile, games and challenges") {
            noMail = !emailSupport(context, "Delete my Cap Duel data",
                "Please delete my Cap Duel account and everything linked to this wallet.\n\nWallet: ${controller.address}")
        }
        if (noMail) Text("No mail app on this phone. Write to $SUPPORT_EMAIL from any address and name your wallet.",
            style = MaterialTheme.typography.bodySmall, color = Ink.redInk, modifier = Modifier.semantics { liveRegion = LiveRegionMode.Polite })
    }
    PaperPanel {
        SettingLink("Sign out", "Disconnect this wallet from Cap Duel", Ink.redInk, !controller.busy, onClick = logout)
    }
    SecondaryAction("Back", !controller.busy, onClick = controller::back)
    Text("Cap Duel ${BuildConfig.VERSION_NAME}", style = MaterialTheme.typography.labelMedium, color = Ink.onMatSoft,
        modifier = Modifier.fillMaxWidth(), textAlign = androidx.compose.ui.text.style.TextAlign.Center)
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
                    Text("Duel ${a.index}", style = MaterialTheme.typography.titleMedium, color = Ink.ink)
                    Spacer(Modifier.weight(1f))
                    Tag(when { a.correct -> "+${a.points}"; a.selected == null -> "Time’s up"; else -> "Miss" },
                        if (a.correct) Ink.signal else Ink.red, if (a.correct) Ink.ink else Ink.onMat)
                }
                listOf(Triple(a.pair.left, a.leftCap, a.leftStats), Triple(a.pair.right, a.rightCap, a.rightStats)).forEach { (coin, cap, stats) ->
                    // Each token opens its CoinGecko page.
                    Row(Modifier.fillMaxWidth().heightIn(min = 56.dp).clip(RoundedCornerShape(10.dp))
                        .clickable(onClickLabel = "Open ${coin.symbol} on CoinGecko", role = Role.Button) { uri.openSafely(coinGeckoPage(coin.id)) },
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

/**
 * The profile as a token's card (0.9.5): the coin, the name and wallet, a showcase of the three rarest badges,
 * the Daily streak with this week's seven days, then the stats printed label and value like a token's facts.
 */
@Composable private fun TokenCard(controller: GameSession, player: Player, own: Boolean) {
    val weekly = controller.home?.weekly?.takeIf { own }
    Column(Modifier.fillMaxWidth().paper(RoundedCornerShape(20.dp), 10.dp)) {
        Row(Modifier.fillMaxWidth().background(Ink.mat).padding(horizontal = 16.dp, vertical = 9.dp),
            verticalAlignment = Alignment.CenterVertically) {
            Text(if (own) "YOUR CARD" else "PLAYER CARD", style = tagStyle, color = Ink.onMat, modifier = Modifier.weight(1f))
            weekly?.rank?.let { Text("#$it THIS WEEK", style = tagStyle, color = Ink.signal) }
        }
        Column(Modifier.padding(16.dp), verticalArrangement = Arrangement.spacedBy(12.dp)) {
            Row(horizontalArrangement = Arrangement.spacedBy(14.dp), verticalAlignment = Alignment.CenterVertically) {
                Box {
                    WalletAvatar(player.address, 88, player.avatar, player.genesis,
                        Modifier.then(if (own) Modifier.clip(CircleShape)
                            .clickable(enabled = !controller.busy, role = Role.Button, onClickLabel = "Change coin") { controller.pickAvatar(true) }
                            else Modifier))
                    if (own) Box(Modifier.align(Alignment.BottomEnd).size(28.dp).clip(CircleShape).background(Ink.ink)
                        .clearAndSetSemantics { }, contentAlignment = Alignment.Center) {
                        CapIcon(CapGlyph.Edit, Modifier.size(14.dp), Ink.signal)
                    }
                }
                Column(Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(4.dp)) {
                    Text(player.displayName?.let(::nameLabel) ?: shortWallet(player.address), color = Ink.ink,
                        style = cardStyle.copy(fontSize = 30.sp, lineHeight = 32.sp), maxLines = 2, overflow = TextOverflow.Ellipsis)
                    if (player.displayName != null) Text(shortWallet(player.address), color = Ink.inkSoft,
                        style = MaterialTheme.typography.labelMedium)
                    if (player.genesis) GenesisBadge()
                }
                // A nickname is edited in place; a .skr is hidden with "Use a nickname instead" below.
                if (own && player.displayName != null && !player.displayName.endsWith(".skr")) IconButton({ controller.editName(true) },
                    enabled = !controller.busy, modifier = Modifier.size(48.dp).semantics { contentDescription = "Edit nickname" }) {
                    CapIcon(CapGlyph.Edit, Modifier.size(20.dp), Ink.inkSoft)
                }
            }
            NameActions(controller, player, own)
            Showcase(player)
            StreakStrip(player, own)
            Column(verticalArrangement = Arrangement.spacedBy(2.dp)) {
                CardStatRow("BEST STREAK", if (player.best == 1) "1 day" else "${player.best} days")
                CardStatRow("POINTS", count(player.points))
                weekly?.let { CardStatRow("POINTS THIS WEEK", count(it.points)) }
                CardStatRow("GAMES", player.games.toString())
                AccuracyRow(player.accuracy)
                CardStatRow("PERFECT GAMES", player.perfect.toString())
                CardStatRow("ENDLESS BEST", player.bestEndless?.toString() ?: "—")
            }
            if (!own) {
                PrimaryAction("Challenge ${who(player.displayName, player.address)}", !controller.busy) {
                    controller.challengePlayer(Friend(player.address, player.displayName))
                }
                // A name is the one thing a player writes for others to read, so a card has a way to report it
                // (the store asks for one inside the app). It opens a draft to support with both wallets filled in.
                val context = androidx.compose.ui.platform.LocalContext.current
                var noMail by remember(player.address) { mutableStateOf(false) }
                CenteredChip("Report this player", enabled = !controller.busy, onPaper = true) {
                    noMail = !emailSupport(context, "Cap Duel: report a player",
                        "Player: ${player.displayName ?: "no name"} (${player.address})\n" +
                            "What is wrong (the name, cheating, something else):\n\n\nMy wallet: ${controller.address}")
                }
                if (noMail) Text("No mail app on this phone. Write to $SUPPORT_EMAIL and name this player’s wallet: ${shortWallet(player.address)}.",
                    style = MaterialTheme.typography.bodySmall, color = Ink.redInk, modifier = Modifier.semantics { liveRegion = LiveRegionMode.Polite })
            }
            if (own) {
                val context = androidx.compose.ui.platform.LocalContext.current
                SecondaryAction("Share my profile", !controller.busy, onPaper = true) { shareProfile(context, player) }
            }
        }
    }
}

/** Own profile: the name controls that were under the name before 0.9.5, unchanged. */
@Composable private fun NameActions(controller: GameSession, player: Player, own: Boolean) {
    if (!own) return
    // Privacy (0.9.1): a Seeker can show a nickname instead of their .skr, and switch back.
    if (player.displayName?.endsWith(".skr") == true) {
        CenteredChip("Use a nickname instead", CapGlyph.Edit, !controller.busy, onPaper = true) { controller.editName(true) }
        return
    }
    if (player.skrHidden) Text("Your .skr is hidden from other players.", color = Ink.inkSoft, style = MaterialTheme.typography.bodySmall)
    // The Seeker ID from the wallet; typing a name stays as the fallback.
    val auth = LocalWalletAuth.current
    val useSeekerId = { controller.useSeekerId { auth.readSeekerName(controller.address) } }
    if (player.displayName == null) PrimaryAction("Use my Seeker ID name", !controller.busy, onClick = useSeekerId)
    else SecondaryAction("Use my Seeker ID name", !controller.busy, onPaper = true, onClick = useSeekerId)
    controller.seekerNote?.let {
        Text(it, style = MaterialTheme.typography.bodySmall, color = Ink.redInk, modifier = Modifier.semantics { liveRegion = LiveRegionMode.Polite })
    }
    if (player.displayName == null) CenteredChip("Type a name instead", CapGlyph.Edit, !controller.busy, onPaper = true) {
        controller.editName(true)
    }
}

/** The three rarest badges the player holds, pinned to the card with their names. */
@Composable private fun Showcase(player: Player) {
    val pins = boardBadges(player.badges)
    if (pins.isEmpty()) return
    // Three fixed columns: above 130% the names and "% have it" ran into each other.
    FontCap { ShowcaseRow(player, pins) }
}

@Composable private fun ShowcaseRow(player: Player, pins: List<BadgeInfo>) {
    Row(Modifier.fillMaxWidth().clip(RoundedCornerShape(12.dp)).background(Ink.paperShade).padding(vertical = 10.dp, horizontal = 6.dp)
        .semantics(mergeDescendants = true) {
            contentDescription = "Showcase: " + pins.joinToString(". ") { pin ->
                pin.title + (player.rarity[pin.id]?.let { ", $it% of players have it" } ?: "") }
        }) {
        pins.forEach { info ->
            Column(Modifier.weight(1f), horizontalAlignment = Alignment.CenterHorizontally, verticalArrangement = Arrangement.spacedBy(4.dp)) {
                BadgeIcon(info, true, 50.dp)
                Text(info.title, style = MaterialTheme.typography.labelMedium, color = Ink.ink, maxLines = 1, overflow = TextOverflow.Ellipsis)
                player.rarity[info.id]?.let { Text("$it% have it", style = MaterialTheme.typography.labelSmall, color = Ink.inkSoft) }
            }
        }
        repeat(3 - pins.size) { Spacer(Modifier.weight(1f)) }
    }
}

/** The Daily streak, highlighted, with the last seven days as dots: filled for a Daily played, today ringed. */
@Composable private fun StreakStrip(player: Player, own: Boolean) {
    val week = player.week.takeLast(7)
    val playedToday = week.lastOrNull() == true
    Column(Modifier.fillMaxWidth().clip(RoundedCornerShape(12.dp)).background(Ink.ink).padding(horizontal = 14.dp, vertical = 12.dp)
        .semantics(mergeDescendants = true) { }, verticalArrangement = Arrangement.spacedBy(8.dp)) {
        Row(verticalAlignment = Alignment.CenterVertically) {
            CapIcon(CapGlyph.Flame, Modifier.size(18.dp), if (player.streak > 0) Ink.signal else Ink.onMatSoft)
            Text("DAY STREAK", style = tagStyle, color = Ink.onMatSoft, modifier = Modifier.padding(start = 6.dp).weight(1f))
            Text(if (player.streak == 1) "1 day" else "${player.streak} days", style = cardStyle.copy(fontSize = 24.sp, lineHeight = 26.sp),
                color = Ink.signal)
        }
        if (week.size == 7) Row(Modifier.fillMaxWidth().clearAndSetSemantics {
                contentDescription = "Daily Duel played on ${week.count { it }} of the last 7 days" },
            horizontalArrangement = Arrangement.SpaceBetween, verticalAlignment = Alignment.CenterVertically) {
            val days = (6 downTo 0).map { java.time.LocalDate.now(java.time.ZoneOffset.UTC).minusDays(it.toLong()) }
            week.forEachIndexed { i, played ->
                Column(horizontalAlignment = Alignment.CenterHorizontally, verticalArrangement = Arrangement.spacedBy(4.dp)) {
                    Box(Modifier.size(20.dp).clip(CircleShape).background(if (played) Ink.signal else Ink.matLine)
                        .then(if (i == 6) Modifier.border(2.dp, if (played) Ink.signal else Ink.onMat, CircleShape) else Modifier))
                    Text(days[i].dayOfWeek.getDisplayName(java.time.format.TextStyle.NARROW, java.util.Locale.ENGLISH),
                        style = tagStyle.copy(fontSize = 10.sp), color = if (i == 6) Ink.onMat else Ink.onMatSoft)
                }
            }
        }
        if (own && !playedToday) Text(if (player.streak > 0) "Play today’s Daily Duel to keep it." else "Play today’s Daily Duel to start one.",
            style = MaterialTheme.typography.bodySmall, color = Ink.onMat)
    }
}

/** Accuracy as a value and a thin bar under the label. */
@Composable private fun AccuracyRow(accuracy: Double?) {
    Row(Modifier.fillMaxWidth().padding(horizontal = 8.dp, vertical = 2.dp).semantics(mergeDescendants = true) {},
        verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(10.dp)) {
        Text("ACCURACY", style = tagStyle, color = Ink.inkSoft, maxLines = 1)
        Box(Modifier.weight(1f).height(5.dp).clip(RoundedCornerShape(5.dp)).background(Ink.paperShade)) {
            if (accuracy != null) Box(Modifier.fillMaxHeight().fillMaxWidth((accuracy / 100).toFloat().coerceIn(0f, 1f)).background(Ink.teal))
        }
        Text(accuracy?.let(::percent) ?: "—", style = cardStyle.copy(fontSize = 18.sp, lineHeight = 20.sp), color = Ink.ink, maxLines = 1)
    }
}

/**
 * Picks the coin (0.9.5): sixteen emblems, four of them earned with a badge, on one of six plates.
 * Saved on the server, so other players see it on the boards and in challenges.
 */
/** The coin's colors by the names a person would say: the ids ("signal", "foil", "mat") are the design's own words. */
private fun plateName(id: String) = when (id) {
    "signal" -> "yellow"; "foil" -> "silver"; "mat" -> "graphite"; else -> id
}

@OptIn(ExperimentalMaterial3Api::class)
@Composable private fun AvatarPicker(controller: GameSession, player: Player) {
    val (startEmblem, startPlate) = AvatarArt.resolve(player.address, player.avatar)
    var emblem by remember { mutableStateOf(startEmblem) }
    var plate by remember { mutableStateOf(startPlate) }
    var note by remember { mutableStateOf<String?>(null) }
    ModalBottomSheet(onDismissRequest = { controller.pickAvatar(false) }, containerColor = Ink.paper, contentColor = Ink.ink) {
        Column(Modifier.fillMaxWidth().verticalScroll(rememberScrollState()).padding(start = 20.dp, end = 20.dp, bottom = 24.dp),
            verticalArrangement = Arrangement.spacedBy(12.dp)) {
            Row(horizontalArrangement = Arrangement.spacedBy(14.dp), verticalAlignment = Alignment.CenterVertically) {
                CoinPreview(emblem, plate, 84, player.genesis)
                Column(Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(2.dp)) {
                    Text("Your coin", style = cardStyle.copy(fontSize = 28.sp, lineHeight = 30.sp), color = Ink.ink)
                    Text("Shown on the leaderboards, in challenges and on your card.", style = MaterialTheme.typography.bodySmall, color = Ink.inkSoft)
                }
            }
            Text("Emblem", style = MaterialTheme.typography.titleSmall, color = Ink.inkSoft)
            val emblems = AvatarArt.free + AvatarArt.earned.keys
            emblems.chunked(4).forEach { row ->
                Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.SpaceBetween) {
                    row.forEach { id ->
                        val unlock = AvatarArt.earned[id]
                        val locked = unlock != null && unlock !in player.badges
                        val chosen = id == emblem
                        // A radio button to TalkBack: "selected" comes from the state, not from words in the name.
                        Box(Modifier.size(64.dp).clip(CircleShape)
                            .then(if (chosen) Modifier.border(3.dp, Ink.ink, CircleShape) else Modifier)
                            .semantics {
                                contentDescription = if (locked) "$id, locked. Earn ${unlock?.let { badgeTitle(it) }} to unlock it" else id
                                if (locked) onClick(label = "hear how to unlock it", action = null)
                            }
                            .selectable(selected = chosen, role = Role.RadioButton) {
                                if (locked) note = "Earn ${unlock?.let { badgeTitle(it) }} to unlock this one." else { emblem = id; note = null }
                            },
                            contentAlignment = Alignment.Center) {
                            CoinPreview(id, plate, 54, modifier = Modifier.alpha(if (locked) .3f else 1f))
                            if (locked) Box(Modifier.size(24.dp).clip(CircleShape).background(Ink.ink), contentAlignment = Alignment.Center) {
                                CapIcon(CapGlyph.Lock, Modifier.size(13.dp), Ink.paper)
                            }
                        }
                    }
                }
            }
            note?.let { Text(it, style = MaterialTheme.typography.bodySmall, color = Ink.ink, modifier = Modifier.semantics { liveRegion = LiveRegionMode.Polite }) }
            Text("Color", style = MaterialTheme.typography.titleSmall, color = Ink.inkSoft)
            Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.SpaceBetween) {
                AvatarArt.plates.forEach { id ->
                    val chosen = id == plate
                    Box(Modifier.size(48.dp).clip(CircleShape).then(if (chosen) Modifier.border(3.dp, Ink.ink, CircleShape) else Modifier)
                        .semantics { contentDescription = plateName(id) }
                        .selectable(selected = chosen, role = Role.RadioButton) { plate = id },
                        contentAlignment = Alignment.Center) {
                        CoinPreview("none", id, 38)
                    }
                }
            }
            // Why the coin was not saved, here above the button: the banner behind the sheet can't be seen.
            controller.avatarError?.let {
                Text(it, style = MaterialTheme.typography.bodySmall, color = Ink.redInk,
                    modifier = Modifier.semantics { liveRegion = LiveRegionMode.Polite })
            }
            PrimaryAction(if (controller.busy) "Saving…" else "Save coin", !controller.busy) { controller.saveAvatar(emblem, plate) }
            if (player.avatar != null) CenteredChip("Use my wallet’s coin", CapGlyph.Undo, !controller.busy, onPaper = true) {
                controller.saveAvatar(null, null)
            }
        }
    }
}
