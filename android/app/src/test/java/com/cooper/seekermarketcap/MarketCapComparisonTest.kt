package com.cooper.seekermarketcap

import org.junit.Assert.assertEquals
import org.junit.Test

class MarketCapComparisonTest {
    private val pair = Pairing(Coin("alpha", "Alpha", "A"), Coin("beta", "Beta", "B"))

    private fun comparison(left: Double, right: Double): String {
        val winner = if (left > right) pair.left else pair.right
        val gap = kotlin.math.abs(left - right) * 100 / minOf(left, right)
        return marketCapComparison(Pick(1, pair, left, right, winner.id, winner.id, true, gap))
    }

    @Test fun largeComparisonsUseMultiplesStartingAtTwo() {
        assertEquals("B’s market cap is 2× as large as A’s.", comparison(20.0, 40.0))
        assertEquals("A’s market cap is 1,825× as large as B’s.", comparison(182_513.0, 100.0))
    }

    @Test fun closeComparisonsUsePercentages() {
        assertEquals("B’s market cap is 15% higher than A’s.", comparison(100.0, 115.0))
        assertEquals("A’s market cap is less than 0.1% higher than B’s.", comparison(100_001.0, 100_000.0))
    }
}
