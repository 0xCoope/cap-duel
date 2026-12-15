package com.cooper.seekermarketcap

import androidx.compose.animation.animateContentSize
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
import androidx.compose.foundation.verticalScroll
import androidx.compose.ui.semantics.heading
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

/**
 * [group] sorts the profile's badge rows; [goal] is the short line under a locked badge (0.9.5); [done] is what an
 * earned badge says (0.9.6: "Finish your first game." read like a task on the result that had just earned it).
 */
internal data class BadgeInfo(val id: String, val title: String, val howTo: String, val group: String = "", val goal: String = "",
    val done: String = howTo)

/** Every badge, in the order the profile prints them. Their art is in BadgeArt. */
internal val badgeCatalog = listOf(
    // In profile order: grouped, easiest first within each group.
    BadgeInfo("streak_3", "Streak 3", "Play the Daily Duel three days in a row.", "Daily", "3 days running", done = "Played the Daily Duel three days in a row."),
    BadgeInfo("streak_7", "Streak 7", "Play the Daily Duel seven days in a row.", "Daily", "7 days running", done = "Played the Daily Duel seven days in a row."),
    BadgeInfo("top_ten", "Top 10", "Finish a Daily Duel in the top ten (with ten or more players).", "Daily", "Daily top ten", done = "Finished a Daily Duel in the top ten."),
    BadgeInfo("podium", "Podium", "Finish a Daily Duel in the top three (with three or more players).", "Daily", "Daily top three", done = "Finished a Daily Duel in the top three."),
    BadgeInfo("photo_finish", "Photo finish", "Get the fifth duel right: the closest pair of the game.", "Skill", "Win duel five", done = "Got the fifth duel right: the closest pair of the game."),
    BadgeInfo("hat_trick", "Hat trick", "Get three right in a row.", "Skill", "3 in a row", done = "Got three right in a row."),
    BadgeInfo("on_target", "On target", "Get four of five right in one game.", "Skill", "4 of 5 right", done = "Got four of five right in one game."),
    BadgeInfo("quick_draw", "Quick draw", "Answer right in under two seconds.", "Skill", "Right in 2 s", done = "Answered right in under two seconds."),
    BadgeInfo("on_fire", "On fire", "Hit the ×2 combo: five right answers in a row.", "Skill", "5 in a row", done = "Hit the ×2 combo: five right answers in a row."),
    BadgeInfo("perfect", "Perfect 5", "Get all five right in one game.", "Skill", "5 of 5 right", done = "Got all five right in one game."),
    BadgeInfo("first", "First duel", "Finish your first game.", "Games", "1 game", done = "Finished your first game."),
    BadgeInfo("regular", "Regular", "Finish five games.", "Games", "5 games", done = "Finished five games."),
    BadgeInfo("club_1k", "1K club", "Score 1,000 points in all.", "Games", "1,000 points", done = "Scored 1,000 points in all."),
    BadgeInfo("veteran", "Veteran", "Finish 25 games.", "Games", "25 games", done = "Finished 25 games."),
    BadgeInfo("club_10k", "10K club", "Score 10,000 points in all.", "Games", "10,000 points", done = "Scored 10,000 points in all."),
    BadgeInfo("long_tail", "Long tail", "Get a duel right where neither token is in CoinGecko’s top 100.", "Modes", "Two outside top 100", done = "Got a duel right where neither token is in CoinGecko’s top 100."),
    BadgeInfo("meme_fan", "Meme fan", "Finish a Meme only game.", "Modes", "Play Meme only", done = "Finished a Meme only game."),
    BadgeInfo("meme_lord", "Meme lord", "Get 20 meme-token duels right.", "Modes", "20 meme duels", done = "Got 20 meme-token duels right."),
    BadgeInfo("endless_10", "Endless 10", "Get ten in a row in Endless.", "Modes", "10 in Endless", done = "Got ten in a row in Endless."),
    BadgeInfo("show_off", "Show-off", "Share a result or a challenge link.", "Friends", "Share a result", done = "Shared a result or a challenge link."),
    BadgeInfo("challenger", "Challenger", "Challenge a player by name.", "Friends", "Challenge someone", done = "Challenged a player by name."),
    BadgeInfo("game_on", "Game on", "Play a challenge another player sent.", "Friends", "Take a challenge", done = "Played a challenge another player sent."),
    BadgeInfo("rival", "Rival", "Win a challenge against another player.", "Friends", "Win a challenge", done = "Won a challenge against another player."),
    BadgeInfo("genesis", "Seeker Genesis", "Hold the Seeker Genesis Token in this wallet.", "Seeker", "Hold Genesis", done = "This wallet holds the Seeker Genesis Token."),
)
internal fun badge(id: String) = badgeCatalog.find { it.id == id }
internal fun badgeTitle(id: String) = badge(id)?.title ?: id
private val badgeGroups = listOf("Daily", "Skill", "Games", "Modes", "Friends", "Seeker")

