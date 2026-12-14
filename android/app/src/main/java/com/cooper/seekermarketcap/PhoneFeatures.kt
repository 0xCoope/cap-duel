package com.cooper.seekermarketcap

import android.Manifest
import android.app.AlarmManager
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.appwidget.AppWidgetManager
import android.appwidget.AppWidgetProvider
import android.content.BroadcastReceiver
import android.content.ComponentName
import android.content.Context
import android.content.Intent
import android.content.pm.PackageManager
import android.os.Build
import android.widget.RemoteViews
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.setValue
import androidx.core.app.NotificationCompat
import androidx.core.content.ContextCompat
import java.util.Calendar

internal fun utcDay(time: Long = System.currentTimeMillis()) = time / 86_400_000

/** Milliseconds until the next Daily Duel is dealt at 00:00 UTC. */
internal fun untilNextDuel(now: Long = System.currentTimeMillis()) = (utcDay(now) + 1) * 86_400_000 - now

/** Time to the next Daily Duel, rounded up to the minute: "10h 15m", "42m"; the widget shows whole hours. */
internal fun nextDuelText(now: Long = System.currentTimeMillis(), hoursOnly: Boolean = false): String {
    val minutes = ((untilNextDuel(now) + 59_999) / 60_000).toInt()
    val hours = minutes / 60
    return when {
        hoursOnly && hours >= 1 -> "${hours}h"
        hours >= 1 -> "${hours}h ${minutes % 60}m"
        else -> "${minutes.coerceAtLeast(1)}m"
    }
}

/** What the widget and the reminder know about the player, saved whenever the home screen loads. */
internal object PlayerSnapshot {
    private fun prefs(context: Context) = context.getSharedPreferences("cap_duel_snapshot", Context.MODE_PRIVATE)

    /**
     * Called on every change of the home data, which is every answer of a game: the widget is redrawn
     * (four text bitmaps and a system call) only when something it shows has changed.
     */
    fun save(context: Context, home: HomeInfo) {
        ChallengeAlerts.markSeen(context, home.incoming)
        val daily = home.daily
        val prefs = prefs(context)
        val day = utcDay()
        val status = daily?.status ?: "available"
        val score = daily?.score ?: 0
        val points = daily?.points ?: 0
        if (prefs.getLong("day", -1) == day && prefs.getInt("streak", -1) == home.player.streak &&
            prefs.getString("daily", null) == status && prefs.getInt("score", -1) == score &&
            prefs.getInt("points", -1) == points) return
        prefs.edit()
            .putLong("day", day)
            .putInt("streak", home.player.streak)
            .putString("daily", status)
            .putInt("score", score)
            .putInt("points", points)
            .apply()
        DuelWidget.refresh(context)
    }

    /** True when today's Daily Duel is already finished (UTC day). */
    fun dailyDone(context: Context): Boolean = prefs(context).let {
        it.getLong("day", -1) == utcDay() && it.getString("daily", null) == "completed"
    }

    fun streak(context: Context) = prefs(context).getInt("streak", 0)
    fun score(context: Context) = prefs(context).getInt("score", 0)
    fun points(context: Context) = prefs(context).getInt("points", 0)
}

/** Home-screen widget: streak, today's Daily Duel and a Play button. */
class DuelWidget : AppWidgetProvider() {
    override fun onUpdate(context: Context, manager: AppWidgetManager, ids: IntArray) {
        ids.forEach { manager.updateAppWidget(it, views(context)) }
    }

    companion object {
        fun refresh(context: Context) {
            val manager = AppWidgetManager.getInstance(context)
            val ids = manager.getAppWidgetIds(ComponentName(context, DuelWidget::class.java))
            if (ids.isNotEmpty()) ids.forEach { manager.updateAppWidget(it, views(context)) }
        }

        private fun views(context: Context) = RemoteViews(context.packageName, R.layout.duel_widget).apply {
            fun print(id: Int, text: String, sp: Float, color: Int) {
                setImageViewBitmap(id, cardText(context, text, sp, color))
                setContentDescription(id, text)
            }
            val streak = PlayerSnapshot.streak(context)
            print(R.id.widget_brand, "CAP DUEL", 20f, 0xFFFFFFFF.toInt())
            print(R.id.widget_streak, streak.toString(), 18f, 0xFFFFFFFF.toInt())
            setContentDescription(R.id.widget_streak, "$streak-day streak")
            if (PlayerSnapshot.dailyDone(context)) {
                print(R.id.widget_title, "Done · ${PlayerSnapshot.score(context)}/5", 26f, 0xFFFFFFFF.toInt())
                setTextViewText(R.id.widget_detail, "${PlayerSnapshot.points(context)} points today. Next duel in ${nextDuelText(hoursOnly = true)}.")
                print(R.id.widget_play, "Free play", 19f, 0xFF14161A.toInt())
            } else {
                print(R.id.widget_title, "Daily Duel ready", 26f, 0xFFFFFFFF.toInt())
                setTextViewText(R.id.widget_detail, "The same five duels for every player. Ten seconds each.")
                print(R.id.widget_play, "Play", 19f, 0xFF14161A.toInt())
            }
            setOnClickPendingIntent(R.id.widget_root, openApp(context))
            setOnClickPendingIntent(R.id.widget_play, openApp(context))
        }
    }
}

