package com.cooper.seekermarketcap

import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.alpha
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.graphicsLayer
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.semantics.LiveRegionMode
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.clearAndSetSemantics
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.liveRegion
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp

// Stage 2: game kinds, badges and challenges.

/** What a game is called on tags, score cards and history rows. */
internal fun kindLabel(mode: String, kind: String, challenge: Boolean = false) = when {
    mode == "daily" -> "Daily Duel"
    challenge -> "Challenge"
    kind == "endless" -> "Endless"
    kind == "meme" -> "Meme only"
    else -> "Free play"
}
internal fun Match.label() = kindLabel(mode, kind, rival != null)

internal data class BadgeInfo(val id: String, val title: String, val howTo: String)

/** Every badge, in the order the profile prints them. Their art is in BadgeArt. */
internal val badgeCatalog = listOf(
    BadgeInfo("first", "First duel", "Finish your first game."),
    BadgeInfo("perfect", "Perfect 5", "Get all five right in one game."),
    BadgeInfo("on_fire", "On fire", "Hit the ×2 combo: five right answers in a row."),
    BadgeInfo("streak_3", "Streak 3", "Play the Daily Duel three days in a row."),
    BadgeInfo("streak_7", "Streak 7", "Play the Daily Duel seven days in a row."),
    BadgeInfo("podium", "Podium", "Finish a Daily Duel in the top three (with three or more players)."),
    BadgeInfo("meme_lord", "Meme lord", "Get 20 meme-token duels right."),
    BadgeInfo("quick_draw", "Quick draw", "Answer right in under two seconds."),
    BadgeInfo("endless_10", "Endless 10", "Get ten in a row in Endless."),
    BadgeInfo("rival", "Rival", "Win a challenge against a friend."),
    BadgeInfo("genesis", "Seeker Genesis", "Hold the Seeker Genesis Token in this wallet."),
)
private fun badge(id: String) = badgeCatalog.find { it.id == id }

/** Leaderboard rows show three badges at most: Genesis, then the hardest to earn; First duel only when there is room. */
private val boardOrder = listOf("genesis", "rival", "endless_10", "streak_7", "podium", "on_fire", "perfect", "meme_lord",
    "streak_3", "quick_draw", "first")
internal fun boardBadges(held: List<String>): List<BadgeInfo> = boardOrder.filter { it in held }.take(3).mapNotNull(::badge)

/** A badge small enough for a leaderboard row. */
@Composable internal fun BadgeChip(info: BadgeInfo) = BadgeIcon(info, true, 24.dp)

/** The profile's badge grid. Tap one to read how it is earned. */
@Composable internal fun BadgesPanel(held: List<String>) {
    var selected by remember { mutableStateOf<String?>(null) }
    PaperPanel {
        Row(verticalAlignment = Alignment.CenterVertically) {
            Text("Badges", style = MaterialTheme.typography.titleLarge, color = Ink.ink, modifier = Modifier.weight(1f))
            Text("${held.size}/${badgeCatalog.size}", style = cardStyle.copy(fontSize = 22.sp), color = Ink.ink)
        }
        badgeCatalog.chunked(4).forEach { row ->
            Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                row.forEach { info ->
                    val earned = info.id in held
                    Column(Modifier.weight(1f).clip(RoundedCornerShape(10.dp))
                        .background(if (selected == info.id) Ink.paperShade else Color.Transparent)
                        .clickable(role = Role.Button) { selected = info.id.takeUnless { it == selected } }
                        .padding(vertical = 6.dp)
                        .clearAndSetSemantics { contentDescription = info.title + (if (earned) ", earned. " else ", locked. ") + info.howTo },
                        horizontalAlignment = Alignment.CenterHorizontally, verticalArrangement = Arrangement.spacedBy(4.dp)) {
                        BadgeIcon(info, earned, 56.dp)
                        Text(info.title, style = MaterialTheme.typography.labelSmall, color = if (earned) Ink.ink else Ink.inkSoft,
                            textAlign = TextAlign.Center, maxLines = 2, overflow = TextOverflow.Ellipsis)
                    }
                }
                repeat(4 - row.size) { Spacer(Modifier.weight(1f)) }
            }
        }
        val info = selected?.let(::badge)
        Text(info?.let { it.title + (if (it.id in held) " · earned. " else ": ") + it.howTo } ?: "Tap a badge to see how to earn it.",
            style = MaterialTheme.typography.bodySmall, color = Ink.inkSoft,
            modifier = Modifier.semantics { liveRegion = LiveRegionMode.Polite })
    }
}

