package com.cooper.seekermarketcap

import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.setValue
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.launch
import java.util.UUID

internal enum class View { Home, Play, Board, Profile, Review }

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
    var weekly by mutableStateOf(true); private set
    var standings by mutableStateOf<Rankings?>(null); private set
    var player by mutableStateOf<Player?>(null); private set
    var editingName by mutableStateOf(false); private set
    var nameError by mutableStateOf<String?>(null); private set
    var history by mutableStateOf<HistoryPage?>(null); private set
    var review by mutableStateOf<Review?>(null); private set
    private var profileFrom = View.Home
    private var reviewFrom = View.Profile
    val navigationRoot: View
        get() = when (if (view == View.Review) reviewFrom else view) {
            View.Board -> View.Board
            View.Profile -> if (profileFrom == View.Board && player?.address != address) View.Board else View.Profile
            else -> View.Home
        }

    private var actionToRetry: (suspend () -> Unit)? = null
    private var startKey: String? = null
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
            } finally { busy = false }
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
    private fun showGame(next: Match) {
        game = next
        pendingChoice = null
        view = View.Play
        home = home?.let { it.copy(active = next.takeUnless { g -> g.phase == "result" }, weekly = next.weekly ?: it.weekly) }
    }
    fun play() {
        val active = home?.active
        if (active != null) { run { showGame(api.getGame(active.id)) }; return }
        val key = startKey ?: UUID.randomUUID().toString().also { startKey = it }
        run { showGame(api.start(key)); startKey = null }
    }
    fun choose(coinId: String) {
        val match = game ?: return
        if (busy || pendingChoice != null || match.phase != "question") return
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
        }
    }
    fun goHome() { if (!busy) { view = View.Home; run { recordVisit() } } }
    fun board(isWeek: Boolean = weekly) {
        if (busy) return
        if (view != View.Board || weekly != isWeek) standings = null
        weekly = isWeek; view = View.Board
        run { standings = api.standings(isWeek, 0) }
    }
    fun moreRankings() {
        val old = standings ?: return
        val offset = old.next ?: return
        run {
            val page = api.standings(weekly, offset)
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
            View.Profile -> if (profileFrom == View.Board) board() else goHome()
            else -> goHome()
        }
    }
}
