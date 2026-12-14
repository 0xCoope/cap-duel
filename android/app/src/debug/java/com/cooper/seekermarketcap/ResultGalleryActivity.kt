package com.cooper.seekermarketcap

import android.os.Bundle
import androidx.activity.ComponentActivity
import androidx.activity.compose.setContent
import androidx.activity.enableEdgeToEdge
import androidx.compose.foundation.Image
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.asImageBitmap
import androidx.compose.ui.unit.dp

/**
 * Debug builds only: the result card in the outcomes nobody can play on demand (first to finish the day, last
 * place, five of five, a Free play card with its best), and the pictures a share sends. For design review:
 * adb shell am start -n com.cooper.capduel/com.cooper.seekermarketcap.ResultGalleryActivity --ei page 0  (0..3)
 */
class ResultGalleryActivity : ComponentActivity() {
    private val names = listOf("Solana" to "SOL", "Dogecoin" to "DOGE", "Chainlink" to "LINK", "Jupiter" to "JUP", "Bonk" to "BONK")
    private val others = listOf("Tether" to "USDT", "Cardano" to "ADA", "Avalanche" to "AVAX", "Raydium" to "RAY", "Pepe" to "PEPE")

    private fun picks(marks: List<Boolean>) = marks.mapIndexed { i, right ->
        val left = Coin("a$i", names[i].first, names[i].second)
        val other = Coin("b$i", others[i].first, others[i].second)
        Pick(i + 1, Pairing(left, other), 5e9, 5e9 / (1.6 - i * .14), if (right) left.id else other.id, left.id, right, 60.0 - i * 14,
            elapsedMs = 2400, points = if (right) 122 + i * 9 else 0)
    }

    private fun game(id: String, mode: String, kind: String, marks: List<Boolean>, weekly: Standing? = null, record: ModeRecord? = null) =
        picks(marks).let { answers ->
            Match(id, "result", 5, marks.count { it }, "2026-12-14T00:05:00.000Z", null, answers, weekly, mode, answers.sumOf { it.points },
                kind = kind, completed = true, record = record)
        }

    private fun week(rank: Int?, points: Int) = Standing("QAfY6sample", rank, points, 4, "cooper.skr")
    private fun day(rank: Int, players: Int) = DailyInfo("completed", "g", 3, 400, rank, players, "2026-12-14")

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        enableEdgeToEdge()
        val page = intent.getIntExtra("page", 0)
        val mid = listOf(true, false, true, true, false)
        val all = List(5) { true }
        val none = List(5) { false }
        setContent {
            MaterialTheme(colorScheme = gameColors, typography = gameTypography) {
                Column(Modifier.fillMaxSize().mat().systemBarsPadding().verticalScroll(rememberScrollState()).padding(18.dp),
                    verticalArrangement = Arrangement.spacedBy(14.dp)) {
                    when (page) {
                        0 -> {
                            val standing = day(14, 30)
                            ScoreCard(game("d1", "daily", "classic", mid, week(9, 1240)), stamp = dailyStamp(standing), spoken = dailyStanding(standing))
                            TomorrowDuel()
                            val top = day(1, 30)
                            ScoreCard(game("d2", "daily", "classic", all, week(1, 3460)), stamp = dailyStamp(top), spoken = dailyStanding(top))
                        }
                        1 -> {
                            val first = day(1, 1)
                            ScoreCard(game("d3", "daily", "classic", mid, week(1, 386)), stamp = dailyStamp(first), spoken = dailyStanding(first))
                            val last = day(30, 30)
                            ScoreCard(game("d4", "daily", "classic", none, week(null, 0)), streak = 3, stamp = dailyStamp(last), spoken = dailyStanding(last))
                            dailyStanding(last)?.let { Text(it, style = MaterialTheme.typography.titleMedium, color = Ink.onMat) }
                        }
                        2 -> {
                            ScoreCard(game("f1", "free", "classic", mid, record = ModeRecord(12480, 63.6)))
                            NewBadgeStrip(listOf("first", "photo_finish", "long_tail", "hat_trick"))
                            ScoreCard(game("f2", "free", "meme", all, record = ModeRecord(679, 100.0)))
                        }
                        else -> {
                            val sharer = Sharer("cooper.skr", true)
                            val daily = game("d5", "daily", "classic", mid, week(9, 1240))
                            Image(drawScoreCard(this@ResultGalleryActivity, daily, sharer).asImageBitmap(), null, Modifier.fillMaxWidth())
                            Image(drawPreviewCard(this@ResultGalleryActivity, daily, sharer).asImageBitmap(), null, Modifier.fillMaxWidth())
                        }
                    }
                }
            }
        }
    }
}
