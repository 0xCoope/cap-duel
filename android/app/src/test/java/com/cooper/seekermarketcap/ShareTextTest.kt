package com.cooper.seekermarketcap

import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

/** 0.9.2: the Daily Duel number, the shared text (always crediting @0xC00per) and the home screen's "Yesterday" line. */
class ShareTextTest {
    private fun pick(index: Int, correct: Boolean, gap: Double, left: String = "SOL", right: String = "BONK") =
        Pick(index, Pairing(Coin(left.lowercase(), left, left), Coin(right.lowercase(), right, right)), 2.0, 1.0,
            left.lowercase(), left.lowercase(), correct, gap, points = if (correct) 120 else 0)

    private fun match(mode: String, kind: String = "classic", marks: List<Boolean>, snapshot: String = "2026-12-13T00:05:00Z") =
        Match("g1", "result", 5, marks.count { it }, snapshot, null,
            marks.mapIndexed { i, right -> pick(i + 1, right, listOf(400.0, 150.0, 60.0, 25.0, 7.1)[i], if (i == 4) "PENGU" else "SOL",
                if (i == 4) "GNO" else "BONK") }, null, mode = mode, points = 480, kind = kind, completed = true, receivedAt = 0L)

    @Test fun dailyNumbersCountFromTenthOfDecember() {
        assertEquals(1, dailyNumber("2026-12-10/pool-v2"))
        assertEquals(4, dailyNumber("2026-12-13T00:05:00Z"))
        assertEquals(23, dailyNumber("2027-01-01"))
    }

    @Test fun dailyShareNamesTheDuelLinksTheGameAndCreditsCooper() {
        val text = resultText(match("daily", marks = listOf(true, true, false, true, true)), "https://cap-duel.example/s/ABC234")
        assertTrue(text, text.startsWith("Cap Duel · Daily Duel #4 🃏 4/5 · 480 pts\n🟨🟨🟥🟨🟨\n"))
        assertTrue(text, text.contains("https://cap-duel.example/s/ABC234"))
        assertTrue(text, text.endsWith("by @0xC00per"))
    }

    @Test fun offlineShareFallsBackToTheAppPageAndStillCreditsCooper() {
        val text = resultText(match("free", "meme", listOf(true, true, true, true, true)), null)
        assertTrue(text, text.contains("Meme only") && text.contains("Perfect 5/5") && text.contains(APP_URL))
        assertTrue(text, text.endsWith("by @0xC00per"))
    }

    @Test fun theHardestCallIsTheClosestRightPick() {
        val call = hardestCall(match("free", marks = listOf(true, true, true, true, true)))!!
        assertEquals(HardestCall("PENGU", "GNO", "7.1% apart"), call)
        assertEquals("5.0× apart", hardestCall(match("free", marks = listOf(true, false, false, false, false)))!!.gap)
        assertNull(hardestCall(match("free", marks = listOf(false, false, false, false, false))))
    }

    @Test fun yesterdayLineShowsYourRankOrTheWinner() {
        assertEquals("Yesterday: #4 of 21 · 4/5 · best 5/5", yesterdayLine(Yesterday(21, 5, "cooper.skr", "w1", 4, 4)))
        assertEquals("Yesterday: 21 players, best cooper.skr 5/5", yesterdayLine(Yesterday(21, 5, "cooper.skr", "w1", null, null)))
        assertEquals("Yesterday: 1 player, best @capking 3/5", yesterdayLine(Yesterday(1, 3, "capking", "w1", null, null)))
        assertNull(yesterdayLine(null))
    }
}
