package com.cooper.seekermarketcap

import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext
import org.json.JSONArray
import org.json.JSONObject
import java.io.IOException
import java.net.HttpURLConnection
import java.net.URL

internal data class Coin(
    val id: String, val name: String, val symbol: String, val image: String? = null,
    /** Card hints shown before the reveal: home chain (null for layer-1 coins) and a CoinGecko category. */
    val chain: String? = null, val tag: String? = null,
)
internal data class Pairing(val left: Coin, val right: Coin)
internal data class TokenStats(val price: Double?, val change24h: Double?, val rank: Int?)
internal data class Pick(
    val index: Int, val pair: Pairing, val leftCap: Double, val rightCap: Double,
    val selected: String?, val winner: String, val correct: Boolean, val difference: Double,
    val leftStats: TokenStats? = null, val rightStats: TokenStats? = null,
    val elapsedMs: Long? = null, val timedOut: Boolean = false, val points: Int = 0,
    /** Combo multiplier for this answer: 1.5 on the third and fourth right answer in a row, 2 on the fifth. */
    val multiplier: Double = 1.0,
)
internal data class Standing(val address: String, val rank: Int?, val points: Int, val games: Int, val displayName: String?, val genesis: Boolean = false,
    val badges: List<String> = emptyList(), val correct: Int = 0, val avatar: String? = null)
internal data class Player(
    val address: String, val streak: Int, val best: Int, val games: Int, val accuracy: Double?, val perfect: Int,
    val displayName: String?, val points: Int = 0, val genesis: Boolean = false,
    val bestEndless: Int? = null, val badges: List<String> = emptyList(),
    /** Own profile only: the player shows a nickname (or the wallet) instead of their verified .skr. */
    val skrHidden: Boolean = false,
    /** 0.9.5: [have, need] towards each counted badge not held yet. */
    val progress: Map<String, Pair<Int, Int>> = emptyMap(),
    /** The last seven UTC days, oldest first: a Daily Duel finished that day or not. */
    val week: List<Boolean> = emptyList(),
    /** Whole percent of players holding each badge. */
    val rarity: Map<String, Int> = emptyMap(),
    /** The picked coin, "emblem:plate", or null for the wallet's own. */
    val avatar: String? = null,
)
/** The sender of the challenge being played, and the score to beat. */
internal data class Rival(val code: String, val address: String, val displayName: String?, val score: Int, val points: Int)
internal data class ChallengeLink(val code: String, val url: String)
/** A player to send a challenge to by name: picked on the leaderboard or typed as name.skr. */
internal data class Friend(val address: String, val displayName: String?)
/** A challenge a friend sent to you by name, still open: the score to beat and your game if you started it. */
internal data class IncomingChallenge(val code: String, val kind: String, val from: ChallengePlay, val gameId: String?,
    val expiresAt: String? = null)
/**
 * One friend a challenge went to by name (0.9.4) and where it stands: "waiting", "playing", "played"
 * (with their score), "declined" or "expired".
 */
internal data class SentInvite(val address: String, val displayName: String?, val status: String, val score: Int?, val points: Int?,
    /** Not sent to them by name: they opened your link and played it. */
    val viaLink: Boolean = false, val avatar: String? = null)