/**
 * Leaderboard rows and the profile's showcase show three badges at most: Genesis, then the hardest to earn
 * (roughly the rarest on the live board, 14 Dec); First duel only when there is room.
 */
private val boardOrder = listOf("genesis", "rival", "club_10k", "endless_10", "game_on", "veteran", "meme_lord", "challenger",
    "streak_7", "streak_3", "podium", "regular", "show_off", "on_fire", "perfect", "top_ten", "meme_fan", "club_1k", "quick_draw",
    "hat_trick", "on_target", "photo_finish", "long_tail", "first")
internal fun boardBadges(held: List<String>): List<BadgeInfo> = boardOrder.filter { it in held }.take(3).mapNotNull(::badge)

/** A badge small enough for a leaderboard row. */
@Composable internal fun BadgeChip(info: BadgeInfo) = BadgeIcon(info, true, 24.dp)

private val progressUnit = mapOf("regular" to "games", "veteran" to "games", "club_1k" to "points", "club_10k" to "points",
    "hat_trick" to "in a row", "on_fire" to "in a row", "streak_3" to "days", "streak_7" to "days", "meme_lord" to "meme duels",
    "endless_10" to "in Endless")
/** The easier counted badges come first when two are equally close. */
private val nextOrder = listOf("regular", "hat_trick", "club_1k", "streak_3", "on_fire", "meme_lord", "streak_7", "veteran",
    "endless_10", "club_10k")
internal fun count(n: Int) = "%,d".format(java.util.Locale.US, n)
internal fun progressText(id: String, p: Pair<Int, Int>) = "${count(p.first)}/${count(p.second)} ${progressUnit[id] ?: ""}".trim()

/** The counted badge the player is closest to: "Next: Regular · 3/5 games". */
internal fun nextBadge(player: Player): Pair<BadgeInfo, Pair<Int, Int>>? = player.progress
    .filter { (id, p) -> id !in player.badges && p.second > 0 && id in nextOrder }
    .maxWithOrNull(compareBy<Map.Entry<String, Pair<Int, Int>>> { it.value.first.toDouble() / it.value.second }
        .thenByDescending { nextOrder.indexOf(it.key) })
    ?.let { (id, p) -> badge(id)?.let { it to p } }

@Composable private fun ProgressTrack(fraction: Float, modifier: Modifier = Modifier, height: Int = 5) {
    Box(modifier.height(height.dp).clip(RoundedCornerShape(height.dp)).background(Ink.paperShade)) {
        Box(Modifier.fillMaxHeight().fillMaxWidth(fraction.coerceIn(0f, 1f)).clip(RoundedCornerShape(height.dp)).background(Ink.ink))
    }
}

/**
 * The profile's badges (0.9.5): grouped rows of four, each pin with its name and, under a locked one, how far
 * along you are or what it takes; under an earned one, how many players have it. A tap opens the badge card.
 */