/** Shown on the result when the game just earned a badge. */
@Composable internal fun NewBadgePanel(ids: List<String>) {
    val earned = ids.mapNotNull(::badge)
    if (earned.isEmpty()) return
    PaperPanel(Modifier.semantics { liveRegion = LiveRegionMode.Polite }, edge = Ink.signal) {
        Tag(if (earned.size == 1) "New badge" else "${earned.size} new badges")
        earned.forEach { info ->
            Row(horizontalArrangement = Arrangement.spacedBy(12.dp), verticalAlignment = Alignment.CenterVertically) {
                BadgeIcon(info, true, 52.dp)
                Column(Modifier.weight(1f)) {
                    Text(info.title, style = MaterialTheme.typography.headlineSmall, color = Ink.ink)
                    Text(info.howTo, style = MaterialTheme.typography.bodySmall, color = Ink.inkSoft)
                }
            }
        }
    }
}

/** Under the Daily Duel: the other three ways to play, as a row of small cards. */
@Composable internal fun ModeTiles(controller: GameSession) {
    Column(verticalArrangement = Arrangement.spacedBy(8.dp)) {
        Text("MORE WAYS TO PLAY", style = tagStyle, color = Ink.onMatSoft)
        Row(Modifier.fillMaxWidth().height(androidx.compose.foundation.layout.IntrinsicSize.Max),
            horizontalArrangement = Arrangement.spacedBy(8.dp)) {
            ModeTile("Free play", "Five duels", Modifier.weight(1f), !controller.busy, { FreeCover() }) { controller.play("free") }
            ModeTile("Meme only", "Meme tokens", Modifier.weight(1f), !controller.busy, { MemeCover() }) {
                controller.play("free", "meme")
            }
            ModeTile("Endless", "Until a miss", Modifier.weight(1f), !controller.busy, { EndlessCover() }) {
                controller.play("free", "endless")
            }
        }
    }
}

/** A mode as a small card: its cover art shrunk on top, then the name and how it plays in two words. */
@Composable private fun ModeTile(title: String, detail: String, modifier: Modifier, enabled: Boolean, cover: @Composable () -> Unit,
    onClick: () -> Unit) {
    Column(modifier.fillMaxHeight().paper(RoundedCornerShape(14.dp), 5.dp)
        .clickable(enabled = enabled, role = Role.Button, onClick = onClick)
        .padding(start = 10.dp, end = 10.dp, top = 4.dp, bottom = 10.dp), verticalArrangement = Arrangement.spacedBy(1.dp)) {
        Box(Modifier.fillMaxWidth().height(58.dp), contentAlignment = Alignment.Center) {
            Box(Modifier.requiredSize(124.dp, 92.dp).graphicsLayer { scaleX = .62f; scaleY = .62f }) { cover() }
        }
        Text(title, style = MaterialTheme.typography.titleSmall, color = Ink.ink, maxLines = 1, overflow = TextOverflow.Ellipsis)
        Text(detail, style = MaterialTheme.typography.labelSmall, color = Ink.inkSoft, maxLines = 1, overflow = TextOverflow.Ellipsis)
    }
}

internal fun who(name: String?, address: String) = name?.let(::nameLabel) ?: shortWallet(address)

/** You against the friend who sent the challenge, once the game is over. */
@Composable internal fun RivalPanel(match: Match) {
    val rival = match.rival ?: return
    val outcome = match.points.compareTo(rival.points)
    PaperPanel(Modifier.semantics { liveRegion = LiveRegionMode.Polite },
        edge = when { outcome > 0 -> Ink.signal; outcome < 0 -> Ink.red; else -> Ink.foil }) {
        Text(when { outcome > 0 -> "You win the challenge!"; outcome < 0 -> "${who(rival.displayName, rival.address)} wins this one"
            else -> "It’s a tie" }, style = MaterialTheme.typography.headlineSmall, color = Ink.ink)
        ScoreLine("You", match.score, match.points, outcome >= 0)
        ScoreLine(who(rival.displayName, rival.address), rival.score, rival.points, outcome <= 0)
    }
}

@Composable private fun ScoreLine(name: String, score: Int, points: Int, ahead: Boolean) {
    Row(Modifier.fillMaxWidth().semantics(mergeDescendants = true) {}, verticalAlignment = Alignment.CenterVertically) {
        Text(name, style = MaterialTheme.typography.titleMedium, color = Ink.ink, maxLines = 1, overflow = TextOverflow.Ellipsis,
            modifier = Modifier.weight(1f))
        Text("$score/5", style = cardStyle.copy(fontSize = 20.sp), color = if (ahead) Ink.ink else Ink.inkSoft)
        Spacer(Modifier.width(12.dp))
        Text("$points PTS", style = tagStyle, color = Ink.inkSoft)
    }
}