/** A friend's finished try of one of your challenges. */
internal data class ChallengeResult(val code: String, val friend: ChallengePlay, val finishedAt: String, val ownPoints: Int, val beat: Boolean)
/** [rivals]: asked for by the "Challenge a friend" sheet only; null from a server that does not send them. */
internal data class Inbox(val incoming: List<IncomingChallenge>, val results: List<ChallengeResult>, val rivals: List<Friend>? = null)
internal data class ChallengePlay(val address: String, val displayName: String?, val score: Int, val points: Int, val avatar: String? = null)
/** One challenge link: who sent it, the score to beat, your own try and every friend's result. */
internal data class Challenge(
    val code: String, val url: String, val kind: String, val expired: Boolean, val own: Boolean,
    val creator: ChallengePlay, val playedGameId: String?, val playedDone: Boolean, val plays: List<ChallengePlay>,
    /** Sent challenges only: who it went to by name (empty for a link), and when it runs out. */
    val invites: List<SentInvite> = emptyList(), val expiresAt: String? = null,
)
internal data class ModeRecord(val best: Int?, val accuracy: Double?)
/** The trial duel played before sign-in: one real matchup that comes with its answer, judged on the phone. */
internal data class TrialDuel(val pair: Pairing, val leftCap: Double, val rightCap: Double, val leftStats: TokenStats?, val rightStats: TokenStats?,
    val winner: String, val difference: Double, val snapshot: String) {
    /** The round as the cards print it once [selected] is tapped. */
    fun played(selected: String) = Pick(1, pair, leftCap, rightCap, selected, winner, selected == winner, difference, leftStats, rightStats)

    companion object {
        /**
         * Printed with the app for a phone that cannot reach the server on first launch: two tokens every Seeker
         * owner knows, 4.5× apart, with the figures of the day in [snapshot] (the reveal prints that date).
         */
        val bundled = TrialDuel(
            Pairing(Coin("solana", "Solana", "SOL", "https://coin-images.coingecko.com/coins/images/4128/large/solana.png?1718769756", "Solana", "L1"),
                Coin("dogecoin", "Dogecoin", "DOGE", "https://coin-images.coingecko.com/coins/images/5/large/dogecoin.png?1696501409", null, "Meme")),
            34_153_522_009.0, 7_527_559_306.0, TokenStats(57.46, 0.69, 7), TokenStats(0.04790256, 0.74, 13), "solana", 353.7,
            "2026-12-14T00:05:50.892Z")
    }
}
internal data class Match(
    val id: String, val phase: String, val index: Int, val score: Int, val snapshot: String,
    val question: Pairing?, val answers: List<Pick>, val weekly: Standing?,
    val mode: String = "free", val points: Int = 0, val timeLimitMs: Long? = null, val remainingMs: Long? = null,
    /** "classic", "meme" (Meme only) or "endless" (until the first miss). */
    val kind: String = "classic", val completed: Boolean = false,
    val rival: Rival? = null, val challengeCode: String? = null,
    /** Every badge the player holds, sent with the result so the app can spot a new one. */
    val badges: List<String>? = null,
    /** A finished Free play or Meme only game: the most points in one game of that mode, and the accuracy over all games. */
    val record: ModeRecord? = null,
    /** When the game was dealt (UTC, ISO): a Daily Duel belongs to that day. */
    val started: String? = null,
    /** SystemClock.elapsedRealtime() when this response arrived; the countdown runs from here. */
    val receivedAt: Long = android.os.SystemClock.elapsedRealtime()
) {
    val daily get() = mode == "daily"
    val endless get() = kind == "endless"
    val meme get() = kind == "meme"
    /** A finished free game (Classic or Meme only) can be sent to a friend as a challenge. */
    val challengeable get() = completed && !daily && !endless
    /** Time left on the current question right now, or null when the question is untimed. */
    fun timeLeftMs(now: Long = android.os.SystemClock.elapsedRealtime()): Long? =
        remainingMs?.let { (it - (now - receivedAt)).coerceAtLeast(0) }
    /** How long ago the question's time ran out (negative while it is still running), or null when untimed. */
    fun msPastDeadline(now: Long = android.os.SystemClock.elapsedRealtime()): Long? = remainingMs?.let { now - receivedAt - it }
}
/** The server takes an answer up to two seconds after the fuse burns out; the app stops resending a little earlier. */
internal const val ANSWER_GRACE_MS = 1500L
/** [players]: wallets that have finished today's Daily Duel so far. */
internal data class DailyInfo(val status: String, val gameId: String?, val score: Int?, val points: Int?, val rank: Int?,
    val players: Int? = null, val day: String? = null) {
    val available get() = status == "available"
    val completed get() = status == "completed"
}
internal data class HomeInfo(
    val player: Player, val weekly: Standing, val active: Match?,
    val daily: DailyInfo? = null, val showcase: List<Coin> = emptyList(),
    val incoming: List<IncomingChallenge> = emptyList(),
    val yesterday: Yesterday? = null,
)
/** Yesterday's Daily Duel: the field, the winner, and your rank and score (null if you skipped it). */
internal data class Yesterday(val players: Int, val best: Int, val bestName: String?, val bestAddress: String,
    val rank: Int?, val score: Int?)