@Composable internal fun BadgesPanel(player: Player) {
    val held = player.badges
    var selected by remember { mutableStateOf<String?>(null) }
    selected?.let { id -> badge(id)?.let { BadgeSheet(it, player) { selected = null } } }
    PaperPanel {
        Row(verticalAlignment = Alignment.CenterVertically) {
            Text("Badges", style = MaterialTheme.typography.titleLarge, color = Ink.ink, modifier = Modifier.weight(1f).semantics { heading() })
            Text("${held.count { id -> badgeCatalog.any { it.id == id } }}/${badgeCatalog.size}", style = cardStyle.copy(fontSize = 22.sp), color = Ink.ink)
        }
        nextBadge(player)?.let { (info, p) ->
            Row(Modifier.fillMaxWidth().clip(RoundedCornerShape(12.dp)).background(Ink.paperShade)
                .clickable(role = Role.Button, onClickLabel = "Open ${info.title}") { selected = info.id }.padding(10.dp),
                horizontalArrangement = Arrangement.spacedBy(10.dp), verticalAlignment = Alignment.CenterVertically) {
                BadgeIcon(info, false, 34.dp)
                Column(Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(5.dp)) {
                    Text("Next: ${info.title} · ${progressText(info.id, p)}", style = MaterialTheme.typography.titleSmall, color = Ink.ink,
                        maxLines = 1, overflow = TextOverflow.Ellipsis)
                    ProgressTrack(p.first.toFloat() / p.second, Modifier.fillMaxWidth())
                }
            }
        }
        badgeGroups.forEach { group ->
            val infos = badgeCatalog.filter { it.group == group }
            Text(group, style = MaterialTheme.typography.titleSmall, color = Ink.inkSoft, modifier = Modifier.padding(top = 4.dp))
            infos.chunked(4).forEach { row ->
                Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.spacedBy(6.dp)) {
                    row.forEach { info -> BadgeCell(info, player, Modifier.weight(1f)) { selected = info.id } }
                    repeat(4 - row.size) { Spacer(Modifier.weight(1f)) }
                }
            }
        }
    }
}

@Composable private fun BadgeCell(info: BadgeInfo, player: Player, modifier: Modifier, open: () -> Unit) {
    val earned = info.id in player.badges
    val progress = player.progress[info.id]?.takeIf { !earned }
    val rarity = player.rarity[info.id]
    val caption = when {
        earned && rarity != null -> "$rarity% have it"
        earned -> "Earned"
        progress != null -> "${count(progress.first)}/${count(progress.second)}"
        else -> info.goal
    }
    // Four to a row: above 130% a name broke inside a word ("Perfec/t 5"). The sheet behind a tap grows freely.
    FontCap { Column(modifier.clip(RoundedCornerShape(10.dp)).clickable(role = Role.Button, onClickLabel = "Open ${info.title}", onClick = open)
        .padding(vertical = 6.dp, horizontal = 2.dp)
        .clearAndSetSemantics { contentDescription = info.title + (if (earned) ", earned. " else ", locked. ") + info.howTo +
            (progress?.let { " " + progressText(info.id, it) + "." } ?: "") },
        horizontalAlignment = Alignment.CenterHorizontally, verticalArrangement = Arrangement.spacedBy(3.dp)) {
        BadgeIcon(info, earned, 54.dp)
        Text(info.title, style = MaterialTheme.typography.labelMedium.copy(fontWeight = androidx.compose.ui.text.font.FontWeight.Bold),
            color = if (earned) Ink.ink else Ink.inkSoft, textAlign = TextAlign.Center, maxLines = 2, overflow = TextOverflow.Ellipsis)
        if (progress != null) ProgressTrack(progress.first.toFloat() / progress.second, Modifier.width(46.dp), 4)
        Text(caption, style = MaterialTheme.typography.labelSmall, color = Ink.inkSoft, textAlign = TextAlign.Center,
            maxLines = 2, overflow = TextOverflow.Ellipsis)
    } }
}

/** The emblem a badge unlocks for the coin avatar, if any. */
private fun emblemFor(badgeId: String) = AvatarArt.earned.entries.firstOrNull { it.value == badgeId }?.key

