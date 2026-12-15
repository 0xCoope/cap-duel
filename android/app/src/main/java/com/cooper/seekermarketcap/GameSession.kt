package com.cooper.seekermarketcap

import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.setValue
import androidx.compose.runtime.snapshotFlow
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.delay
import kotlinx.coroutines.flow.first
import kotlinx.coroutines.launch
import java.util.UUID

internal enum class View { Home, Play, Board, Profile, Review, Settings, Challenge, Challenges }

/** A challenge waiting behind the player's own unfinished game [afterGame]; [from] is who sent it, ready to print. */
internal data class QueuedChallenge(val code: String, val from: String, val afterGame: String)

internal class GameSession(
    private val api: MarketApi, val address: String, private val scope: CoroutineScope,
    private val onExpired: () -> Unit
) {
    var view by mutableStateOf(View.Home); private set
    var home by mutableStateOf<HomeInfo?>(null); private set
    var game by mutableStateOf<Match?>(null); private set
    var busy by mutableStateOf(false); private set
    var issue by mutableStateOf<String?>(null); private set
    var pendingChoice by mutableStateOf<String?>(null); private set
    /** The pick could not be sent yet and is going out again (the question screen says so instead of "Locking in"). */
    var resending by mutableStateOf(false); private set
    /** A question or its reveal is on screen: the tabs are hidden, and a challenge link waits for the result. */
    val midGame get() = view == View.Play && game?.phase.let { it == "question" || it == "reveal" }
    var period by mutableStateOf(Period.Day); private set
    var standings by mutableStateOf<Rankings?>(null); private set
    var player by mutableStateOf<Player?>(null); private set
    var editingName by mutableStateOf(false); private set
    var nameError by mutableStateOf<String?>(null); private set
    var history by mutableStateOf<HistoryPage?>(null); private set
    var review by mutableStateOf<Review?>(null); private set
    /** The challenge opened from a link or a list, and the Challenges tab (0.9.4): every open one sent to you, and the ones you sent. */
    var challenge by mutableStateOf<Challenge?>(null); private set
    var challengeInbox by mutableStateOf<List<IncomingChallenge>?>(null); private set
    var sentChallenges by mutableStateOf<List<Challenge>?>(null); private set
    /** Where a challenge was opened from: the Challenges tab takes you back there, anything else Home. */
    var challengeFrom by mutableStateOf(View.Home); private set
    /** The opened link leads to no challenge (mistyped, or its game is gone): the screen says so and offers the way back. */
    var challengeMissing by mutableStateOf(false); private set
    /** A challenge taken while a game of your own was unfinished: it waits, and that game's result offers it again. */
    var queuedChallenge by mutableStateOf<QueuedChallenge?>(null); private set
    /** Badges first earned in the game that just ended, shown once on its result. */
    var freshBadges by mutableStateOf<List<String>>(emptyList()); private set
    /** Badges already shown on a result this session, so Home doesn't announce them again (0.9.5). */
    val celebrated = mutableSetOf<String>()
    /** The coin picker is open on the own profile (0.9.5); [avatarError] is why the coin was not saved, shown inside it. */
    var pickingAvatar by mutableStateOf(false); private set
    var avatarError by mutableStateOf<String?>(null); private set
    /** A note under the "Use my Seeker ID name" button: why the wallet's name couldn't be used. */
    var seekerNote by mutableStateOf<String?>(null); private set
    /** The finished game being sent to a friend by name, the error to show, and who got it. */
    var inviting by mutableStateOf<Match?>(null); private set
    var inviteError by mutableStateOf<String?>(null); private set
    var invited by mutableStateOf<Friend?>(null); private set
    /** Up to four players you recently traded challenges with, for one-tap sends in the "Challenge a friend" sheet. */
    var recentRivals by mutableStateOf<List<Friend>>(emptyList()); private set
    /** The "Challenge a friend" sheet opened before a game: its error, and whether the friend has no Cap Duel yet. */
    var findingFriend by mutableStateOf(false); private set
    var findError by mutableStateOf<String?>(null); private set
    var friendMissing by mutableStateOf(false); private set
    /** A player picked on the leaderboard: the next finished game goes to them. */
    var rivalTarget by mutableStateOf<Friend?>(null); private set
    private var profileFrom = View.Home
    private var reviewFrom = View.Profile
    val navigationRoot: View
        get() = when (if (view == View.Review) reviewFrom else view) {
            View.Board -> View.Board
            View.Challenges -> View.Challenges
            View.Challenge -> if (challengeFrom == View.Challenges) View.Challenges else View.Home
            View.Settings -> View.Profile
            View.Profile -> if (profileFrom == View.Board && player?.address != address) View.Board else View.Profile
            else -> View.Home
        }

    private var actionToRetry: (() -> Unit)? = null
    /** The banner's "Try again" has something to repeat (an action that ended with its own message has not). */
    var canRetry by mutableStateOf(false); private set
    private val startKeys = mutableMapOf<String, String>()
    /** This round's answer is on its way, or failed to get there: the cards stay as played until it lands. */
    var answering by mutableStateOf(false); private set
    private var lastVisitDay = -1L
    private fun newDay() = home != null && lastVisitDay != System.currentTimeMillis() / 86_400_000

    private suspend fun recordVisit() {
        val info = api.visit()
        home = info
        lastVisitDay = System.currentTimeMillis() / 86_400_000
    }
    /**
     * One request at a time. On a new UTC day the visit is recorded first, so the server's day and the screen agree;
     * an answer on the clock ([visitFirst] false) goes out at once and the visit follows it.
     */
    private fun run(visitFirst: Boolean = true, action: suspend () -> Unit) {
        if (busy) return
        busy = true
        issue = null
        actionToRetry = { run(visitFirst, action) }
        scope.launch {
            try {
                if (visitFirst && newDay()) recordVisit()
                action()
                actionToRetry = null
                if (!visitFirst && newDay()) try { recordVisit() } catch (e: java.io.IOException) { }
            } catch (e: CancellationException) { throw e
            } catch (e: MarketFailure) {
                // The server says what is wrong in the player's words ("Earn the badge to unlock this emblem.").
                if (e.status == 401) onExpired()
                else issue = e.explanation?.takeIf { e.status in 400..499 || e.status == 503 } ?: when (e.status) {
                    403 -> "That isn’t available yet."
                    503 -> "Market data is updating. Try again in a minute."
                    else -> "The server couldn’t confirm your request. Try again."
                }
            } catch (e: java.io.IOException) {
                issue = if (BuildConfig.LOCAL_GATEWAY) {
                    "Can’t reach the game server. Connect to the same Wi-Fi as your Mac and try again."
                } else "Can’t reach the game server. Check your connection and try again."
            } catch (e: org.json.JSONException) {
                issue = "Couldn’t read the server response. Try again."
            } catch (e: Exception) {
                // Anything unforeseen ends as a message, not as a crash.
                issue = "Something went wrong. Try again."
            } finally { busy = false; canRetry = actionToRetry != null }
        }
    }
    fun retry() { actionToRetry?.invoke() }
    fun foreground() {
        if (busy || (issue != null && home != null)) return
        run {
            val first = home == null
            recordVisit()
            if (first) {
                home?.active?.let { showGame(it) }
            } else if (view == View.Play) {
                game?.let { showGame(api.getGame(it.id)) }
            }
        }
    }
    private var finishedId: String? = null
    /** True once, right after this game's last round was played here. */
    fun consumeFinish(id: String): Boolean = (finishedId == id).also { if (it) finishedId = null }
    /** True until [consumeFinish] takes it: the result of this game is on screen for the first time. */
    fun justFinished(id: String) = finishedId == id
    private fun showGame(next: Match) {
        val before = game
        if (before?.id == next.id && before.phase != "result" && next.phase == "result") {
            finishedId = next.id
            val held = home?.player?.badges
            freshBadges = if (held != null && next.badges != null) next.badges - held.toSet() else emptyList()
            celebrated += freshBadges
            refreshOwnProgress()
        } else if (before?.id != next.id) freshBadges = emptyList()
        next.badges?.let { badges -> home = home?.let { it.copy(player = it.player.copy(badges = badges)) } }
        game = next
        pendingChoice = null
        resending = false
        answering = false
        view = View.Play
        home = home?.let { it.copy(active = next.takeUnless { g -> g.phase == "result" }, weekly = next.weekly ?: it.weekly) }
    }
    /**
     * Resumes the unfinished game, or starts Free Play ("free") or today's Daily Duel ("daily").
     * [kind] picks the free game: "classic", "meme" (Meme only) or "endless".
     */
    fun play(mode: String = "free", kind: String = "classic") { run { startGame(mode, kind) } }
    /** Resumes your unfinished game, or starts a new one (a retry restores the same game). */
    private suspend fun startGame(mode: String, kind: String) {
        val active = home?.active
        if (active != null) { showGame(api.getGame(active.id)); return }
        val slot = "$mode/$kind"
        val key = startKeys.getOrPut(slot) { UUID.randomUUID().toString() }
        showGame(deal { api.start(key, mode, kind) }); startKeys.remove(slot)
    }
    /**
     * The first duel's ten seconds start on the server the moment the game is dealt. A reply lost on the way
     * used to end in "Try again" with that duel already burnt: now the same request goes again at once (its key
     * brings back the same game), the way the next card is asked for.
     */
    private suspend fun deal(start: suspend () -> Match): Match = resend({ it <= 3 }, pick = false, call = start)
    /** Opens a challenge link: the sender, the score to beat and, once played, everyone's results. */
    fun openChallenge(code: String) {
        if (busy) return
        challengeFrom = if (view == View.Challenges) View.Challenges else View.Home
        enterChallenge(code, begin = false)
    }
    /** Shows the challenge behind [code]; [begin] goes straight into its five duels when they can still be played. */
    private fun enterChallenge(code: String, begin: Boolean) {
        view = View.Challenge
        challenge = null
        challengeMissing = false
        run {
            val open = try { api.challenge(code) } catch (e: MarketFailure) {
                // A link that leads nowhere is nothing to try again: until 0.9.6 it left an empty screen and a
                // "Try again" that asked for the same missing challenge.
                if (e.status != 400 && e.status != 404) throw e
                challengeMissing = true
                return@run
            }
            challenge = open
            if (begin && open.playedGameId == null && !open.expired && !open.own) beginChallenge(open)
        }
    }
    /** Plays the challenge's five pairs. With a game of your own unfinished the screen offers [finishFirst] instead. */
    fun acceptChallenge() {
        val open = challenge ?: return
        if (home?.active != null) { finishFirst(); return }
        run { beginChallenge(open) }
    }
    /**
     * Your unfinished game comes first (the server deals no new game while one is open). The challenge is kept
     * and that game's result offers it again; until 0.9.6 "Accept challenge" opened the old game without a word
     * and nothing led back to the challenge.
     */
    fun finishFirst() {
        val open = challenge ?: return
        val mine = home?.active ?: return
        queuedChallenge = QueuedChallenge(open.code, who(open.creator.displayName, open.creator.address), mine.id)
        play()
    }
    /** "Now play name's challenge" on the result of the game that had to be finished first. */
    fun playQueued() {
        val queued = queuedChallenge ?: return
        if (busy) return
        queuedChallenge = null
        challengeFrom = View.Home
        enterChallenge(queued.code, begin = true)
    }
    private suspend fun beginChallenge(open: Challenge) {
        val slot = "challenge/" + open.code
        val key = startKeys.getOrPut(slot) { UUID.randomUUID().toString() }
        try {
            showGame(deal { api.start(key, "free", open.kind, open.code) }); startKeys.remove(slot)
            if (queuedChallenge?.code == open.code) queuedChallenge = null
        }
        catch (e: MarketFailure) {
            if (e.status !in setOf(404, 409, 410)) throw e
            issue = e.explanation ?: "This challenge can’t be played."
            challenge = runCatching { api.challenge(open.code) }.getOrNull() ?: open
        }
    }
    /** "Play" on a challenge a friend sent by name: straight into its five duels (or back into your game). */
    fun playIncoming(item: IncomingChallenge) {
        if (busy) return
        if (item.gameId != null) { play(); return }
        home?.active?.let { mine ->
            // A game of your own is unfinished: it is played first, with a line on it saying whose challenge is next.
            queuedChallenge = QueuedChallenge(item.code, who(item.from.displayName, item.from.address), mine.id)
            play(); return
        }
        challengeFrom = if (view == View.Challenges) View.Challenges else View.Home
        enterChallenge(item.code, begin = true)
    }
    /** "Challenge" on another player's profile: play a Classic game, then send it to them. */
    fun challengePlayer(friend: Friend) {
        if (busy || friend.address == address || gameInTheWay()) return
        rivalTarget = friend
        play("free", "classic")
    }
    /**
     * A challenge starts with a new game, and the server deals none while one is unfinished. Until 0.9.6 the
     * Challenge buttons opened that old game without a word (a Daily Duel, an Endless run) and nothing was sent.
     */
    private fun gameInTheWay(): Boolean {
        if (home?.active == null) return false
        issue = "You have a game in progress. Finish it first, then send your challenge."
        actionToRetry = null; canRetry = false
        return true
    }
    /** "Challenge a friend" before playing: type their .skr, play five duels, then send them the score to beat. */
    fun openFriendFinder() { if (!busy && !gameInTheWay()) { findingFriend = true; findError = null; friendMissing = false } }
    fun closeFriendFinder() { if (!busy) { findingFriend = false; findError = null; friendMissing = false } }
    fun findFriend(name: String) {
        if (busy) return
        if (name.isBlank()) { findError = "Enter your friend’s .skr or nickname."; return }
        findError = null; friendMissing = false
        run {
            val friend = try { api.findFriend(name.trim()) }
            catch (e: MarketFailure) {
                if (e.status == 401) throw e
                findError = e.explanation ?: "Couldn’t find that player. Try again."
                friendMissing = e.code == "friend_not_playing"
                return@run
            } catch (e: java.io.IOException) { findError = "Couldn’t reach the game server. Try again."; return@run }
            findingFriend = false
            rivalTarget = friend
            startGame("free", "classic")
        }
    }
    /** Opens the "Challenge a friend" sheet for a finished free game. */
    fun openInvite(match: Match) {
        if (busy || !match.challengeable) return
        inviting = match; inviteError = null; invited = null
        // Quietly, outside run{}: the sheet works without them, so a slow or failed fetch changes nothing.
        scope.launch {
            val inbox = try { api.inbox(rivals = true) } catch (e: CancellationException) { throw e } catch (e: Exception) { return@launch }
            // The server lists everyone the player traded challenges with, newest first. Until 0.9.6 the list was
            // put together here from open invites and results on the player's own challenges, so a friend whose
            // challenge had just been played was missing from it.
            recentRivals = (inbox.rivals ?: (inbox.results.map { it.friend } + inbox.incoming.map { it.from })
                .map { Friend(it.address, it.displayName) })
                .filter { it.address.isNotEmpty() && it.address != address }
                .distinctBy { it.address }.take(4)
        }
    }
    fun closeInvite() { if (!busy) { inviting = null; inviteError = null; invited = null } }
    /** Sends the game to a friend by .skr name ([name]) or by wallet ([toAddress]). Errors stay in the sheet. */
    fun sendInvite(match: Match, name: String? = null, toAddress: String? = null) {
        if (busy || !match.challengeable) return
        if (toAddress == null && name.isNullOrBlank()) { inviting = match; inviteError = "Enter your friend’s .skr or nickname."; return }
        inviting = match; inviteError = null; invited = null
        run {
            try {
                val (link, friend) = api.inviteFriend(match.id, name?.trim(), toAddress)
                game = game?.takeIf { it.id == match.id }?.copy(challengeCode = link.code) ?: game
                if (friend.address == rivalTarget?.address) rivalTarget = null
                invited = friend
            } catch (e: MarketFailure) {
                if (e.status == 401) throw e
                inviteError = e.explanation ?: "Couldn’t send the challenge. Try again."
            } catch (e: java.io.IOException) {
                inviteError = "Couldn’t reach the game server. Try again."
            }
        }
    }
    /**
     * "Share": uploads the link preview ([card], drawn off the main thread) and hands the game's link to [share].
     * Offline or on an older server the result is still shared, with the app's page instead of the game's.
     */
    fun shareMatch(match: Match, card: () -> String?, share: (String?) -> Unit) {
        if (!match.completed) return
        run { share(linkFor(match) { card() }) }
    }
    /** "Share" on the home screen once today's Daily Duel is done: loads that game, then shares it like the result does. */
    fun shareToday(card: (Match) -> String?, share: (Match, String?) -> Unit) {
        val id = home?.daily?.gameId ?: return
        run {
            val match = api.getGame(id)
            share(match, linkFor(match) { card(match) })
        }
    }
    private suspend fun linkFor(match: Match, card: () -> String?): String? = try {
        val preview = kotlinx.coroutines.withContext(kotlinx.coroutines.Dispatchers.Default) { card() }
        api.share(match.id, preview).also { link ->
            if (match.challengeable) game = game?.takeIf { it.id == match.id }?.copy(challengeCode = link.code) ?: game
        }.url
    } catch (e: MarketFailure) { if (e.status == 401) throw e; null
    } catch (e: java.io.IOException) { null }
    /** Turns a finished free game into a challenge link and hands it to [share]. */
    fun challengeFriend(match: Match, share: (ChallengeLink) -> Unit) {
        if (!match.challengeable) return
        run {
            val link = api.createChallenge(match.id)
            game = game?.takeIf { it.id == match.id }?.copy(challengeCode = link.code) ?: game
            share(link)
        }
    }
    /** A null coin means the ten seconds ran out. */
    fun choose(coinId: String?) {
        val match = game ?: return
        if (match.phase != "question") return
        if (answering) {
            // The fuse ran out with a pick that never got through (the banner is up): send that pick, not a
            // timeout. The server knows when the round began and decides whether the pick was in time.
            if (coinId == null && !busy) sendAnswer(match, pendingChoice)
            return
        }
        if (busy) return
        answering = true
        pendingChoice = coinId
        sendAnswer(match, coinId)
    }
    /**
     * No network for a moment (a lift, a tunnel): the same pick goes again for as long as the round can still take
     * it. Until 0.9.6 the first failure left the pick unsent and the fuse then sent a timeout over it.
     */
    private fun sendAnswer(match: Match, coinId: String?) = run(visitFirst = false) {
        showGame(resend({ tries -> match.msPastDeadline()?.let { it <= ANSWER_GRACE_MS } ?: (tries <= 3) }) {
            try { api.answer(match.id, match.index, coinId) }
            catch (e: MarketFailure) { if (e.status == 409) api.getGame(match.id) else throw e }
        })
    }
    /**
     * One request of a round, sent again while the network is away, for as long as [worth] says it still matters
     * (it is told how many tries have failed). The server's clock does not wait for the "Try again" banner.
     */
    private suspend fun <T> resend(worth: (Int) -> Boolean, pick: Boolean = true, call: suspend () -> T): T {
        var wait = 400L
        var failures = 0
        while (true) {
            try { return call() }
            catch (e: MarketFailure) { throw e }
            catch (e: java.io.IOException) {
                // Said before giving up as well: a pick that is no longer sent again used to stay under
                // "Locking in your pick…" for good, next to the "Try again" banner.
                if (pick) resending = true
                if (!worth(++failures)) throw e
                delay(wait)
                wait = (wait * 2).coerceAtMost(1600)
            }
        }
    }
    /**
     * Endless, a miss on the very first question: a new run straight from the verdict, with no result screen for
     * a run of zero. A badge the finished game earned shows on Home, as badges earned off the result screen do.
     */
    fun dealAgain() {
        val match = game ?: return
        if (match.phase != "reveal" || !match.endless) return
        run(visitFirst = false) {
            val done = resend({ it <= 4 }) {
                try { api.advance(match.id, match.index) }
                catch (e: MarketFailure) { if (e.status == 409) api.getGame(match.id) else throw e }
            }
            if (done.phase != "result") { showGame(done); return@run }
            home = home?.let { h -> h.copy(active = null, player = done.badges?.let { h.player.copy(badges = it) } ?: h.player) }
            startGame("free", "endless")
        }
    }
    fun next() {
        val match = game ?: return
        if (match.phase != "reveal") return
        run(visitFirst = false) {
            // The next card's ten seconds start on the server when it is dealt: a lost reply is asked for again at once.
            val next = resend({ it <= 4 }) {
                try { api.advance(match.id, match.index) }
                catch (e: MarketFailure) { if (e.status == 409) api.getGame(match.id) else throw e }
            }
            showGame(next)
            // The daily result shows today's rank among all players, so fetch it fresh.
            // An Endless result shows the best run, which lives on the profile.
            // A finished challenge leaves the Challenges count on the tab (0.9.4).
            if (next.phase == "result" && (next.daily || next.endless || next.rival != null)) try { recordVisit() } catch (e: java.io.IOException) { }
        }
    }
    fun goHome() { if (!busy) { view = View.Home; rivalTarget = null; run { recordVisit() } } }
    /** The Challenges tab: what was loaded stays on screen while the fresh lists come in. */
    fun challenges() {
        if (busy) return
        view = View.Challenges
        run {
            val incoming = api.inbox().incoming
            challengeInbox = incoming
            home = home?.copy(incoming = incoming)
            sentChallenges = api.sentChallenges()
        }
    }
    /** "Decline": the challenge leaves your lists; the sender sees "Declined". One already started or gone just refreshes the list. */
    fun decline(item: IncomingChallenge) {
        if (busy || item.gameId != null) return
        run {
            try { api.decline(item.code) }
            catch (e: MarketFailure) { if (e.status !in setOf(404, 409)) throw e }
            val left = { list: List<IncomingChallenge> -> list.filter { it.code != item.code } }
            if (queuedChallenge?.code == item.code) queuedChallenge = null
            challengeInbox = challengeInbox?.let(left)
            home = home?.let { it.copy(incoming = left(it.incoming)) }
        }
    }
    /**
     * The countdown reached 00:00 UTC: a new Daily Duel is waiting. Home shows it, and so does a result left
     * open over midnight (it used to keep counting down "to tomorrow's duel" with today's already dealt).
     */
    fun dayTurned() {
        // run() itself records the visit of a new day first; nothing more is asked for after it.
        if (view == View.Home || (view == View.Play && game?.phase == "result")) run { if (newDay()) recordVisit() }
    }
    /**
     * A challenge link or alert opened while a game is being played. The game is not interrupted: the challenge
     * is queued behind it ("Up next" on the question, "Now play …" on the result). Until 0.9.6 it replaced the
     * result the moment the last duel was answered. False when it could not be queued (no network, or nothing
     * left to play): the caller then opens it once the player has left the game.
     */
    suspend fun queueBehindGame(code: String): Boolean {
        val current = game?.takeIf { midGame } ?: return false
        val open = try { api.challenge(code) } catch (e: CancellationException) { throw e } catch (e: Exception) { return false }
        if (open.own || open.expired || open.playedGameId != null) return false
        queuedChallenge = QueuedChallenge(open.code, who(open.creator.displayName, open.creator.address), current.id)
        return true
    }
    /** Sound, vibration, reminder and sign out, opened from your own profile. */
    fun settings() { if (!busy && player?.address == address) view = View.Settings }
    fun board(next: Period = period) {
        if (busy) return
        if (view != View.Board || period != next) standings = null
        period = next; view = View.Board
        run { standings = api.standings(next, 0) }
    }
    fun moreRankings() {
        val old = standings ?: return
        val offset = old.next ?: return
        run {
            val page = api.standings(period, offset)
            standings = page.copy(rows = (old.rows + page.rows).distinctBy { it.address })
        }
    }
    fun profile(id: String, from: View = view) {
        if (busy) return
        profileFrom = if (from == View.Board) View.Board else View.Home
        view = View.Profile
        player = null; history = null
        run {
            player = api.profile(id)
            history = api.history(id, 0)
        }
    }
    /** Makes the .skr the wallet shared at sign-in the player's name, quietly; a failure leaves the name as it was. */
    fun adoptSeekerName(label: String) {
        scope.launch {
            snapshotFlow { home }.first { it != null }
            if (home?.player?.displayName.equals(label, ignoreCase = true)) return@launch
            if (home?.player?.skrHidden == true) return@launch  // they chose a nickname over their .skr (0.9.1)
            try { applyName(api.setDisplayName(label)) }
            catch (e: CancellationException) { throw e }
            catch (e: Exception) { /* Not a verified Seeker ID, or offline: keep the current name. */ }
        }
    }
    /** After a game: the own profile again, for badge progress ("Next: Regular · 3/5 games"). Quiet on failure. */
    private fun refreshOwnProgress() {
        scope.launch {
            try {
                val fresh = api.profile(address)
                home = home?.let { h -> h.copy(player = fresh.copy(skrHidden = h.player.skrHidden)) }
                if (player?.address == address) player = fresh.copy(skrHidden = player?.skrHidden ?: false)
            } catch (e: CancellationException) { throw e } catch (_: Exception) { }
        }
    }
    fun pickAvatar(open: Boolean) {
        if (open && (busy || player?.address != address)) return
        avatarError = null
        pickingAvatar = open
    }
    /** Saves the coin: an emblem and a plate, or null for the wallet's own. A failure is told inside the picker. */
    fun saveAvatar(emblem: String?, plate: String?) {
        if (busy || player?.address != address) return
        avatarError = null
        run {
            try {
                applyName(api.setAvatar(emblem, plate))
                pickingAvatar = false
            } catch (e: MarketFailure) {
                if (e.status == 401) throw e
                avatarError = e.explanation ?: "Couldn’t save your coin. Try again."
            } catch (e: java.io.IOException) {
                avatarError = "Couldn’t reach the game server. Your coin wasn’t saved."
            }
        }
    }
    private fun applyName(updated: Player) {
        if (player?.address == address) player = updated
        home = home?.copy(player = updated)
    }
    /** "Use my Seeker ID name": asks the wallet for the account's .skr label and claims it. */
    fun useSeekerId(read: suspend () -> Result<String?>) {
        if (busy || player?.address != address) return
        seekerNote = null
        run {
            val label = read().getOrElse { seekerNote = it.message; return@run }
            if (label == null) { seekerNote = "Your wallet didn’t share a .skr name. Type it in instead."; editingName = true; return@run }
            try { applyName(api.setDisplayName(label)) }
            catch (e: MarketFailure) {
                if (e.status == 401) throw e
                seekerNote = e.explanation ?: "Couldn’t confirm $label. Try again."
            }
        }
    }
    fun editName(open: Boolean) {
        if (busy || player?.address != address) return
        nameError = null
        editingName = open
    }

    fun saveName(value: String) {
        if (!editingName || busy || player?.address != address) return
        nameError = null
        run {
            try {
                applyName(api.setDisplayName(value.trim()))
                editingName = false
            } catch (e: MarketFailure) {
                if (e.status == 401) throw e
                nameError = e.explanation ?: "Couldn’t update your display name."
            } catch (e: java.io.IOException) {
                nameError = "Couldn’t reach the game server. Try again."
            }
        }
    }

    fun moreHistory() {
        val old = history ?: return
        val offset = old.next ?: return
        val id = player?.address ?: return
        run {
            val page = api.history(id, offset)
            history = page.copy(games = (old.games + page.games).distinctBy { it.id })
        }
    }
    fun openReview(id: String) {
        if (busy) return
        reviewFrom = view
        view = View.Review; review = null
        run { review = api.review(id) }
    }
    fun back() {
        // On a question the back gesture does nothing: leaving does not stop the clock, and a stray swipe from the
        // edge used to cost the round (the tabs are hidden for the same reason). After the reveal it is safe.
        if (view == View.Play && game?.phase == "question") return
        if (busy) return
        // The verdict that ended the game (the fifth duel, the miss that ends an Endless run) leads on to its
        // result: leaving from it used to put the finished game on Home as "Resume game".
        if (view == View.Play && game?.let { it.phase == "reveal" && it.completed } == true) { next(); return }
        when(view) {
            View.Review -> { issue = null; view = reviewFrom }
            View.Settings -> view = View.Profile
            View.Challenge -> { issue = null; if (challengeFrom == View.Challenges) challenges() else goHome() }
            View.Profile -> if (profileFrom == View.Board) board() else goHome()
            else -> goHome()
        }
    }
}
