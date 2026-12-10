package com.cooper.seekermarketcap

import android.content.Context
import android.media.AudioAttributes
import android.media.SoundPool
import android.os.Build
import android.view.HapticFeedbackConstants
import android.view.View
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.setValue

/** Short synthesized sounds (tools/make_sounds.py) and haptics for the duel. */
internal class GameFeel(context: Context) {
    enum class Cue { Tap, Tick, Correct, Wrong, Finish, Combo }

    private val prefs = context.getSharedPreferences("cap_duel_feel", Context.MODE_PRIVATE)
    var soundOn by mutableStateOf(prefs.getBoolean("sound", true)); private set
    var hapticsOn by mutableStateOf(prefs.getBoolean("haptics", true)); private set

    private val pool = SoundPool.Builder().setMaxStreams(4).setAudioAttributes(
        AudioAttributes.Builder().setUsage(AudioAttributes.USAGE_GAME)
            .setContentType(AudioAttributes.CONTENT_TYPE_SONIFICATION).build()
    ).build()
    private val ids = mapOf(
        Cue.Tap to pool.load(context, R.raw.sfx_tap, 1),
        Cue.Tick to pool.load(context, R.raw.sfx_tick, 1),
        Cue.Correct to pool.load(context, R.raw.sfx_correct, 1),
        Cue.Wrong to pool.load(context, R.raw.sfx_wrong, 1),
        Cue.Finish to pool.load(context, R.raw.sfx_finish, 1),
    )

    fun setSound(on: Boolean) { soundOn = on; prefs.edit().putBoolean("sound", on).apply() }
    fun setHaptics(on: Boolean) { hapticsOn = on; prefs.edit().putBoolean("haptics", on).apply() }

    fun play(cue: Cue, view: View? = null) {
        // A combo is the right-answer chime pitched up, with the finish fanfare underneath.
        if (soundOn && cue == Cue.Combo) {
            ids[Cue.Correct]?.let { pool.play(it, 1f, 1f, 2, 0, 1.25f) }
            ids[Cue.Finish]?.let { pool.play(it, .55f, .55f, 1, 0, 1.1f) }
        } else if (soundOn) ids[cue]?.let { pool.play(it, 1f, 1f, 1, 0, 1f) }
        if (hapticsOn && view != null) view.performHapticFeedback(haptic(cue))
    }

    private fun haptic(cue: Cue): Int = when (cue) {
        Cue.Tap -> HapticFeedbackConstants.VIRTUAL_KEY
        Cue.Tick -> HapticFeedbackConstants.CLOCK_TICK
        Cue.Correct -> if (Build.VERSION.SDK_INT >= 30) HapticFeedbackConstants.CONFIRM else HapticFeedbackConstants.VIRTUAL_KEY
        Cue.Wrong -> if (Build.VERSION.SDK_INT >= 30) HapticFeedbackConstants.REJECT else HapticFeedbackConstants.LONG_PRESS
        Cue.Finish, Cue.Combo -> HapticFeedbackConstants.LONG_PRESS
    }

    fun release() = pool.release()
}