/** A challenge opened from a link: the score to beat, then everyone's results. */
@Composable internal fun ChallengeScreen(controller: GameSession) {
    val context = LocalContext.current
    TopBar()
    Title("Challenge")
    val challenge = controller.challenge ?: return
    val creator = who(challenge.creator.displayName, challenge.creator.address)
    PaperPanel(edge = Ink.signal) {
        Tag(if (challenge.kind == "meme") "Meme only" else "Classic")
        Text(if (challenge.own) "Your challenge: ${challenge.creator.score}/5" else "$creator scored ${challenge.creator.score}/5",
            style = MaterialTheme.typography.headlineMedium, color = Ink.ink)
        BodyText("${challenge.creator.points} points. The same five token duels, ten seconds each." +
            if (challenge.own) " Send the link to more friends." else " Can you beat it?", Ink.inkSoft)
    }
    when {
        challenge.own -> PrimaryAction("Share the link again", !controller.busy) {
            shareChallenge(context, ChallengeLink(challenge.code, challenge.url), challenge.creator.score, challenge.creator.points, challenge.kind)
        }
        challenge.playedDone -> BodyText("You already took this challenge. Your result is below.", Ink.onMat)
        challenge.playedGameId != null -> PrimaryAction("Resume the challenge", !controller.busy) { controller.play() }
        challenge.expired -> PaperPanel(edge = Ink.red) { BodyText("This challenge has expired. Ask for a new link.", Ink.redInk) }
        else -> PrimaryAction("Accept challenge", !controller.busy, onClick = controller::acceptChallenge)
    }
    if (challenge.plays.isNotEmpty()) {
        Text("Results", style = MaterialTheme.typography.headlineSmall, color = Ink.onMat)
        PaperPanel {
            ScoreLine(if (challenge.own) "You (sent it)" else "$creator (sent it)", challenge.creator.score, challenge.creator.points, true)
            HorizontalDivider(color = Ink.foil)
            challenge.plays.forEach { play ->
                val me = play.address == controller.address
                ScoreLine(if (me) "You" else who(play.displayName, play.address), play.score, play.points, play.points > challenge.creator.points)
            }
        }
    }
    SecondaryAction("Home", !controller.busy, onClick = controller::goHome)
}

/** Your sent challenges on your own profile, each with how your friends did. */
@Composable internal fun SentChallengeLine(challenge: Challenge, enabled: Boolean, open: () -> Unit) {
    val beaten = challenge.plays.count { it.points > challenge.creator.points }
    val summary = when {
        challenge.plays.isEmpty() -> if (challenge.expired) "Expired · no one played" else "Waiting for friends"
        else -> "${challenge.plays.size} played · $beaten beat you" + if (challenge.expired) " · expired" else ""
    }
    Row(Modifier.fillMaxWidth().paper(RoundedCornerShape(14.dp), 4.dp).clickable(enabled = enabled, role = Role.Button, onClick = open)
        .heightIn(min = 60.dp).padding(horizontal = 13.dp, vertical = 9.dp), horizontalArrangement = Arrangement.spacedBy(10.dp),
        verticalAlignment = Alignment.CenterVertically) {
        Column(Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(4.dp)) {
            Row(horizontalArrangement = Arrangement.spacedBy(6.dp), verticalAlignment = Alignment.CenterVertically) {
                Tag(if (challenge.kind == "meme") "Meme only" else "Challenge")
                Text(challenge.code, style = MaterialTheme.typography.titleSmall, color = Ink.ink)
            }
            Text(summary, style = MaterialTheme.typography.bodySmall, color = Ink.inkSoft, maxLines = 1)
        }
        Column(horizontalAlignment = Alignment.End) {
            Text("${challenge.creator.score}/5", style = cardStyle.copy(fontSize = 22.sp, lineHeight = 24.sp), color = Ink.ink)
            Text("${challenge.creator.points} PTS", style = tagStyle, color = Ink.inkSoft)
        }
        CapIcon(CapGlyph.Chevron, Modifier.size(15.dp), Ink.inkSoft)
    }
}

