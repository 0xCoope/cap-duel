package com.cooper.seekermarketcap

import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.graphicsLayer
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.clearAndSetSemantics
import androidx.compose.ui.semantics.heading
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import java.time.Duration
import java.time.Instant

/**
 * The Challenges tab (0.9.4): one place for duels with people. First every open challenge sent
 * to you (Play or Decline), then each one you sent, one row per friend with where it stands.
 * Until 0.9.3 only three incoming ones fit on Home and the sent ones sat at the foot of the
 * profile under their codes, with no word on who they went to.
 */
@Composable internal fun ChallengesScreen(controller: GameSession) {
    val context = LocalContext.current
    FriendFinderDialog(controller)
    TopBar()
    Title("Challenges")
    val incoming = controller.challengeInbox ?: controller.home?.incoming.orEmpty()
    val sent = controller.sentChallenges
    val enabled = !controller.busy
    val rows = sent?.let(::sentRows)
    val actions = @Composable {
        ChipRow {
            ChipAction("From the board", CapGlyph.Trophy, enabled, modifier = Modifier.weight(1f)) { controller.board(Period.All) }
            ChipAction("Send app link", CapGlyph.Share, enabled, modifier = Modifier.weight(1f)) { shareInvite(context) }
        }
    }
    if (incoming.isEmpty() && rows != null && rows.isEmpty()) {
        NoChallenges()
        PrimaryAction("New challenge", enabled, onClick = controller::openFriendFinder)
        actions()
        return
    }

    Heading("For you", incoming.size)
    if (incoming.isEmpty()) BodyText("Nothing waiting for you. When someone challenges you, it lands here.")
    else incoming.forEach { item ->
        IncomingCard(item, enabled, play = { controller.playIncoming(item) }, decline = { controller.decline(item) })
    }
    // The one yellow action, unless a challenge to answer already holds the screen.
    if (incoming.isEmpty()) PrimaryAction("New challenge", enabled, onClick = controller::openFriendFinder)
    else SecondaryAction("New challenge", enabled, onClick = controller::openFriendFinder)
    actions()

    Heading("Sent", null)
    when {
        rows == null -> Unit  // the first load: the progress bar at the top says it
        rows.isEmpty() -> BodyText("Challenges you send show up here, with who played and who won.")
        else -> rows.forEach { row ->
            val open = { controller.openChallenge(row.challenge.code) }
            SentRow(row.challenge, row.rival, enabled, open)
        }
    }
}

private class SentItem(val challenge: Challenge, val rival: SentInvite)

/**
 * One row per rival, always named (0.9.4, Dima: "say who it's against"): everyone a challenge went to
 * by name, then everyone who took it from its link. A link no one has played has no rival yet and is
 * left out (Dima chose to hide them: most are results shared with "Share"); it shows up, named, once
 * someone plays it.
 */
private fun sentRows(sent: List<Challenge>): List<SentItem> = sent.flatMap { c ->
    c.invites.map { SentItem(c, it) } + c.plays.filter { play -> c.invites.none { it.address == play.address } }
        .map { SentItem(c, SentInvite(it.address, it.displayName, "played", it.score, it.points, viaLink = true, avatar = it.avatar)) }
}

@Composable private fun Heading(text: String, count: Int?) {
    Row(Modifier.padding(top = 4.dp), horizontalArrangement = Arrangement.spacedBy(8.dp), verticalAlignment = Alignment.CenterVertically) {
        Text(text, style = MaterialTheme.typography.headlineSmall, color = Ink.onMat, modifier = Modifier.semantics { heading() })
        if (count != null && count > 0) Tag("$count", Ink.onMat, Ink.ink)
    }
}

/** "6 days left": a challenge lives a week. */
internal fun timeLeft(expiresAt: String?): String? {
    val end = runCatching { Instant.parse(expiresAt) }.getOrNull() ?: return null
    val hours = Duration.between(Instant.now(), end).toHours()
    return when {
        hours < 1 -> "Ends within the hour"
        hours < 24 -> "${hours}h left"
        else -> ((hours + 23) / 24).let { days -> if (days == 1L) "1 day left" else "$days days left" }
    }
}

/**
 * Nobody has challenged you and you have sent nothing: two cards face down across the VS seal, waiting for
 * a rival. Until 0.9.6 the empty tab was two paragraphs on a bare mat.
 */
@Composable private fun NoChallenges() {
    Box(Modifier.fillMaxWidth().padding(top = 10.dp, bottom = 2.dp).clearAndSetSemantics {}, contentAlignment = Alignment.Center) {
        Row(horizontalArrangement = Arrangement.spacedBy(30.dp)) {
            CardBack(Modifier.size(108.dp, 150.dp).graphicsLayer { rotationZ = -5f }, monogram = 28.sp, corner = 14.dp)
            CardBack(Modifier.size(108.dp, 150.dp).graphicsLayer { rotationZ = 5f }, monogram = 28.sp, corner = 14.dp, frame = Ink.foil)
        }
        VsSeal()
    }
    Text("No duels with friends yet", style = MaterialTheme.typography.headlineSmall, color = Ink.onMat,
        modifier = Modifier.semantics { heading() })
    BodyText("Play five duels and send a friend your score to beat. A challenge sent to you lands here too.", Ink.onMat)
}