/** One badge up close: the pin, what it takes, how far along you are and how many players have it. */
@OptIn(ExperimentalMaterial3Api::class)
@Composable internal fun BadgeSheet(info: BadgeInfo, player: Player, close: () -> Unit) {
    val earned = info.id in player.badges
    ModalBottomSheet(onDismissRequest = close, containerColor = Ink.paper, contentColor = Ink.ink) {
        // Scrolls: at a large system font the text is taller than the sheet.
        Column(Modifier.fillMaxWidth().verticalScroll(androidx.compose.foundation.rememberScrollState())
            .padding(start = 24.dp, end = 24.dp, bottom = 28.dp),
            horizontalAlignment = Alignment.CenterHorizontally, verticalArrangement = Arrangement.spacedBy(12.dp)) {
            BadgeIcon(info, true, 120.dp, Modifier.alpha(if (earned) 1f else .38f))
            Text(info.title, style = cardStyle.copy(fontSize = 32.sp, lineHeight = 34.sp), color = Ink.ink, textAlign = TextAlign.Center)
            if (earned) Tag("Earned") else Tag("Locked", Ink.paperShade, Ink.inkSoft)
            Text(if (earned) info.done else info.howTo, style = MaterialTheme.typography.bodyLarge, color = Ink.ink, textAlign = TextAlign.Center)
            player.progress[info.id]?.takeIf { !earned }?.let { p ->
                Column(Modifier.fillMaxWidth(), verticalArrangement = Arrangement.spacedBy(6.dp)) {
                    ProgressTrack(p.first.toFloat() / p.second, Modifier.fillMaxWidth(), 8)
                    Text(progressText(info.id, p), style = MaterialTheme.typography.titleSmall, color = Ink.ink)
                }
            }
            player.rarity[info.id]?.let {
                Text(if (it >= 100) "Every player has it" else "Held by $it% of players", style = MaterialTheme.typography.bodyMedium, color = Ink.inkSoft)
            }
            emblemFor(info.id)?.let { emblem ->
                Row(Modifier.fillMaxWidth().clip(RoundedCornerShape(12.dp)).background(Ink.paperShade).padding(10.dp),
                    horizontalArrangement = Arrangement.spacedBy(10.dp), verticalAlignment = Alignment.CenterVertically) {
                    CoinPreview(emblem, AvatarArt.resolve(player.address, player.avatar).second, 40)
                    Text(if (earned) "Unlocked a coin for your profile: the ${emblem}." else "Unlocks a coin for your profile: the ${emblem}.",
                        style = MaterialTheme.typography.bodySmall, color = Ink.ink)
                }
            }
        }
    }
}

/**
 * Home, once: badges the player holds that this phone hasn't shown yet. On the first run of 0.9.5 that is
 * the thirteen newer ones earned from past games; later, ones that came without a result screen (a share,
 * a challenge sent). Badges already celebrated on a result are left out.
 */