/** A challenge a friend sent you by name, on the home screen: who, the score to beat, and Play. */
@Composable internal fun IncomingLine(item: IncomingChallenge, enabled: Boolean, play: () -> Unit) {
    val from = who(item.from.displayName, item.from.address)
    Row(Modifier.fillMaxWidth().paper(RoundedCornerShape(16.dp), 6.dp, Ink.signal)
        .clickable(enabled = enabled, role = Role.Button, onClickLabel = "Play the challenge", onClick = play)
        .heightIn(min = 72.dp).padding(horizontal = 13.dp, vertical = 10.dp),
        horizontalArrangement = Arrangement.spacedBy(10.dp), verticalAlignment = Alignment.CenterVertically) {
        Column(Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(4.dp)) {
            Tag(if (item.kind == "meme") "Meme only challenge" else "Challenge")
            Text("$from challenged you", style = MaterialTheme.typography.titleMedium, color = Ink.ink,
                maxLines = 1, overflow = TextOverflow.Ellipsis)
            Text("${item.from.score}/5 · ${item.from.points} pts to beat", style = MaterialTheme.typography.bodySmall, color = Ink.inkSoft)
        }
        Box(Modifier.clip(RoundedCornerShape(10.dp)).background(Ink.mat).padding(horizontal = 14.dp, vertical = 10.dp)) {
            Text(if (item.gameId != null) "RESUME" else "PLAY", style = tagStyle, color = Ink.onMat)
        }
    }
}

/** Asks for the notification permission in context, right after a challenge goes out. Hidden once allowed. */
@Composable internal fun NotifyMeAction() {
    val context = LocalContext.current
    var allowed by remember { mutableStateOf(ChallengeAlerts.allowed(context)) }
    if (allowed || android.os.Build.VERSION.SDK_INT < 33) return
    val ask = androidx.activity.compose.rememberLauncherForActivityResult(
        androidx.activity.result.contract.ActivityResultContracts.RequestPermission()) { granted ->
        allowed = granted
        if (granted) ChallengeAlerts.set(context.applicationContext, true)
    }
    TextButton({ ask.launch(android.Manifest.permission.POST_NOTIFICATIONS) }, modifier = Modifier.heightIn(min = 48.dp)) {
        Text("Notify me when they play", color = Ink.mat, style = MaterialTheme.typography.labelLarge)
    }
}

/** "Challenge a friend" before a game: their .skr first, then five duels whose score they get to beat. */
@Composable internal fun FriendFinderDialog(controller: GameSession) {
    if (!controller.findingFriend) return
    val context = LocalContext.current
    var draft by rememberSaveable { mutableStateOf("") }
    val find = { controller.findFriend(draft) }
    AlertDialog(
        onDismissRequest = controller::closeFriendFinder, containerColor = Ink.paper,
        title = { Text("Challenge a friend", style = MaterialTheme.typography.headlineMedium, color = Ink.ink) },
        text = {
            Column(verticalArrangement = Arrangement.spacedBy(11.dp)) {
                OutlinedTextField(
                    value = draft, onValueChange = { draft = it }, singleLine = true, modifier = Modifier.fillMaxWidth(),
                    enabled = !controller.busy, label = { Text("Friend’s .skr name") }, shape = RoundedCornerShape(12.dp),
                    placeholder = { Text("name.skr") }, isError = controller.findError != null,
                    keyboardOptions = androidx.compose.foundation.text.KeyboardOptions(
                        keyboardType = androidx.compose.ui.text.input.KeyboardType.Uri,
                        imeAction = androidx.compose.ui.text.input.ImeAction.Go),
                    keyboardActions = androidx.compose.foundation.text.KeyboardActions(onGo = { find() }),
                    colors = OutlinedTextFieldDefaults.colors(focusedBorderColor = Ink.mat, focusedLabelColor = Ink.mat,
                        cursorColor = Ink.mat, focusedTextColor = Ink.ink, unfocusedTextColor = Ink.ink),
                )
                Text(controller.findError ?: "Play five duels, then send them your score to beat. " +
                    "They’ll see it on their Cap Duel home screen and get a notification.",
                    color = if (controller.findError == null) Ink.inkSoft else Ink.redInk, style = MaterialTheme.typography.bodySmall,
                    modifier = Modifier.semantics { liveRegion = LiveRegionMode.Polite })
            }
        },
        confirmButton = {
            Button(onClick = find, enabled = !controller.busy,
                colors = ButtonDefaults.buttonColors(containerColor = Ink.signal, contentColor = Ink.ink,
                    disabledContainerColor = Ink.paperShade, disabledContentColor = Ink.inkSoft)) {
                Text(if (controller.busy) "Checking…" else "Play", style = MaterialTheme.typography.labelLarge)
            }
        },
        dismissButton = {
            // A friend without Cap Duel gets the app first.
            if (controller.friendMissing) TextButton({ controller.closeFriendFinder(); shareInvite(context) }, enabled = !controller.busy) {
                Text("Send the app", color = Ink.ink)
            } else TextButton(controller::closeFriendFinder, enabled = !controller.busy) { Text("Cancel", color = Ink.ink) }
        }
    )
}