/** Text in the card face (Archivo, black, extra-condensed, italic) as a bitmap for RemoteViews. */
private fun cardText(context: Context, text: String, sp: Float, color: Int): android.graphics.Bitmap {
    val px = sp * context.resources.displayMetrics.scaledDensity
    val paint = android.graphics.Paint(android.graphics.Paint.ANTI_ALIAS_FLAG).apply {
        typeface = androidx.core.content.res.ResourcesCompat.getFont(context, R.font.archivo_italic)
        fontVariationSettings = "'wght' 900, 'wdth' 62"
        textSize = px; this.color = color
    }
    val metrics = paint.fontMetrics
    val width = (paint.measureText(text) + px * .2f).toInt().coerceAtLeast(1)
    val height = (metrics.descent - metrics.ascent).toInt().coerceAtLeast(1)
    return android.graphics.Bitmap.createBitmap(width, height, android.graphics.Bitmap.Config.ARGB_8888).also {
        android.graphics.Canvas(it).drawText(text, px * .05f, -metrics.ascent, paint)
    }
}

private fun openApp(context: Context): PendingIntent = PendingIntent.getActivity(context, 0,
    Intent(context, MainActivity::class.java).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_CLEAR_TOP),
    PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT)

/** A once-a-day nudge, skipped when today's Daily Duel is already played. Off until the player turns it on. */
internal class Reminders(private val context: Context) {
    private val prefs = context.getSharedPreferences("cap_duel_reminder", Context.MODE_PRIVATE)
    var enabled by mutableStateOf(prefs.getBoolean("on", false)); private set
    var hour by mutableIntStateOf(prefs.getInt("hour", 19)); private set
    /** The switch has never been touched: a Daily Duel result offers the reminder. Once it is turned off by hand, it no longer does. */
    val undecided: Boolean get() = !prefs.contains("on")
    /** Times Android's permission question came back "no". After the second it stops asking, and only its settings can allow. */
    var refusals by mutableIntStateOf(prefs.getInt("refused", 0)); private set
    fun refused() { refusals += 1; prefs.edit().putInt("refused", refusals).apply() }

    val allowed: Boolean get() = Build.VERSION.SDK_INT < 33 ||
        ContextCompat.checkSelfPermission(context, Manifest.permission.POST_NOTIFICATIONS) == PackageManager.PERMISSION_GRANTED

    fun set(on: Boolean) {
        enabled = on
        if (on) refusals = 0
        prefs.edit().putBoolean("on", on).putInt("refused", refusals).apply()
        if (on) schedule(context) else cancel(context)
    }

    fun at(value: Int) {
        hour = value
        prefs.edit().putInt("hour", value).apply()
        if (enabled) schedule(context)
    }

    companion object {
        const val CHANNEL = "daily_duel"
        private fun alarm(context: Context) = PendingIntent.getBroadcast(context, 1,
            Intent(context, ReminderReceiver::class.java).setAction("com.cooper.seekermarketcap.REMIND"),
            PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT)

        fun schedule(context: Context) {
            val prefs = context.getSharedPreferences("cap_duel_reminder", Context.MODE_PRIVATE)
            if (!prefs.getBoolean("on", false)) return
            val next = Calendar.getInstance().apply {
                set(Calendar.HOUR_OF_DAY, prefs.getInt("hour", 19)); set(Calendar.MINUTE, 0)
                set(Calendar.SECOND, 0); set(Calendar.MILLISECOND, 0)
                if (timeInMillis <= System.currentTimeMillis()) add(Calendar.DAY_OF_YEAR, 1)
            }
            // A one-shot alarm with a 15-minute window, re-armed after each delivery. Repeating inexact
            // alarms may drift by most of a day on recent Android, which is useless for a 7 pm nudge.
            context.getSystemService(AlarmManager::class.java)
                .setWindow(AlarmManager.RTC_WAKEUP, next.timeInMillis, 15 * 60_000L, alarm(context))
        }

        fun cancel(context: Context) = context.getSystemService(AlarmManager::class.java).cancel(alarm(context))
    }
}

class ReminderReceiver : BroadcastReceiver() {
    override fun onReceive(context: Context, intent: Intent) {
        if (intent.action == Intent.ACTION_BOOT_COMPLETED || intent.action == Intent.ACTION_MY_PACKAGE_REPLACED) {
            Reminders.schedule(context)
            ChallengeAlerts.schedule(context)
            return
        }
        Reminders.schedule(context)
        if (PlayerSnapshot.dailyDone(context)) return
        if (Build.VERSION.SDK_INT >= 33 && ContextCompat.checkSelfPermission(context,
                Manifest.permission.POST_NOTIFICATIONS) != PackageManager.PERMISSION_GRANTED) return
        val manager = context.getSystemService(NotificationManager::class.java)
        manager.createNotificationChannel(NotificationChannel(Reminders.CHANNEL, "Daily Duel reminder",
            NotificationManager.IMPORTANCE_DEFAULT).apply { description = "One nudge a day if you haven’t played the Daily Duel." })
        val streak = PlayerSnapshot.streak(context)
        val text = if (streak > 0) "Five duels, ten seconds each. Keep your $streak-day streak alive."
            else "Five duels, ten seconds each. Same deal for every player."
        manager.notify(7, NotificationCompat.Builder(context, Reminders.CHANNEL)
            .setSmallIcon(R.drawable.ic_stat_duel)
            .setColor(0xFF2C2D30.toInt())
            .setContentTitle("Today’s Daily Duel is dealt")
            .setContentText(text)
            .setContentIntent(openApp(context))
            .setAutoCancel(true)
            .build())
    }
}
