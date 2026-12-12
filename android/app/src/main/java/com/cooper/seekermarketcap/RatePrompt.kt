package com.cooper.seekermarketcap

import android.content.Context
import android.content.Intent
import android.net.Uri

/**
 * "Enjoying Cap Duel? Rate it": a quiet line on the result after a 4/5 or 5/5, never a pop-up.
 * At most twice, at least three days apart, never again once tapped, and only where the
 * Solana dApp Store can open the listing (reviews there lift the app in the store).
 */
internal object RatePrompt {
    private const val LISTING = "solanadappstore://details?id=com.cooper.capduel"
    private const val TIMES = 2
    private const val GAP_MS = 3 * 86_400_000L
    private fun prefs(context: Context) = context.getSharedPreferences("cap_duel_rate", Context.MODE_PRIVATE)
    private fun listing() = Intent(Intent.ACTION_VIEW, Uri.parse(LISTING))

    fun due(context: Context, now: Long = System.currentTimeMillis()): Boolean {
        val prefs = prefs(context)
        if (prefs.getBoolean("tapped", false) || prefs.getInt("shown", 0) >= TIMES) return false
        if (now - prefs.getLong("last", 0L) < GAP_MS) return false
        return listing().resolveActivity(context.packageManager) != null
    }

    fun shown(context: Context, now: Long = System.currentTimeMillis()) {
        val prefs = prefs(context)
        prefs.edit().putInt("shown", prefs.getInt("shown", 0) + 1).putLong("last", now).apply()
    }

    fun open(context: Context) {
        prefs(context).edit().putBoolean("tapped", true).apply()
        runCatching { context.startActivity(listing().addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)) }
    }
}