@Composable internal fun BadgeNewsPanel(controller: GameSession, player: Player, open: () -> Unit) {
    val context = LocalContext.current
    val prefs = remember { context.getSharedPreferences("cap_duel_badges", android.content.Context.MODE_PRIVATE) }
    val key = "seen_" + player.address
    var news by remember(player.address) { mutableStateOf<List<String>>(emptyList()) }
    LaunchedEffect(player.address, player.badges) {
        val seen = prefs.getStringSet(key, null)
        val first = setOf("first", "perfect", "on_fire", "streak_3", "streak_7", "podium", "meme_lord", "quick_draw", "endless_10", "rival", "genesis")
        val fresh = player.badges.filter { it !in (seen ?: first) && it !in controller.celebrated && badge(it) != null }
        if (fresh.isNotEmpty()) news = (news + fresh).distinct()
        prefs.edit().putStringSet(key, player.badges.toSet() + (seen ?: emptySet())).apply()
    }
    val infos = news.mapNotNull(::badge)
    if (infos.isEmpty()) return
    PaperPanel(Modifier.semantics { liveRegion = LiveRegionMode.Polite }, edge = Ink.signal) {
        Row(verticalAlignment = Alignment.CenterVertically) {
            Tag(if (infos.size == 1) "New badge" else "${infos.size} new badges")
            Spacer(Modifier.weight(1f))
            ChipAction("Dismiss", CapGlyph.Close, onPaper = true, compact = true) { news = emptyList() }
        }
        Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.spacedBy(8.dp)) {
            infos.take(5).forEach { BadgeIcon(it, true, 48.dp) }
            if (infos.size > 5) Text("+${infos.size - 5}", style = cardStyle.copy(fontSize = 22.sp), color = Ink.ink,
                modifier = Modifier.align(Alignment.CenterVertically))
        }
        Text(infos.joinToString(" · ") { it.title }, style = MaterialTheme.typography.bodySmall, color = Ink.inkSoft)
        SecondaryAction("See your badges", onPaper = true) { news = emptyList(); open() }
    }
}

/** Under a result that earned nothing new: the closest counted badge. */
@Composable internal fun NextBadgeLine(player: Player?) {
    val (info, p) = player?.let(::nextBadge) ?: return
    Row(Modifier.fillMaxWidth().semantics(mergeDescendants = true) { }, horizontalArrangement = Arrangement.spacedBy(10.dp),
        verticalAlignment = Alignment.CenterVertically) {
        BadgeIcon(info, false, 30.dp)
        Column(Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(4.dp)) {
            Text("Next badge: ${info.title} · ${progressText(info.id, p)}", style = MaterialTheme.typography.bodySmall, color = Ink.onMatSoft)
            Box(Modifier.fillMaxWidth().height(4.dp).clip(RoundedCornerShape(4.dp)).background(Ink.matLine)) {
                Box(Modifier.fillMaxHeight().fillMaxWidth((p.first.toFloat() / p.second).coerceIn(0f, 1f)).clip(RoundedCornerShape(4.dp))
                    .background(Ink.signal))
            }
        }
    }
}

/**
 * Under the score card when the game just earned something: one line of pins and their names. Several open into
 * a list in place. (Until 0.9.6 this was a panel above the card: a newcomer's four badges pushed the score and
 * every button off the first screen.)
 */
@Composable internal fun NewBadgeStrip(ids: List<String>) {
    val earned = ids.mapNotNull(::badge)
    if (earned.isEmpty()) return
    val one = earned.singleOrNull()
    var open by rememberSaveable(ids) { mutableStateOf(false) }
    val names = earned.joinToString(", ") { it.title }
    Column(Modifier.fillMaxWidth().paper(RoundedCornerShape(16.dp), 6.dp, Ink.signal).animateContentSize()
        .semantics { liveRegion = LiveRegionMode.Polite }) {
        Row(Modifier.fillMaxWidth().heightIn(min = 56.dp)
            .then(if (one != null) Modifier.semantics(mergeDescendants = true) { }
                else Modifier.clickable(role = Role.Button, onClickLabel = if (open) "hide the list" else "show the list") { open = !open }
                    .clearAndSetSemantics { contentDescription = "${earned.size} new badges: $names" })
            .padding(horizontal = 14.dp, vertical = 9.dp),
            horizontalArrangement = Arrangement.spacedBy(12.dp), verticalAlignment = Alignment.CenterVertically) {
            // Pins overlap like cards held in a hand; three show, the count says the rest.
            Row(horizontalArrangement = Arrangement.spacedBy((-8).dp)) { earned.take(3).forEach { BadgeIcon(it, true, 38.dp) } }
            Column(Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(1.dp)) {
                Text(if (one != null) "New badge: ${one.title}" else "${earned.size} new badges",
                    style = MaterialTheme.typography.titleMedium, color = Ink.ink)
                Text(one?.done ?: earned.joinToString(" · ") { it.title }, style = MaterialTheme.typography.bodySmall, color = Ink.inkSoft,
                    maxLines = if (one != null) 3 else 1, overflow = TextOverflow.Ellipsis)
            }
            if (one == null) CapIcon(CapGlyph.Chevron, Modifier.size(20.dp).graphicsLayer { rotationZ = if (open) -90f else 90f }, Ink.inkSoft)
        }
        if (open) {
            HorizontalDivider(color = Ink.foil)
            Column(Modifier.padding(horizontal = 14.dp, vertical = 10.dp), verticalArrangement = Arrangement.spacedBy(10.dp)) {
                earned.forEach { info ->
                    Row(Modifier.semantics(mergeDescendants = true) { }, horizontalArrangement = Arrangement.spacedBy(12.dp),
                        verticalAlignment = Alignment.CenterVertically) {
                        BadgeIcon(info, true, 44.dp)
                        Column(Modifier.weight(1f)) {
                            Text(info.title, style = MaterialTheme.typography.titleMedium, color = Ink.ink)
                            Text(info.done, style = MaterialTheme.typography.bodySmall, color = Ink.inkSoft)
                        }
                    }
                }
            }
        }
    }
}

