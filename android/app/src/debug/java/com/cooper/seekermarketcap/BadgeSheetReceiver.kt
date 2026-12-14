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
        val cell = 160f; val gap = 24f; val columns = 8
        val rows = (badgeCatalog.size + columns - 1) / columns
        val bitmap = Bitmap.createBitmap(((cell + gap) * columns + gap).toInt(), ((cell + gap) * rows * 2 + gap).toInt(),
            Bitmap.Config.ARGB_8888)
        val canvas = Canvas(bitmap)
        canvas.drawColor(0xFFF2F2F0.toInt())
        val face = ResourcesCompat.getFont(context, R.font.archivo_italic)
        for ((half, earned) in listOf(true, false).withIndex()) badgeCatalog.forEachIndexed { i, info ->
            canvas.save()
            canvas.translate(gap + i % columns * (cell + gap), gap + (half * rows + i / columns) * (cell + gap))
            BadgeArt.draw(canvas, info.id, cell, earned, face)
            canvas.restore()
        }
        File(context.cacheDir, "badges.png").outputStream().use { bitmap.compress(Bitmap.CompressFormat.PNG, 100, it) }
        // A player card with eight badges, to check how they print on the shared image.
        val sample = Player("FeXoNsample", 7, 9, 42, 81.0, 6, "cooper.skr", 3149, true, 14,
            listOf("first", "perfect", "on_fire", "streak_3", "streak_7", "podium", "quick_draw", "genesis"), avatar = "crown:pink")
        File(context.cacheDir, "card.png").outputStream().use {
            drawProfileCard(context, sample, "cooper.skr").compress(Bitmap.CompressFormat.PNG, 100, it)
        }
        // Every coin emblem on every plate (0.9.5), the last row with the Genesis rim.
        val emblems = AvatarArt.free + AvatarArt.earned.keys
        val coin = 120f; val pad = 16f
        val sheet = Bitmap.createBitmap(((coin + pad) * emblems.size + pad).toInt(), ((coin + pad) * (AvatarArt.plates.size + 1) + pad).toInt(),
            Bitmap.Config.ARGB_8888)
        val c = Canvas(sheet)
        c.drawColor(0xFF2C2D30.toInt())
        (AvatarArt.plates + "signal").forEachIndexed { row, plate ->
            emblems.forEachIndexed { col, emblem ->
                c.save()
                c.translate(pad + col * (coin + pad), pad + row * (coin + pad))
                AvatarArt.draw(c, coin, emblem, plate, row == AvatarArt.plates.size)
                c.restore()
            }
        }
        File(context.cacheDir, "avatars.png").outputStream().use { sheet.compress(Bitmap.CompressFormat.PNG, 100, it) }
    }
}