internal data class GameEntry(
    val id: String, val finished: Boolean, val whenPlayed: String, val score: Int, val answered: Int, val canReview: Boolean,
    val mode: String = "free", val points: Int = 0, val kind: String = "classic", val challenge: String? = null,
    /** Right or wrong for each answered round, in order. */
    val marks: List<Boolean> = emptyList(),
)
internal data class Review(val address: String, val score: Int, val snapshot: String, val answers: List<Pick>, val points: Int = 0, val mode: String = "free", val kind: String = "classic")
internal data class HistoryPage(val games: List<GameEntry>, val next: Int?)
internal data class Rankings(val rows: List<Standing>, val own: Standing, val next: Int?, val total: Int = 0)
internal enum class Period(val key: String, val label: String) {
    Day("day", "Today"), Week("week", "Week"), All("all", "All time"),
    /** The mode boards cover all time and rank each wallet's best: Meme only by its best game, Endless by its best run. */
    Memes("meme-all", "Memes"), Endless("endless-all", "Endless");
    val best get() = this == Memes || this == Endless
}
internal class MarketFailure(val status: Int, val code: String, val explanation: String? = null) : IOException(code)

private fun JSONObject.optionalInt(key: String): Int? = if (!has(key) || isNull(key)) null else getInt(key)
private fun JSONObject.optionalLong(key: String): Long? = if (!has(key) || isNull(key)) null else getLong(key)
private fun JSONObject.optionalDouble(key: String): Double? = if (!has(key) || isNull(key)) null else getDouble(key)
private fun JSONObject.optionalString(key: String): String? = if (!has(key) || isNull(key)) null else getString(key)
private fun JSONObject.stats(key: String): TokenStats? = optJSONObject(key)?.let {
    TokenStats(it.optionalDouble("price"), it.optionalDouble("change24h"), it.optionalInt("rank"))
}
private fun JSONArray.objects() = List(length()) { getJSONObject(it) }
private fun JSONObject.coin() = Coin(getString("id"), getString("name"), getString("symbol").uppercase(),
    if (isNull("image")) null else optString("image").takeIf { it.isNotBlank() },
    optionalString("chain")?.takeIf { it.isNotBlank() }, optionalString("tag")?.takeIf { it.isNotBlank() })
private fun JSONObject.pairing() = Pairing(getJSONObject("left").coin(), getJSONObject("right").coin())
private fun JSONObject.displayName(): String? = if (isNull("displayName")) null else getString("displayName")
private fun JSONObject.flag(key: String) = when (val value = opt(key)) { is Boolean -> value; is Number -> value.toInt() == 1; else -> false }
private fun JSONObject.standing() = Standing(getString("address"), optionalInt("rank"), getInt("points"), getInt("games"), displayName(), flag("genesis"),
    strings("badges") ?: emptyList(), optionalInt("correct") ?: 0, optionalString("avatar"))
private fun JSONObject.player() = Player(getString("address"), getInt("currentStreak"), getInt("bestStreak"),
    getInt("games"), optionalDouble("accuracy"), getInt("perfectGames"), displayName(),
    optionalInt("points") ?: 0, flag("genesis"), optionalInt("bestEndless"), strings("badges") ?: emptyList(), flag("skrHidden"),
    optJSONObject("progress")?.let { p -> p.keys().asSequence().mapNotNull { k -> p.optJSONArray(k)?.takeIf { it.length() == 2 }
        ?.let { k to (it.getInt(0) to it.getInt(1)) } }.toMap() } ?: emptyMap(),
    optJSONArray("week")?.let { w -> List(w.length()) { w.optBoolean(it) } } ?: emptyList(),
    optJSONObject("rarity")?.let { r -> r.keys().asSequence().associateWith { r.getInt(it) } } ?: emptyMap(),
    optionalString("avatar"))
