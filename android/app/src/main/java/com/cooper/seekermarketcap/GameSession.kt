package com.cooper.seekermarketcap

import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.setValue
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.launch
import java.util.UUID

internal enum class View { Home, Play, Board, Profile, Review, Settings, Challenge }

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
    var period by mutableStateOf(Period.Week); private set
    var standings by mutableStateOf<Rankings?>(null); private set
    var player by mutableStateOf<Player?>(null); private set
    var editingName by mutableStateOf(false); private set
    var nameError by mutableStateOf<String?>(null); private set
    var history by mutableStateOf<HistoryPage?>(null); private set
    var review by mutableStateOf<Review?>(null); private set
    var genesisOnly by mutableStateOf(false); private set
    /** The challenge opened from a link, and the ones you sent (own profile only). */
    var challenge by mutableStateOf<Challenge?>(null); private set
    var sentChallenges by mutableStateOf<List<Challenge>?>(null); private set
    /** Badges first earned in the game that just ended, shown once on its result. */
    var freshBadges by mutableStateOf<List<String>>(emptyList()); private set
    private var profileFrom = View.Home
    private var reviewFrom = View.Profile
    val navigationRoot: View
        get() = when (if (view == View.Review) reviewFrom else view) {
            View.Board -> View.Board
            View.Settings -> View.Profile
            View.Profile -> if (profileFrom == View.Board && player?.address != address) View.Board else View.Profile
            else -> View.Home
        }

    private var actionToRetry: (suspend () -> Unit)? = null
    private val startKeys = mutableMapOf<String, String>()
    private var answering = false
    private var lastVisitDay = -1L

    private suspend fun recordVisit() {
        val info = api.visit()
        home = info
        lastVisitDay = System.currentTimeMillis() / 86_400_000
    }
    private fun run(action: suspend () -> Unit) {
        if (busy) return
        busy = true
        issue = null
        actionToRetry = action
        scope.launch {
            try {
                if (home != null && lastVisitDay != System.currentTimeMillis() / 86_400_000) recordVisit()
                action()
                actionToRetry = null
            } catch (e: CancellationException) { throw e
            } catch (e: MarketFailure) {
                issue = when(e.status) {
                    401 -> { onExpired(); null }
                    403 -> "Finish a game today to unlock this review."
                    503 -> "Market data is updating. Try again in a minute."
                    else -> "The server couldn’t confirm your request. Try again."
                }
            } catch (e: java.io.IOException) {
                issue = if (BuildConfig.LOCAL_GATEWAY) {
                    "Can’t reach the game server. Connect to the same Wi-Fi as your Mac and try again."
                } else "Can’t reach the game server. Check your connection and try again."
            } catch (e: org.json.JSONException) {
                issue = "Couldn’t read the server response. Try again."
            } finally { busy = false; if (issue != null) answering = false }
        }
    }
    fun retry() { actionToRetry?.let(::run) }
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
    private fun showGame(next: Match) {
        val before = game
        if (before?.id == next.id && before.phase != "result" && next.phase == "result") {
            finishedId = next.id
            val held = home?.player?.badges
            freshBadges = if (held != null && next.badges != null) next.badges - held.toSet() else emptyList()
        } else if (before?.id != next.id) freshBadges = emptyList()
        next.badges?.let { badges -> home = home?.let { it.copy(player = it.player.copy(badges = badges)) } }
        game = next
        pendingChoice = null
        answering = false
        view = View.Play
        home = home?.let { it.copy(active = next.takeUnless { g -> g.phase == "result" }, weekly = next.weekly ?: it.weekly) }
    }
    /**
     * Resumes the unfinished game, or starts Free Play ("free") or today's Daily Duel ("daily").
     * [kind] picks the free game: "classic", "meme" (Meme only) or "endless".
     */
    fun play(mode: String = "free", kind: String = "classic") {
        val active = home?.active
        if (active != null) { run { showGame(api.getGame(active.id)) }; return }
        val slot = "$mode/$kind"
        val key = startKeys.getOrPut(slot) { UUID.randomUUID().toString() }
        run { showGame(api.start(key, mode, kind)); startKeys.remove(slot) }
    }
    /** Opens a challenge link: the sender, the score to beat and, once played, everyone's results. */
    fun openChallenge(code: String) {
        if (busy) return
        view = View.Challenge
        challenge = null
        run { challenge = api.challenge(code) }
    }
    /** Plays the challenge's five pairs. An unfinished game of your own comes first. */
    fun acceptChallenge() {
        val open = challenge ?: return
        if (home?.active != null) { play(); return }
        val slot = "challenge/" + open.code
        val key = startKeys.getOrPut(slot) { UUID.randomUUID().toString() }
        run {
            try { showGame(api.start(key, "free", open.kind, open.code)); startKeys.remove(slot) }
            catch (e: MarketFailure) {
                if (e.status !in setOf(404, 409, 410)) throw e
                issue = e.explanation ?: "This challenge can’t be played."
                challenge = runCatching { api.challenge(open.code) }.getOrNull() ?: open
            }
        }
    }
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
        if (busy || answering || match.phase != "question") return
        answering = true
        pendingChoice = coinId
        run {
            val next = try { api.answer(match.id, match.index, coinId) }
            catch (e: MarketFailure) { if (e.status == 409) api.getGame(match.id) else throw e }
            showGame(next)
        }
    }
    fun next() {
        val match = game ?: return
        if (match.phase != "reveal") return
        run {
            val next = try { api.advance(match.id, match.index) }
            catch (e: MarketFailure) { if (e.status == 409) api.getGame(match.id) else throw e }
            showGame(next)
            // The daily result shows today's rank among all players, so fetch it fresh.
            // An Endless result shows the best run, which lives on the profile.
            if (next.phase == "result" && (next.daily || next.endless)) try { recordVisit() } catch (e: java.io.IOException) { }
        }
    }
    fun goHome() { if (!busy) { view = View.Home; run { recordVisit() } } }
    /** The countdown reached 00:00 UTC: a new Daily Duel is waiting. */
    fun dayTurned() { if (view == View.Home) run { recordVisit() } }
    /** Sound, vibration, reminder and sign out, opened from your own profile. */
    fun settings() { if (!busy && player?.address == address) view = View.Settings }
    fun board(next: Period = period, genesis: Boolean = genesisOnly) {
        if (busy) return
        if (view != View.Board || period != next || genesis != genesisOnly) standings = null
        period = next; genesisOnly = genesis; view = View.Board
        run { standings = api.standings(next, 0, genesis) }
    }
    fun moreRankings() {
        val old = standings ?: return
        val offset = old.next ?: return
        run {
            val page = api.standings(period, offset, genesisOnly)
            standings = page.copy(rows = (old.rows + page.rows).distinctBy { it.address })
        }
    }
    fun profile(id: String, from: View = view) {
        if (busy) return
        profileFrom = if (from == View.Board) View.Board else View.Home
        view = View.Profile
        player = null; history = null; sentChallenges = null
        run {
            player = api.profile(id)
            history = api.history(id, 0)
            if (id == address) sentChallenges = api.sentChallenges()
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
                val updated = api.setDisplayName(value.trim())
                player = updated
                home = home?.copy(player = updated)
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
        if (busy) return
        when(view) {
            View.Review -> { issue = null; view = reviewFrom }
            View.Settings -> view = View.Profile
            View.Challenge -> { issue = null; goHome() }
            View.Profile -> if (profileFrom == View.Board) board() else goHome()
            else -> goHome()
        }
    }
}