/** Under the Daily Duel: the other three ways to play, as a row of small cards. */
@Composable internal fun ModeTiles(controller: GameSession) {
    Column(verticalArrangement = Arrangement.spacedBy(8.dp)) {
        Text("MORE WAYS TO PLAY", style = tagStyle, color = Ink.onMatSoft, modifier = Modifier.semantics { heading() })
        FontCap { Row(Modifier.fillMaxWidth().height(androidx.compose.foundation.layout.IntrinsicSize.Max),
            horizontalArrangement = Arrangement.spacedBy(8.dp)) {
            ModeTile("Free play", "Five duels", Modifier.weight(1f), !controller.busy, { FreeCover() }) { controller.play("free") }
            ModeTile("Meme only", "Meme tokens", Modifier.weight(1f), !controller.busy, { MemeCover() }) {
                controller.play("free", "meme")
            }
            ModeTile("Endless", "Until a miss", Modifier.weight(1f), !controller.busy, { EndlessCover() }) {
                controller.play("free", "endless")
            }
        } }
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
    val challenge = controller.challenge
    if (challenge == null) {
        // Loading: the bar at the top says it. A link that leads nowhere, or a request that failed, gets the way back.
        if (controller.challengeMissing) {
            PaperPanel {
                Text("This link doesn’t open a challenge", style = MaterialTheme.typography.headlineSmall, color = Ink.ink)
                BodyText("It may be mistyped, or the game behind it is gone. Ask your friend to send the challenge again.", Ink.inkSoft)
            }
            PrimaryAction("Back to Play", !controller.busy, onClick = controller::goHome)
        } else if (!controller.busy) SecondaryAction("Back to Play", onClick = controller::goHome)
        return
    }
    val creator = who(challenge.creator.displayName, challenge.creator.address)
    PaperPanel(edge = Ink.signal) {
        Tag(if (challenge.kind == "meme") "Meme only" else "Free play")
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
        // A game of your own is unfinished: it comes first, and its result brings you back to this challenge.
        controller.home?.active != null -> {
            BodyText("You have a game in progress. Finish it first: $creator’s challenge will be waiting on its result.", Ink.onMat)
            PrimaryAction("Finish my game first", !controller.busy, onClick = controller::finishFirst)
        }
        else -> PrimaryAction("Accept challenge", !controller.busy, onClick = controller::acceptChallenge)
    }
    if (challenge.plays.isNotEmpty()) {
        Text("Results", style = MaterialTheme.typography.headlineSmall, color = Ink.onMat, modifier = Modifier.semantics { heading() })
        PaperPanel {
            ScoreLine(if (challenge.own) "You (sent it)" else "$creator (sent it)", challenge.creator.score, challenge.creator.points, true)
            HorizontalDivider(color = Ink.foil)
            challenge.plays.forEach { play ->
                val me = play.address == controller.address
                ScoreLine(if (me) "You" else who(play.displayName, play.address), play.score, play.points, play.points > challenge.creator.points)
            }
        }
    }
    SecondaryAction(if (controller.challengeFrom == View.Challenges) "All challenges" else "Back to Play", !controller.busy,
        onClick = controller::back)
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
            // Two lines: at a large font one line kept the name and cut "challenged you".
            Text("$from challenged you", style = MaterialTheme.typography.titleMedium, color = Ink.ink,
                maxLines = 2, overflow = TextOverflow.Ellipsis)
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
    CenteredChip("Notify me when they play", CapGlyph.Bell, onPaper = true) { ask.launch(android.Manifest.permission.POST_NOTIFICATIONS) }
}

/**
 * The two challenge windows are a sheet of the game's paper with the game's own buttons. Until 0.9.6 they
 * were stock Material dialogs: rounded grey buttons and a text "Cancel" next to a game of printed ones.
 */
@Composable private fun PaperDialog(title: String, dismiss: () -> Unit, content: @Composable ColumnScope.() -> Unit) {
    androidx.compose.ui.window.Dialog(onDismissRequest = dismiss) {
        Column(Modifier.fillMaxWidth().paper(RoundedCornerShape(18.dp), 16.dp)
            .verticalScroll(androidx.compose.foundation.rememberScrollState()).padding(18.dp),
            verticalArrangement = Arrangement.spacedBy(12.dp)) {
            Text(title, style = MaterialTheme.typography.headlineMedium, color = Ink.ink, modifier = Modifier.semantics { heading() })
            content()
        }
    }
}

/** A friend's .skr name or nickname, typed on paper. */
@Composable private fun FriendField(value: String, change: (String) -> Unit, enabled: Boolean, error: Boolean,
    action: androidx.compose.ui.text.input.ImeAction, go: () -> Unit) {
    OutlinedTextField(
        value = value, onValueChange = change, singleLine = true, modifier = Modifier.fillMaxWidth(),
        // The server finds a player by .skr name or by nickname; "name" alone sent people looking for a .skr.
        enabled = enabled, label = { Text("Friend’s .skr or nickname") }, shape = RoundedCornerShape(12.dp),
        placeholder = { Text("name.skr") }, isError = error,
        keyboardOptions = androidx.compose.foundation.text.KeyboardOptions(
            keyboardType = androidx.compose.ui.text.input.KeyboardType.Uri, imeAction = action),
        keyboardActions = androidx.compose.foundation.text.KeyboardActions(onGo = { go() }, onSend = { go() }),
        colors = OutlinedTextFieldDefaults.colors(focusedBorderColor = Ink.mat, focusedLabelColor = Ink.mat, unfocusedBorderColor = Ink.inkSoft,
            unfocusedLabelColor = Ink.inkSoft, unfocusedPlaceholderColor = Ink.inkSoft, focusedPlaceholderColor = Ink.inkSoft,
            cursorColor = Ink.mat, focusedTextColor = Ink.ink, unfocusedTextColor = Ink.ink,
            errorBorderColor = Ink.redInk, errorLabelColor = Ink.redInk, errorCursorColor = Ink.redInk, errorTextColor = Ink.ink),
    )
}

/** The line under the field: what happens next, or what went wrong. */
@Composable private fun FieldNote(error: String?, help: String) {
    Text(error ?: help, color = if (error == null) Ink.inkSoft else Ink.redInk, style = MaterialTheme.typography.bodySmall,
        modifier = Modifier.semantics { liveRegion = LiveRegionMode.Polite })
}

// A notification reaches only a friend who allowed them: the promise says so.
private const val FRIEND_SEES = "They’ll see it in Cap Duel, and get a notification if they’ve allowed them."

/** "Challenge a friend" before a game: their .skr first, then five duels whose score they get to beat. */
@Composable internal fun FriendFinderDialog(controller: GameSession) {
    if (!controller.findingFriend) return
    val context = LocalContext.current
    var draft by rememberSaveable { mutableStateOf("") }
    val find = { controller.findFriend(draft) }
    PaperDialog("Challenge a friend", controller::closeFriendFinder) {
        FriendField(draft, { draft = it }, !controller.busy, controller.findError != null, androidx.compose.ui.text.input.ImeAction.Go, find)
        FieldNote(controller.findError, "Play five duels, then send them your score to beat. $FRIEND_SEES")
        PrimaryAction(if (controller.busy) "Checking…" else "Play", !controller.busy, onClick = find)
        // The error points at a link ("…or send a link instead"): here it is. A friend without Cap Duel gets the app first.
        if (controller.findError != null) CenteredChip(if (controller.friendMissing) "Send them the app" else "Send app link", CapGlyph.Share,
            !controller.busy, onPaper = true) { controller.closeFriendFinder(); shareInvite(context) }
        SecondaryAction("Cancel", !controller.busy, onPaper = true, onClick = controller::closeFriendFinder)
    }
}

/** "Challenge a friend": type their .skr and send, or share a link with anyone. Errors and the sent state stay here. */
@Composable internal fun InviteDialog(controller: GameSession) {
    val match = controller.inviting ?: return
    val context = LocalContext.current
    val sent = controller.invited
    var draft by rememberSaveable(match.id) { mutableStateOf("") }
    val send = { controller.sendInvite(match, draft) }
    PaperDialog(if (sent != null) "Challenge sent" else "Challenge a friend", controller::closeInvite) {
        if (sent != null) {
            Text("${who(sent.displayName, sent.address)} will find it on their Cap Duel home screen: your ${match.score}/5 " +
                "(${match.points} pts) to beat. Their score shows up in Challenges.",
                style = MaterialTheme.typography.bodyMedium, color = Ink.inkSoft,
                modifier = Modifier.semantics { liveRegion = LiveRegionMode.Polite })
            NotifyMeAction()
            PrimaryAction("Done", !controller.busy, onClick = controller::closeInvite)
            return@PaperDialog
        }
        // Players you already duel with: one tap sends this game to them.
        val rivals = controller.recentRivals
        if (rivals.isNotEmpty()) {
            Text("RECENT RIVALS", style = tagStyle, color = Ink.inkSoft)
            androidx.compose.foundation.layout.FlowRow(horizontalArrangement = Arrangement.spacedBy(8.dp),
                verticalArrangement = Arrangement.spacedBy(8.dp)) {
                rivals.forEach { rival ->
                    val name = who(rival.displayName, rival.address)
                    Text(name, style = MaterialTheme.typography.labelLarge, color = Ink.ink, maxLines = 1,
                        modifier = Modifier.heightIn(min = 48.dp).clip(RoundedCornerShape(10.dp))
                            .border(1.5.dp, Ink.ink, RoundedCornerShape(10.dp))
                            .clickable(enabled = !controller.busy, role = androidx.compose.ui.semantics.Role.Button,
                                onClickLabel = "Send to $name") { controller.sendInvite(match, toAddress = rival.address) }
                            .wrapContentHeight().padding(horizontal = 12.dp, vertical = 10.dp))
                }
            }
        }
        FriendField(draft, { draft = it }, !controller.busy, controller.inviteError != null, androidx.compose.ui.text.input.ImeAction.Send, send)
        FieldNote(controller.inviteError, "The same five duels, ten seconds each. $FRIEND_SEES")
        PrimaryAction(if (controller.busy) "Sending…" else "Send", !controller.busy, onClick = send)
        // Always in reach, also when the name was not found: anyone with the link can play.
        CenteredChip("Share a link instead", CapGlyph.Share, !controller.busy, onPaper = true) {
            controller.closeInvite()
            controller.challengeFriend(match) { link -> shareChallenge(context, link, match.score, match.points, match.kind) }
        }
        SecondaryAction("Cancel", !controller.busy, onPaper = true, onClick = controller::closeInvite)
    }
}