private fun JSONObject.strings(key: String): List<String>? = optJSONArray(key)?.let { a -> List(a.length()) { a.getString(it) } }
private fun JSONObject.play() = ChallengePlay(getString("address"), displayName(), getInt("score"), getInt("points"), optionalString("avatar"))
private fun JSONObject.rival(): Rival? = optJSONObject("challenge")?.let { c ->
    c.optJSONObject("rival")?.let { r -> Rival(c.getString("code"), r.getString("address"), r.displayName(), r.getInt("score"), r.getInt("points")) }
}
private fun JSONObject.challenge() = Challenge(getString("code"), getString("url"), optString("kind", "classic"),
    optBoolean("expired", false), optBoolean("own", false), getJSONObject("creator").play(),
    optJSONObject("played")?.optionalString("gameId"), optJSONObject("played")?.optString("status") == "completed",
    optJSONArray("plays")?.objects()?.map { it.play() } ?: emptyList())
private fun JSONObject.picks() = getJSONArray("answers").objects().map {
    Pick(it.getInt("index"), it.pairing(), it.getDouble("leftCap"), it.getDouble("rightCap"),
        it.optionalString("selectedId"), it.getString("winnerId"), it.getBoolean("correct"), it.getDouble("differencePct"),
        it.stats("leftStats"), it.stats("rightStats"), it.optionalLong("elapsedMs"), it.optBoolean("timedOut", false),
        it.optionalInt("points") ?: if (it.getBoolean("correct")) 100 else 0, it.optionalDouble("multiplier") ?: 1.0)
}
private fun JSONObject.trial() = TrialDuel(pairing(), getDouble("leftCap"), getDouble("rightCap"), stats("leftStats"), stats("rightStats"),
    getString("winnerId"), getDouble("differencePct"), getString("snapshotAt"))
private fun JSONObject.match(): Match {
    val question = optJSONObject("question")
    return Match(getString("id"), getString("phase"), getInt("index"), getInt("score"),
        getString("snapshotAt"), question?.pairing(), picks(), optJSONObject("weekly")?.standing(),
        optString("mode", "free"), optionalInt("points") ?: 0,
        question?.optionalLong("timeLimitMs"), question?.optionalLong("remainingMs"),
        optString("kind", "classic"), optString("status") == "completed",
        rival(), optionalString("challengeCode"), strings("badges"),
        optJSONObject("record")?.let { ModeRecord(it.optionalInt("best"), it.optionalDouble("accuracy")) },
        optionalString("startedAt"))
}
private fun JSONObject.incoming() = IncomingChallenge(getString("code"), optString("kind", "classic"),
    getJSONObject("from").play(), optionalString("gameId"), optionalString("expiresAt"))
private fun JSONObject.inbox() = Inbox(optJSONArray("incoming")?.objects()?.map { it.incoming() } ?: emptyList(),
    optJSONArray("results")?.objects()?.map {
        ChallengeResult(it.getString("code"), it.play(), it.getString("finishedAt"), it.optInt("ownPoints"), it.optBoolean("beat", false))
    } ?: emptyList(),
    optJSONArray("rivals")?.objects()?.map { Friend(it.getString("address"), it.displayName()) })
private fun JSONObject.daily() = DailyInfo(getString("status"), optionalString("gameId"), optionalInt("score"),
    optionalInt("points"), optionalInt("rank"), optionalInt("players"), optionalString("day"))

/** Today's trial duel. Open to everyone, so no session goes with it; null when the server does not answer in a few seconds. */
internal suspend fun fetchTrial(): TrialDuel? = withContext(Dispatchers.IO) {
    runCatching {
        val connection = URL(BuildConfig.API_BASE_URL.trimEnd('/') + "/v1/demo").openConnection() as HttpURLConnection
        try {
            connection.connectTimeout = 3_000
            connection.readTimeout = 3_000
            connection.instanceFollowRedirects = false
            connection.setRequestProperty("Accept", "application/json")
            connection.setRequestProperty("x-cap-duel-client", BuildConfig.VERSION_CODE.toString())
            if (connection.responseCode !in 200..299) null
            else JSONObject(connection.inputStream.bufferedReader().use { it.readText() }).trial()
        } finally {
            connection.disconnect()
        }
    }.getOrNull()
}

