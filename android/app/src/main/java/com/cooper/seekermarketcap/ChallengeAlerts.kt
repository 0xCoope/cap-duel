package com.cooper.seekermarketcap

import android.Manifest
import android.app.AlarmManager
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.content.pm.PackageManager
import android.net.Uri
import android.os.Build
import android.os.SystemClock
import androidx.core.app.NotificationCompat
import androidx.core.content.ContextCompat
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.launch
import java.time.Instant

/**
 * Challenges by name without a push server: about once an hour the app asks the game server
 * for challenges waiting for the player and friends' scores on theirs, and posts a notification
 * for anything new. On by default, but nothing is asked of the server until Android allows notifications:
 * until 0.9.6 the phone polled every hour for alerts it was not allowed to show.
 */
internal object ChallengeAlerts {
    private const val CHANNEL = "challenges"
    private const val ACTION = "com.cooper.seekermarketcap.CHECK_CHALLENGES"
    private fun prefs(context: Context) = context.getSharedPreferences("cap_duel_challenges", Context.MODE_PRIVATE)

    fun enabled(context: Context) = prefs(context).getBoolean("on", true)
    fun allowed(context: Context) = Build.VERSION.SDK_INT < 33 ||
        ContextCompat.checkSelfPermission(context, Manifest.permission.POST_NOTIFICATIONS) == PackageManager.PERMISSION_GRANTED

    fun set(context: Context, on: Boolean) {
        prefs(context).edit().putBoolean("on", on).apply()
        if (on) schedule(context) else cancel(context)
    }

    private fun alarm(context: Context) = PendingIntent.getBroadcast(context, 2,
        Intent(context, ChallengeReceiver::class.java).setAction(ACTION),
        PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT)

    /**
     * Arms the hourly check, or drops it while the switch is off or notifications are not allowed. Cheap to call
     * on every launch. Scores that came in before the check was armed (again) are never announced.
     */
    fun schedule(context: Context) {
        val prefs = prefs(context)
        val armed = prefs.getBoolean("armed", false)
        if (!prefs.getBoolean("on", true) || !allowed(context)) {
            if (armed) prefs.edit().putBoolean("armed", false).apply()
            cancel(context)
            return
        }
        if (!armed) prefs.edit().putBoolean("armed", true).putString("since", Instant.now().toString()).apply()
        // Inexact and not waking the phone: Android batches it with other work, so "hourly" is roughly hourly.
        context.getSystemService(AlarmManager::class.java).setInexactRepeating(AlarmManager.ELAPSED_REALTIME,
            SystemClock.elapsedRealtime() + AlarmManager.INTERVAL_HOUR, AlarmManager.INTERVAL_HOUR, alarm(context))
    }

    fun cancel(context: Context) = context.getSystemService(AlarmManager::class.java).cancel(alarm(context))

    /** Challenges already shown on the home screen need no notification. */
    fun markSeen(context: Context, incoming: List<IncomingChallenge>) {
        val prefs = prefs(context)
        val seen = prefs.getStringSet("incoming", emptySet()).orEmpty()
        val codes = incoming.map { it.code }.toSet()
        if (!seen.containsAll(codes)) prefs.edit().putStringSet("incoming", seen + codes).apply()
    }

    suspend fun check(context: Context) {
        // Nothing could be shown: no request is made (and the alarm is dropped until the next launch re-arms it).
        if (!enabled(context) || !allowed(context)) { schedule(context); return }
        val session = SessionStore(context).load() ?: return
        val inbox = MarketApi(session.token).inbox(quick = true)
        val prefs = prefs(context)
        val seenIncoming = prefs.getStringSet("incoming", emptySet()).orEmpty()
        val seenResults = prefs.getStringSet("results", emptySet()).orEmpty()
        val since = prefs.getString("since", null) ?: Instant.now().toString()
        val key = { r: ChallengeResult -> r.code + "/" + r.friend.address }
        val fresh = inbox.incoming.filter { it.code !in seenIncoming && it.gameId == null }
        val scores = inbox.results.filter { key(it) !in seenResults && it.finishedAt > since }
        // Keep only what the server still lists: everything else can't come back.
        prefs.edit().putStringSet("incoming", inbox.incoming.map { it.code }.toSet())
            .putStringSet("results", inbox.results.map(key).toSet()).apply()
        if (BuildConfig.DEBUG) android.util.Log.i("CapDuel", "Challenge check: ${fresh.size} new, ${scores.size} scores")
        if (fresh.isEmpty() && scores.isEmpty()) return
        val manager = context.getSystemService(NotificationManager::class.java)
        manager.createNotificationChannel(NotificationChannel(CHANNEL, "Challenges", NotificationManager.IMPORTANCE_DEFAULT)
            .apply { description = "A friend challenged you, or played your challenge." })
        fresh.take(3).forEach { item ->
            val from = item.from.displayName?.let(::nameLabel) ?: shortWallet(item.from.address)
            post(context, manager, item.code, item.code.hashCode(), "$from challenged you",
                "Beat ${item.from.score}/5 (${item.from.points} pts)" +
                    (if (item.kind == "meme") " in Meme only." else ".") + " Same five duels, ten seconds each.")
        }
        scores.take(3).forEach { result ->
            val friend = result.friend.displayName?.let(::nameLabel) ?: shortWallet(result.friend.address)
            val score = "${result.friend.points} pts vs your ${result.ownPoints}."
            post(context, manager, result.code, key(result).hashCode(),
                if (result.beat) "$friend beat your score" else "$friend played your challenge",
                when {
                    result.beat -> "$score Win it back with a new challenge."
                    result.friend.points == result.ownPoints -> "$score It’s a tie."
                    else -> "$score You win this one."
                })
        }
    }

    /** Tapping opens the challenge in the app, the same way a challenge link does. */
    private fun post(context: Context, manager: NotificationManager, code: String, id: Int, title: String, text: String) {
        val open = PendingIntent.getActivity(context, id,
            Intent(Intent.ACTION_VIEW, Uri.parse("capduel://c/$code"), context, MainActivity::class.java)
                .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_CLEAR_TOP),
            PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT)
        manager.notify(id, NotificationCompat.Builder(context, CHANNEL)
            .setSmallIcon(R.drawable.ic_stat_duel)
            .setColor(0xFF2C2D30.toInt())
            .setContentTitle(title)
            .setContentText(text)
            .setStyle(NotificationCompat.BigTextStyle().bigText(text))
            .setContentIntent(open)
            .setAutoCancel(true)
            .build())
    }
}

class ChallengeReceiver : BroadcastReceiver() {
    override fun onReceive(context: Context, intent: Intent) {
        val pending = goAsync()
        val app = context.applicationContext
        CoroutineScope(Dispatchers.IO).launch {
            // Offline, signed out or an expired session: try again at the next check. A receiver gets about
            // ten seconds, so a slow network is given up on before Android steps in.
            try { kotlinx.coroutines.withTimeoutOrNull(8_000) { ChallengeAlerts.check(app) } }
            catch (e: Exception) { if (BuildConfig.DEBUG) android.util.Log.i("CapDuel", "Challenge check skipped: ${e.javaClass.simpleName}") }
            finally { pending.finish() }
        }
    }
}
