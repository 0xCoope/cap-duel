package com.cooper.seekermarketcap

import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext
import org.json.JSONArray
import org.json.JSONObject
import java.io.IOException
import java.net.HttpURLConnection
import java.net.URL

internal data class Coin(val id: String, val name: String, val symbol: String, val image: String? = null)
internal data class Pairing(val left: Coin, val right: Coin)
internal data class Pick(
    val index: Int, val pair: Pairing, val leftCap: Double, val rightCap: Double,
    val selected: String, val winner: String, val correct: Boolean, val difference: Double
)
internal data class Standing(val address: String, val rank: Int?, val points: Int, val games: Int, val displayName: String?)
internal data class Player(val address: String, val streak: Int, val best: Int, val games: Int, val accuracy: Double?, val perfect: Int, val displayName: String?)
internal data class Match(
    val id: String, val phase: String, val index: Int, val score: Int, val snapshot: String,
    val question: Pairing?, val answers: List<Pick>, val weekly: Standing?
)
internal data class HomeInfo(val player: Player, val weekly: Standing, val active: Match?)
internal data class GameEntry(
    val id: String, val finished: Boolean, val whenPlayed: String, val score: Int, val answered: Int, val canReview: Boolean
)
internal data class Review(val address: String, val score: Int, val snapshot: String, val answers: List<Pick>)
internal data class HistoryPage(val games: List<GameEntry>, val next: Int?)
internal data class Rankings(val rows: List<Standing>, val own: Standing, val next: Int?)
internal class MarketFailure(val status: Int, val code: String, val explanation: String? = null) : IOException(code)

private fun JSONObject.optionalInt(key: String): Int? = if (isNull(key)) null else getInt(key)
private fun JSONArray.objects() = List(length()) { getJSONObject(it) }
private fun JSONObject.coin() = Coin(getString("id"), getString("name"), getString("symbol").uppercase(),
    if (isNull("image")) null else optString("image").takeIf { it.isNotBlank() })
private fun JSONObject.pairing() = Pairing(getJSONObject("left").coin(), getJSONObject("right").coin())
private fun JSONObject.displayName(): String? = if (isNull("displayName")) null else getString("displayName")
private fun JSONObject.standing() = Standing(getString("address"), optionalInt("rank"), getInt("points"), getInt("games"), displayName())
private fun JSONObject.player() = Player(getString("address"), getInt("currentStreak"), getInt("bestStreak"),
    getInt("games"), if (isNull("accuracy")) null else getDouble("accuracy"), getInt("perfectGames"), displayName())
private fun JSONObject.picks() = getJSONArray("answers").objects().map {
    Pick(it.getInt("index"), it.pairing(), it.getDouble("leftCap"), it.getDouble("rightCap"),
        it.getString("selectedId"), it.getString("winnerId"), it.getBoolean("correct"), it.getDouble("differencePct"))
}
private fun JSONObject.match() = Match(getString("id"), getString("phase"), getInt("index"), getInt("score"),
    getString("snapshotAt"), optJSONObject("question")?.pairing(), picks(), optJSONObject("weekly")?.standing())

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
        return HomeInfo(json.getJSONObject("profile").player(), json.getJSONObject("weekly").standing(), json.optJSONObject("activeGame")?.match())
    }
    suspend fun start(requestId: String) = request("/games", JSONObject().put("requestId", requestId)).match()
    suspend fun getGame(id: String) = request("/games/" + id).match()
    suspend fun answer(id: String, index: Int, coin: String) =
        request("/games/" + id + "/answer", JSONObject().put("index", index).put("tokenId", coin)).match()
    suspend fun advance(id: String, index: Int) = request("/games/" + id + "/next", JSONObject().put("index", index)).match()
    suspend fun standings(weekly: Boolean, offset: Int): Rankings {
        val json = request("/leaderboard?period=" + (if (weekly) "week" else "all") + "&offset=" + offset + "&limit=25")
        return Rankings(json.getJSONArray("rows").objects().map { it.standing() }, json.getJSONObject("own").standing(), json.optionalInt("nextOffset"))
    }
    suspend fun setDisplayName(value: String) = request("/me/name", JSONObject().put("displayName", value)).player()
    suspend fun profile(address: String) = request("/profiles/" + address).player()
    suspend fun history(address: String, offset: Int): HistoryPage {
        val json = request("/profiles/" + address + "/games?offset=" + offset + "&limit=20")
        val entries = json.getJSONArray("games").objects().map {
            val completed = it.getString("status") == "completed"
            GameEntry(it.getString("id"), completed, it.getString(if (completed) "finishedAt" else "startedAt"),
                it.getInt("score"), it.getInt("answered"), it.getBoolean("canReview"))
        }
        return HistoryPage(entries, json.optionalInt("nextOffset"))
    }
    suspend fun review(id: String): Review {
        val json = request("/games/" + id + "/review")
        return Review(json.getString("address"), json.getInt("score"), json.getString("snapshotAt"), json.picks())
    }
}