internal class MarketApi(private val session: String) {
    /** [quick]: a request on the clock (an answer, the next card) gives up on a dead connection early, so there is time to send it again. */
    private suspend fun request(path: String, body: JSONObject? = null, quick: Boolean = false): JSONObject = withContext(Dispatchers.IO) {
        val url = URL(BuildConfig.API_BASE_URL.trimEnd('/') + "/v1" + path)
        val connection = url.openConnection() as HttpURLConnection
        try {
            connection.connectTimeout = if (quick) 3_000 else 10_000
            connection.readTimeout = if (quick) 5_000 else 15_000
            connection.instanceFollowRedirects = false
            connection.setRequestProperty("Accept", "application/json")
            connection.setRequestProperty(BuildConfig.SESSION_HEADER, "Bearer " + session)
            // 0.9.5: tells the server this app knows the 24 badges (older apps get the first eleven).
            connection.setRequestProperty("x-cap-duel-client", BuildConfig.VERSION_CODE.toString())
            if (body != null) {
                connection.requestMethod = "POST"
                connection.doOutput = true
                connection.setRequestProperty("Content-Type", "application/json; charset=utf-8")
                connection.outputStream.use { it.write(body.toString().toByteArray(Charsets.UTF_8)) }
            }
            val status = connection.responseCode
            if (status !in 200..299) {
                val raw = connection.errorStream?.bufferedReader()?.use { it.readText() }
                val error = runCatching { JSONObject(raw ?: "").optJSONObject("error") }.getOrNull()
                val code = error?.optString("code")
                throw MarketFailure(status, code?.takeIf { it.isNotBlank() } ?: "http_error", error?.optString("message")?.takeIf { it.isNotBlank() })
            }
            JSONObject(connection.inputStream.bufferedReader().use { it.readText() })
        } finally {
            connection.disconnect()
        }
    }

