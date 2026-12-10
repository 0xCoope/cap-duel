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
    val elapsedMs: Long? = null, val timedOut: Boolean = false, val points: Int = 0
)
internal data class Standing(val address: String, val rank: Int?, val points: Int, val games: Int, val displayName: String?, val genesis: Boolean = false)
internal data class Player(
    val address: String, val streak: Int, val best: Int, val games: Int, val accuracy: Double?, val perfect: Int,
    val displayName: String?, val points: Int = 0, val genesis: Boolean = false
)
internal data class Match(
    val id: String, val phase: String, val index: Int, val score: Int, val snapshot: String,
    val question: Pairing?, val answers: List<Pick>, val weekly: Standing?,
    val mode: String = "free", val points: Int = 0, val timeLimitMs: Long? = null, val remainingMs: Long? = null,
    /** SystemClock.elapsedRealtime() when this response arrived; the countdown runs from here. */
    val receivedAt: Long = android.os.SystemClock.elapsedRealtime()
) {
    val daily get() = mode == "daily"
    /** Time left on the current question right now, or null when the question is untimed. */
    fun timeLeftMs(now: Long = android.os.SystemClock.elapsedRealtime()): Long? =
        remainingMs?.let { (it - (now - receivedAt)).coerceAtLeast(0) }
}
/** [players]: wallets that have finished today's Daily Duel so far. */
internal data class DailyInfo(val status: String, val gameId: String?, val score: Int?, val points: Int?, val rank: Int?,
    val players: Int? = null) {
    val available get() = status == "available"
    val completed get() = status == "completed"
}
internal data class HomeInfo(
    val player: Player, val weekly: Standing, val active: Match?,
    val daily: DailyInfo? = null, val showcase: List<Coin> = emptyList()
)
internal data class GameEntry(
    val id: String, val finished: Boolean, val whenPlayed: String, val score: Int, val answered: Int, val canReview: Boolean,
    val mode: String = "free", val points: Int = 0,
    /** Right or wrong for each answered round, in order. */
    val marks: List<Boolean> = emptyList(),
)
internal data class Review(val address: String, val score: Int, val snapshot: String, val answers: List<Pick>, val points: Int = 0, val mode: String = "free")
internal data class HistoryPage(val games: List<GameEntry>, val next: Int?)
internal data class Rankings(val rows: List<Standing>, val own: Standing, val next: Int?, val total: Int = 0)
internal enum class Period(val key: String, val label: String) { Day("day", "Today"), Week("week", "This week"), All("all", "All time") }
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
private fun JSONObject.standing() = Standing(getString("address"), optionalInt("rank"), getInt("points"), getInt("games"), displayName(), flag("genesis"))
private fun JSONObject.player() = Player(getString("address"), getInt("currentStreak"), getInt("bestStreak"),
    getInt("games"), optionalDouble("accuracy"), getInt("perfectGames"), displayName(),
    optionalInt("points") ?: 0, flag("genesis"))
private fun JSONObject.picks() = getJSONArray("answers").objects().map {
    Pick(it.getInt("index"), it.pairing(), it.getDouble("leftCap"), it.getDouble("rightCap"),
        it.optionalString("selectedId"), it.getString("winnerId"), it.getBoolean("correct"), it.getDouble("differencePct"),
        it.stats("leftStats"), it.stats("rightStats"), it.optionalLong("elapsedMs"), it.optBoolean("timedOut", false),
        it.optionalInt("points") ?: if (it.getBoolean("correct")) 100 else 0)
}
private fun JSONObject.match(): Match {
    val question = optJSONObject("question")
    return Match(getString("id"), getString("phase"), getInt("index"), getInt("score"),
        getString("snapshotAt"), question?.pairing(), picks(), optJSONObject("weekly")?.standing(),
        optString("mode", "free"), optionalInt("points") ?: 0,
        question?.optionalLong("timeLimitMs"), question?.optionalLong("remainingMs"))
}
private fun JSONObject.daily() = DailyInfo(getString("status"), optionalString("gameId"), optionalInt("score"),
    optionalInt("points"), optionalInt("rank"), optionalInt("players"))

internal class MarketApi(private val session: String) {
    private suspend fun request(path: String, body: JSONObject? = null): JSONObject = withContext(Dispatchers.IO) {
        val url = URL(BuildConfig.API_BASE_URL.trimEnd('/') + "/v1" + path)
        val connection = url.openConnection() as HttpURLConnection
        try {
            connection.connectTimeout = 10_000
            connection.readTimeout = 15_000
            connection.instanceFollowRedirects = false
            connection.setRequestProperty("Accept", "application/json")
            connection.setRequestProperty(BuildConfig.SESSION_HEADER, "Bearer " + session)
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
                throw MarketFailure(status, code ?: "http_error", error?.optString("message"))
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
            json.optJSONArray("showcase")?.objects()?.map { it.coin() } ?: emptyList())
    }
    suspend fun start(requestId: String, mode: String) =
        request("/games", JSONObject().put("requestId", requestId).put("mode", mode)).match()
    suspend fun getGame(id: String) = request("/games/" + id).match()
    /** A null coin reports that the question's time ran out. */
    suspend fun answer(id: String, index: Int, coin: String?) =
        request("/games/" + id + "/answer", JSONObject().put("index", index).put("tokenId", coin ?: JSONObject.NULL)).match()
    suspend fun advance(id: String, index: Int) = request("/games/" + id + "/next", JSONObject().put("index", index)).match()
    suspend fun standings(period: Period, offset: Int): Rankings {
        val json = request("/leaderboard?period=" + period.key + "&offset=" + offset + "&limit=25")
        return Rankings(json.getJSONArray("rows").objects().map { it.standing() }, json.getJSONObject("own").standing(),
            json.optionalInt("nextOffset"), json.optionalInt("total") ?: 0)
    }
    suspend fun setDisplayName(value: String) = request("/me/name", JSONObject().put("displayName", value)).player()
    suspend fun profile(address: String) = request("/profiles/" + address).player()
    suspend fun history(address: String, offset: Int): HistoryPage {
        val json = request("/profiles/" + address + "/games?offset=" + offset + "&limit=20")
        val entries = json.getJSONArray("games").objects().map {
            val completed = it.getString("status") == "completed"
            GameEntry(it.getString("id"), completed, it.getString(if (completed) "finishedAt" else "startedAt"),
                it.getInt("score"), it.getInt("answered"), it.getBoolean("canReview"),
                it.optString("mode", "free"), it.optionalInt("points") ?: it.getInt("score") * 100,
                it.optJSONArray("marks")?.let { marks -> List(marks.length()) { i -> marks.optBoolean(i) } } ?: emptyList())
        }
        return HistoryPage(entries, json.optionalInt("nextOffset"))
    }
    suspend fun review(id: String): Review {
        val json = request("/games/" + id + "/review")
        return Review(json.getString("address"), json.getInt("score"), json.getString("snapshotAt"), json.picks(),
            json.optionalInt("points") ?: 0, json.optString("mode", "free"))
    }
}
