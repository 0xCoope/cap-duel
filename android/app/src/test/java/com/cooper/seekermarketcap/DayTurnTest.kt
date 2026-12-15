package com.cooper.seekermarketcap

import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test

/** What the app shows once the UTC day has turned: a Daily Duel result left open, the widget's streak (0.9.6). */
class DayTurnTest {
    private fun daily(started: String, id: String = "g") =
        Match(id, "result", 5, 3, started, null, emptyList(), null, mode = "daily", completed = true, started = started, receivedAt = 0L)

    @Test fun `yesterday's Daily Duel gives way to today's`() {
        val old = daily("2026-12-14T21:10:00.000Z")
        assertTrue(staleDaily(old, DailyInfo("available", null, null, null, null, 12, "2026-12-15")))
        assertTrue(staleDaily(old, DailyInfo("active", "g2", null, null, null, 12, "2026-12-15")))
        // An older server sends no day: the phone's own UTC date stands in.
        assertTrue(staleDaily(old, DailyInfo("available", null, null, null, null), utcToday = "2026-12-15"))
        assertFalse(staleDaily(old, DailyInfo("available", null, null, null, null), utcToday = "2026-12-14"))
        // Today's is finished too: nothing left to send the player to.
        assertFalse(staleDaily(old, DailyInfo("completed", "g2", 4, 700, 3, 12, "2026-12-15")))
    }

    @Test fun `a result that has just landed is never taken for an old one`() {
        val fresh = daily("2026-12-15T09:00:00.000Z")
        // The home data has not caught up yet (or the phone went offline): it still says "not played".
        assertFalse(staleDaily(fresh, DailyInfo("available", null, null, null, null, 12, "2026-12-15")))
        assertFalse(staleDaily(fresh, DailyInfo("active", "g", null, null, null, 12, "2026-12-15")))
        assertFalse(staleDaily(fresh, DailyInfo("completed", "g", 3, 400, 5, 12, "2026-12-15")))
        assertFalse(staleDaily(fresh, null))
        // A free game is never a stale Daily Duel, and a game from an older server (no start time) is left alone.
        assertFalse(staleDaily(fresh.copy(mode = "free"), DailyInfo("available", null, null, null, null, 12, "2026-12-16")))
        assertFalse(staleDaily(fresh.copy(started = null), DailyInfo("available", null, null, null, null, 12, "2026-12-16")))
    }

    @Test fun `a streak is shown only while it is alive`() {
        assertEquals(5, aliveStreak(savedDay = 100, today = 100, daily = "available", streak = 5))
        assertEquals(5, aliveStreak(savedDay = 100, today = 101, daily = "completed", streak = 5))
        // Yesterday's Daily Duel was not played: the streak burnt at midnight.
        assertEquals(0, aliveStreak(savedDay = 100, today = 101, daily = "available", streak = 5))
        assertEquals(0, aliveStreak(savedDay = 100, today = 101, daily = "active", streak = 5))
        assertEquals(0, aliveStreak(savedDay = 100, today = 102, daily = "completed", streak = 5))
        assertEquals(0, aliveStreak(savedDay = -1, today = 102, daily = null, streak = 0))
    }
}
