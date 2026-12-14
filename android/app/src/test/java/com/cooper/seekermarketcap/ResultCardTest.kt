package com.cooper.seekermarketcap

import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Test

/** What the result card stamps and prints (0.9.6). */
class ResultCardTest {
    private fun day(rank: Int?, players: Int?) = DailyInfo("completed", "g", 3, 400, rank, players, "2026-12-14")
    private fun game(score: Int, kind: String = "classic") =
        Match("g", "result", 5, score, "2026-12-14T00:05:03.120Z", null, emptyList(), null, kind = kind, completed = true, receivedAt = 0L)

    @Test fun `the stamp says how the day went`() {
        assertEquals("FIRST IN", dailyStamp(day(1, 1)))
        assertEquals("#1 OF 30", dailyStamp(day(1, 30)))
        assertEquals("BEAT 55%", dailyStamp(day(14, 30)))
        assertEquals("BEAT 96%", dailyStamp(day(2, 30)))
        assertEquals("BEAT 3%", dailyStamp(day(29, 30)))
    }

    @Test fun `nothing is stamped on last place or before the standing is known`() {
        assertNull(dailyStamp(day(30, 30)))
        assertNull(dailyStamp(day(null, 30)))
        assertNull(dailyStamp(day(3, null)))
        assertNull(dailyStamp(null))
        // the plain line still says the place
        assertEquals("#30 of 30 players today.", dailyStanding(day(30, 30)))
    }

    @Test fun `the stamp and the spoken line agree`() {
        assertEquals("Better than 55% of players today.", dailyStanding(day(14, 30)))
        assertEquals("#1 of 30 players today.", dailyStanding(day(1, 30)))
        assertEquals("You’re the first to finish today’s duel.", dailyStanding(day(1, 1)))
    }

    @Test fun `the corner of a card is the day, or PERFECT for five of five`() {
        assertEquals("DEC 14", resultTag(game(3)))
        assertEquals("PERFECT", resultTag(game(5)))
        // five in a row in Endless is a run, not a perfect game
        assertEquals("DEC 14", resultTag(game(5, "endless")))
        assertEquals("JAN 1", dayTag("2027-01-01T00:00:00Z"))
        assertEquals("", dayTag("soon"))
    }

    @Test fun `whole numbers print with separators`() {
        assertEquals("0", grouped(0))
        assertEquals("999", grouped(999))
        assertEquals("12,480", grouped(12480))
    }

    @Test fun aChallengeWithOneDayLeftSaysDayNotDays() {
        val inHours = { hours: Long -> java.time.Instant.now().plusSeconds(hours * 3600 + 600).toString() }
        assertEquals("1 day left", timeLeft(inHours(24)))
        assertEquals("2 days left", timeLeft(inHours(30)))
        assertEquals("7 days left", timeLeft(inHours(160)))
        assertEquals("5h left", timeLeft(inHours(5)))
        assertEquals("Ends within the hour", timeLeft(inHours(0)))
        assertEquals(null, timeLeft(null))
    }
}