/** "Challenge a friend": type their .skr and send, or share a link with anyone. Errors and the sent state stay here. */
@Composable internal fun InviteDialog(controller: GameSession) {
    val match = controller.inviting ?: return
    val context = LocalContext.current
    val sent = controller.invited
    var draft by rememberSaveable(match.id) { mutableStateOf("") }
    val send = { controller.sendInvite(match, draft) }
    AlertDialog(
        onDismissRequest = controller::closeInvite, containerColor = Ink.paper,
        title = { Text(if (sent != null) "Challenge sent" else "Challenge a friend", style = MaterialTheme.typography.headlineMedium, color = Ink.ink) },
        text = {
            Column(verticalArrangement = Arrangement.spacedBy(11.dp)) {
                if (sent != null) {
                    Text("${who(sent.displayName, sent.address)} will find it on their Cap Duel home screen: your ${match.score}/5 " +
                        "(${match.points} pts) to beat. Their score shows up on your profile.",
                        style = MaterialTheme.typography.bodyMedium, color = Ink.inkSoft,
                        modifier = Modifier.semantics { liveRegion = LiveRegionMode.Polite })
                    NotifyMeAction()
                } else {
                    // Players you already duel with: one tap sends this game to them.
                    val rivals = controller.recentRivals
                    if (rivals.isNotEmpty()) {
                        Text("RECENT RIVALS", style = tagStyle, color = Ink.inkSoft)
                        androidx.compose.foundation.layout.FlowRow(horizontalArrangement = Arrangement.spacedBy(8.dp),
                            verticalArrangement = Arrangement.spacedBy(8.dp)) {
                            rivals.forEach { rival ->
                                val name = who(rival.displayName, rival.address)
                                Text(name, style = MaterialTheme.typography.labelLarge, color = Ink.ink, maxLines = 1,
                                    modifier = Modifier.heightIn(min = 44.dp).clip(RoundedCornerShape(10.dp))
                                        .border(1.5.dp, Ink.ink, RoundedCornerShape(10.dp))
                                        .clickable(enabled = !controller.busy, role = androidx.compose.ui.semantics.Role.Button,
                                            onClickLabel = "Send to $name") { controller.sendInvite(match, toAddress = rival.address) }
                                        .wrapContentHeight().padding(horizontal = 12.dp, vertical = 10.dp))
                            }
                        }
                    }
                    OutlinedTextField(
                        value = draft, onValueChange = { draft = it }, singleLine = true, modifier = Modifier.fillMaxWidth(),
                        enabled = !controller.busy, label = { Text("Friend’s .skr name") }, shape = RoundedCornerShape(12.dp),
                        placeholder = { Text("name.skr") }, isError = controller.inviteError != null,
                        keyboardOptions = androidx.compose.foundation.text.KeyboardOptions(
                            keyboardType = androidx.compose.ui.text.input.KeyboardType.Uri,
                            imeAction = androidx.compose.ui.text.input.ImeAction.Send),
                        keyboardActions = androidx.compose.foundation.text.KeyboardActions(onSend = { send() }),
                        colors = OutlinedTextFieldDefaults.colors(focusedBorderColor = Ink.mat, focusedLabelColor = Ink.mat,
                            cursorColor = Ink.mat, focusedTextColor = Ink.ink, unfocusedTextColor = Ink.ink),
                    )
                    Text(controller.inviteError ?: "The same five duels, ten seconds each. They’ll see it in Cap Duel and get a notification.",
                        color = if (controller.inviteError == null) Ink.inkSoft else Ink.redInk, style = MaterialTheme.typography.bodySmall,
                        modifier = Modifier.semantics { liveRegion = LiveRegionMode.Polite })
                }
            }
        },
        confirmButton = {
            Button(onClick = { if (sent != null) controller.closeInvite() else send() }, enabled = !controller.busy,
                colors = ButtonDefaults.buttonColors(containerColor = Ink.signal, contentColor = Ink.ink,
                    disabledContainerColor = Ink.paperShade, disabledContentColor = Ink.inkSoft)) {
                Text(when { sent != null -> "Done"; controller.busy -> "Sending…"; else -> "Send" }, style = MaterialTheme.typography.labelLarge)
            }
        },
        dismissButton = {
            if (sent == null) TextButton({
                controller.closeInvite()
                controller.challengeFriend(match) { link -> shareChallenge(context, link, match.score, match.points, match.kind) }
            }, enabled = !controller.busy) { Text("Share a link instead", color = Ink.ink) }
        }
    )
}