    suspend fun visit(): HomeInfo {
        val json = request("/visit", JSONObject())
        return HomeInfo(json.getJSONObject("profile").player(), json.getJSONObject("weekly").standing(),
            json.optJSONObject("activeGame")?.match(), json.optJSONObject("daily")?.daily(),
            json.optJSONArray("showcase")?.objects()?.map { it.coin() } ?: emptyList(),
            json.optJSONArray("incoming")?.objects()?.map { it.incoming() } ?: emptyList(),
            json.optJSONObject("yesterday")?.let {
                Yesterday(it.getInt("players"), it.getInt("best"), it.optionalString("bestName"), it.optString("bestAddress"),
                    it.optionalInt("rank"), it.optionalInt("score"))
            })
    }
    /** Quick: the first duel's clock runs from the moment the server deals the game, so a dead connection is given up on early and asked again. */
    suspend fun start(requestId: String, mode: String, kind: String = "classic", challenge: String? = null) =
        request("/games", JSONObject().put("requestId", requestId).put("mode", mode).put("kind", kind)
            .apply { if (challenge != null) put("challenge", challenge) }, quick = true).match()
    /** The link for a finished game, made once; [card] is the base64 JPEG link preview. Free and Meme only games share their challenge. */
    suspend fun share(gameId: String, card: String?): ChallengeLink {
        val json = request("/games/" + gameId + "/share", JSONObject().apply { if (card != null) put("card", card) })
        return ChallengeLink(json.getString("code"), json.getString("url"))
    }
    suspend fun createChallenge(gameId: String): ChallengeLink {
        val json = request("/games/" + gameId + "/challenge", JSONObject())
        return ChallengeLink(json.getString("code"), json.getString("url"))
    }
    /** Sends a finished free game to a friend by name ([to], "name.skr") or by wallet ([toAddress]); returns who got it. */
    suspend fun inviteFriend(gameId: String, to: String? = null, toAddress: String? = null): Pair<ChallengeLink, Friend> {
        val json = request("/games/" + gameId + "/challenge", JSONObject().apply {
            if (to != null) put("to", to)
            if (toAddress != null) put("toAddress", toAddress)
        })
        val friend = json.getJSONObject("friend")
        return ChallengeLink(json.getString("code"), json.getString("url")) to Friend(friend.getString("address"), friend.displayName())
    }
    /** Checks a friend by .skr name or nickname before you play the game you'll send them. */
    suspend fun findFriend(to: String): Friend {
        val friend = request("/friends/find", JSONObject().put("to", to)).getJSONObject("friend")
        return Friend(friend.getString("address"), friend.displayName())
    }
    /** Challenges waiting for you and friends' results on yours: what the hourly check looks at. */
    /** [quick] for the hourly background check, which has a few seconds before Android stops it. */
    suspend fun inbox(rivals: Boolean = false, quick: Boolean = false) =
        request(if (rivals) "/inbox?rivals=1" else "/inbox", quick = quick).inbox()
    suspend fun challenge(code: String) = request("/challenges/" + code).challenge()
    /** The challenges you sent, newest first, each with your score and your friends' results. */
    suspend fun sentChallenges(): List<Challenge> = request("/challenges").getJSONArray("challenges").objects().map {
        Challenge(it.getString("code"), it.getString("url"), it.optString("kind", "classic"), it.optBoolean("expired", false), true,
            ChallengePlay("", null, it.getInt("score"), it.getInt("points")), null, false,
            it.optJSONArray("plays")?.objects()?.map { p -> p.play() } ?: emptyList(),
            it.optJSONArray("invites")?.objects()?.map { i ->
                SentInvite(i.getString("address"), i.displayName(), i.optString("status", "waiting"), i.optionalInt("score"), i.optionalInt("points"),
                    avatar = i.optionalString("avatar"))
            } ?: emptyList(), it.optionalString("expiresAt"))
    }
    /** "Decline" on a challenge a friend sent you by name (0.9.4). */
    suspend fun decline(code: String) { request("/challenges/" + code + "/decline", JSONObject()) }
    suspend fun getGame(id: String) = request("/games/" + id).match()
    /** A null coin reports that the question's time ran out. */
    suspend fun answer(id: String, index: Int, coin: String?) =
        request("/games/" + id + "/answer", JSONObject().put("index", index).put("tokenId", coin ?: JSONObject.NULL), quick = true).match()
    suspend fun advance(id: String, index: Int) = request("/games/" + id + "/next", JSONObject().put("index", index), quick = true).match()
    suspend fun standings(period: Period, offset: Int): Rankings {
        val json = request("/leaderboard?period=" + period.key + "&offset=" + offset + "&limit=25")
        return Rankings(json.getJSONArray("rows").objects().map { it.standing() }, json.getJSONObject("own").standing(),
            json.optionalInt("nextOffset"), json.optionalInt("total") ?: 0)
    }
    suspend fun setDisplayName(value: String) = request("/me/name", JSONObject().put("displayName", value)).player()
    suspend fun profile(address: String) = request("/profiles/" + address).player()
    /** 0.9.5: picks the coin avatar; a null emblem goes back to the wallet's own. Returns the own profile. */
    suspend fun setAvatar(emblem: String?, plate: String?) = request("/me/avatar",
        JSONObject().put("emblem", emblem ?: JSONObject.NULL).apply { if (plate != null) put("plate", plate) }).player()
    suspend fun history(address: String, offset: Int): HistoryPage {
        val json = request("/profiles/" + address + "/games?offset=" + offset + "&limit=20")
        val entries = json.getJSONArray("games").objects().map {
            val completed = it.getString("status") == "completed"
            GameEntry(it.getString("id"), completed, it.getString(if (completed) "finishedAt" else "startedAt"),
                it.getInt("score"), it.getInt("answered"), it.getBoolean("canReview"),
                it.optString("mode", "free"), it.optionalInt("points") ?: it.getInt("score") * 100,
                it.optString("kind", "classic"), it.optionalString("challenge"),
                it.optJSONArray("marks")?.let { marks -> List(marks.length()) { i -> marks.optBoolean(i) } } ?: emptyList())
        }
        return HistoryPage(entries, json.optionalInt("nextOffset"))
    }
    suspend fun review(id: String): Review {
        val json = request("/games/" + id + "/review")
        return Review(json.getString("address"), json.getInt("score"), json.getString("snapshotAt"), json.picks(),
            json.optionalInt("points") ?: 0, json.optString("mode", "free"), json.optString("kind", "classic"))
    }
}
