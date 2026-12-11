package com.cooper.seekermarketcap

import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.graphics.Bitmap
import android.graphics.Canvas
import androidx.core.content.res.ResourcesCompat
import java.io.File

/** Debug builds only: draws every badge, earned and locked, into cache/badges.png for design review. */
class BadgeSheetReceiver : BroadcastReceiver() {
    override fun onReceive(context: Context, intent: Intent) {
        val cell = 160f; val gap = 24f
        val bitmap = Bitmap.createBitmap(((cell + gap) * badgeCatalog.size + gap).toInt(), ((cell + gap) * 2 + gap).toInt(),
            Bitmap.Config.ARGB_8888)
        val canvas = Canvas(bitmap)
        canvas.drawColor(0xFFF2F2F0.toInt())
        val face = ResourcesCompat.getFont(context, R.font.archivo_italic)
        for ((row, earned) in listOf(true, false).withIndex()) badgeCatalog.forEachIndexed { i, info ->
            canvas.save()
            canvas.translate(gap + i * (cell + gap), gap + row * (cell + gap))
            BadgeArt.draw(canvas, info.id, cell, earned, face)
            canvas.restore()
        }
        File(context.cacheDir, "badges.png").outputStream().use { bitmap.compress(Bitmap.CompressFormat.PNG, 100, it) }
        // A player card with eight badges, to check how they print on the shared image.
        val sample = Player("FeXoNsample", 7, 9, 42, .81, 6, "cooper.skr", 3149, true, 14,
            listOf("first", "perfect", "on_fire", "streak_3", "streak_7", "podium", "quick_draw", "genesis"))
        File(context.cacheDir, "card.png").outputStream().use {
            drawProfileCard(context, sample, "cooper.skr").compress(Bitmap.CompressFormat.PNG, 100, it)
        }
    }
}