/** A challenge waiting for you: who, the score to beat, the time left, Decline and Play. */
@Composable private fun IncomingCard(item: IncomingChallenge, enabled: Boolean, play: () -> Unit, decline: () -> Unit) {
    val from = who(item.from.displayName, item.from.address)
    Column(Modifier.fillMaxWidth().paper(RoundedCornerShape(16.dp), 6.dp, Ink.signal).padding(13.dp),
        verticalArrangement = Arrangement.spacedBy(10.dp)) {
        Row(Modifier.semantics(mergeDescendants = true) {}, horizontalArrangement = Arrangement.spacedBy(11.dp),
            verticalAlignment = Alignment.CenterVertically) {
            WalletAvatar(item.from.address, 40, item.from.avatar)
            Column(Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(3.dp)) {
                Text("$from challenged you", style = MaterialTheme.typography.titleMedium, color = Ink.ink,
                    maxLines = 1, overflow = TextOverflow.Ellipsis)
                Text("${item.from.score}/5 · ${item.from.points} pts to beat" + if (item.kind == "meme") " · Meme only" else "",
                    style = MaterialTheme.typography.bodySmall, color = Ink.inkSoft)
            }
        }
        Row(horizontalArrangement = Arrangement.spacedBy(8.dp), verticalAlignment = Alignment.CenterVertically) {
            Text(if (item.gameId != null) "You started it" else timeLeft(item.expiresAt).orEmpty(),
                style = MaterialTheme.typography.bodySmall, color = Ink.inkSoft, modifier = Modifier.weight(1f))
            if (item.gameId == null) ChipAction("Decline", CapGlyph.Close, enabled, onPaper = true,
                clickLabel = "Decline $from’s challenge", onClick = decline)
            Row(Modifier.heightIn(min = 48.dp).clip(RoundedCornerShape(12.dp)).background(Ink.mat)
                .clickable(enabled = enabled, role = Role.Button, onClickLabel = "Play $from’s challenge", onClick = play)
                .padding(horizontal = 18.dp), horizontalArrangement = Arrangement.spacedBy(7.dp),
                verticalAlignment = Alignment.CenterVertically) {
                CapIcon(CapGlyph.Arena, Modifier.size(18.dp), Ink.onMat)
                Text(if (item.gameId != null) "Resume" else "Play", style = MaterialTheme.typography.labelLarge, color = Ink.onMat)
            }
        }
    }
}

/** How a friend's try stands, as a tag: yellow when you won, red when they did, grey otherwise. */
private data class Verdict(val label: String, val background: Color, val ink: Color, val detail: String)

private fun verdict(challenge: Challenge, invite: SentInvite): Verdict {
    val mine = challenge.creator.points
    val theirs = invite.points ?: 0
    return when (invite.status) {
        "played" -> {
            val line = "${invite.score ?: 0}/5 · $theirs pts vs your $mine" + if (invite.viaLink) " · via link" else ""
            when {
                theirs > mine -> Verdict("They won", Ink.redInk, Ink.onMat, line)
                theirs < mine -> Verdict("You won", Ink.signal, Ink.ink, line)
                else -> Verdict("Tie", Ink.paperShade, Ink.ink, line)
            }
        }
        "playing" -> Verdict("Playing", Ink.paperShade, Ink.ink, "Playing now · your $mine pts to beat")
        "declined" -> Verdict("Declined", Ink.paperShade, Ink.inkSoft, "Passed on your $mine pts")
        "expired" -> Verdict("Expired", Ink.paperShade, Ink.inkSoft, "Didn’t play within the week")
        else -> Verdict("Waiting", Ink.paperShade, Ink.ink,
            listOfNotNull("Your ${challenge.creator.score}/5 · $mine pts", timeLeft(challenge.expiresAt)).joinToString(" · "))
    }
}

@Composable private fun SentLine(enabled: Boolean, open: () -> Unit, content: @Composable RowScope.() -> Unit) {
    Row(Modifier.fillMaxWidth().paper(RoundedCornerShape(14.dp), 4.dp)
        .clickable(enabled = enabled, role = Role.Button, onClickLabel = "Open the challenge", onClick = open)
        .heightIn(min = 64.dp).padding(horizontal = 13.dp, vertical = 9.dp),
        horizontalArrangement = Arrangement.spacedBy(11.dp), verticalAlignment = Alignment.CenterVertically, content = content)
}

/** One friend you challenged by name: who, how it went, and a status tag. */
@Composable private fun SentRow(challenge: Challenge, invite: SentInvite, enabled: Boolean, open: () -> Unit) {
    val v = verdict(challenge, invite)
    SentLine(enabled, open) {
        WalletAvatar(invite.address, 36, invite.avatar)
        Column(Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(3.dp)) {
            Text(who(invite.displayName, invite.address), style = MaterialTheme.typography.titleSmall, color = Ink.ink,
                maxLines = 1, overflow = TextOverflow.Ellipsis)
            Text(v.detail, style = MaterialTheme.typography.bodySmall, color = Ink.inkSoft, maxLines = 1, overflow = TextOverflow.Ellipsis)
        }
        Tag(v.label, v.background, v.ink)
        CapIcon(CapGlyph.Chevron, Modifier.size(15.dp), Ink.inkSoft)
    }
}
