package com.cooper.seekermarketcap

import androidx.compose.foundation.background
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.*
import androidx.compose.runtime.Composable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.draw.rotate
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.hapticfeedback.HapticFeedbackType
import androidx.compose.ui.platform.LocalHapticFeedback
import androidx.compose.ui.semantics.LiveRegionMode
import androidx.compose.ui.semantics.clearAndSetSemantics
import androidx.compose.ui.semantics.liveRegion
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp

@Composable private fun DuelArt() {
    BoxWithConstraints(Modifier.fillMaxWidth().height(163.dp).clearAndSetSemantics {}) {
        val w = maxWidth * .53f
        Box(Modifier.align(Alignment.CenterStart).offset(x = 8.dp, y = (-8).dp).rotate(-8f).width(w)
            .height(96.dp).clip(RoundedCornerShape(20.dp)).background(Ink.peach), contentAlignment = Alignment.Center) {
            Text("BONK", color = Ink.dark, fontWeight = FontWeight.Black, fontSize = 32.sp, letterSpacing = (-2).sp)
        }
        Box(Modifier.align(Alignment.CenterEnd).offset(x = (-7).dp, y = 12.dp).rotate(7f).width(w)
            .height(96.dp).clip(RoundedCornerShape(20.dp)).background(Ink.purple), contentAlignment = Alignment.Center) {
            Text("WIF", color = Ink.dark, fontWeight = FontWeight.Black, fontSize = 32.sp, letterSpacing = (-2).sp)
        }
    }
}
@Composable internal fun Welcome(state: WalletAuthState, connect: () -> Unit) {
    BrandBar("SOLANA SEEKER")
    Spacer(Modifier.height(8.dp))
    Text("У кого капа\nбольше?", color = Ink.text, fontSize = 51.sp, lineHeight = 52.sp,
        letterSpacing = (-2.6).sp, fontWeight = FontWeight.ExtraBold)
    BodyText("Выбери токен с большей рыночной капитализацией. Пять сравнений в партии, одно очко за верный ответ.")
    DuelArt()
    PrimaryAction(if (state.busy) "Ждём кошелёк…" else "Войти через Seeker", !state.busy, connect)
    BodyText("Подпись подтверждает вход. Транзакции и комиссии для игры не нужны.")
    if (!state.error.isNullOrBlank()) Text(state.error.orEmpty(), color = Ink.red, style = MaterialTheme.typography.bodyMedium)
}

@Composable internal fun HomeScreen(controller: GameSession) {
    val home = controller.home
    BrandBar("SOLANA SEEKER")
    Title("У кого капа больше?")
    BodyText("Два токена. Выбери тот, чья рыночная капитализация выше.")
    DuelArt()
    if (home != null) {
        val active = home.active
        PrimaryAction(when {
            active == null -> "Начать партию"
            active.phase == "reveal" -> "Продолжить · ответ " + active.index + " из 5"
            else -> "Продолжить · вопрос " + active.index + " из 5"
        }, !controller.busy, controller::play)
        Plate {
            SectionLabel("Твоя неделя")
            Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                Stat("очков", home.weekly.points.toString(), Modifier.weight(1f))
                Stat("место", home.weekly.rank?.let { "#" + it } ?: "—", Modifier.weight(1f))
                Stat("стрик, дн.", home.player.streak.toString(), Modifier.weight(1f))
            }
        }
    }
}

@Composable internal fun PlayScreen(controller: GameSession) {
    val match = controller.game ?: return
    if (match.phase == "result") {
        BrandBar("ПАРТИЯ ЗАВЕРШЕНА")
        Title(if (match.score == 5) "Без единой ошибки!" else "Результат партии")
        Text(match.score.toString() + " / 5", color = Ink.lime, fontSize = 64.sp, fontWeight = FontWeight.ExtraBold,
            letterSpacing = (-4).sp, lineHeight = 72.sp)
        Badges(match.answers)
        Plate {
            Stat("начислено очков", "+" + match.score)
            val rank = (match.weekly ?: controller.home?.weekly)?.rank
            BodyText(rank?.let { "Твоё место за неделю · #" + it } ?: "Место за неделю ещё не определено")
        }
        PrimaryAction("Играть ещё", !controller.busy, controller::play)
        SecondaryAction("Разбор партии", !controller.busy) { controller.openReview(match.id) }
        SecondaryAction("Рейтинг", !controller.busy) { controller.board() }
        return
    }
    val pick = match.answers.find { it.index == match.index && match.phase == "reveal" }
    val pair = pick?.pair ?: match.question ?: return
    BrandBar("ВОПРОС " + match.index + " / 5")
    Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.spacedBy(5.dp)) {
        for (i in 1..5) {
            val answered = match.answers.find { it.index == i }
            val tint = when { answered?.correct == true -> Ink.lime; answered != null -> Ink.red; i == match.index -> Ink.purple; else -> Ink.line }
            Spacer(Modifier.weight(1f).height(4.dp).clip(RoundedCornerShape(4.dp)).background(tint))
        }
    }
    Title("У кого выше капитализация?")
    SectionLabel("Счёт " + match.score + " / 5")
    val waiting = controller.pendingChoice
    fun tag(coin: Coin): String? = when {
        pick != null && pick.winner == coin.id -> "✓  Верный ответ"
        pick != null && pick.selected == coin.id -> "×  Твой выбор"
        waiting == coin.id -> "Твой выбор"
        else -> null
    }
    val haptics = LocalHapticFeedback.current
    val choose: (Coin) -> Unit = { coin ->
        haptics.performHapticFeedback(HapticFeedbackType.LongPress)
        controller.choose(coin.id)
    }
    CoinCard(pair.left, Ink.peach, pick?.leftCap, tag(pair.left), pick == null && waiting == null && !controller.busy) { choose(pair.left) }
    CoinCard(pair.right, Ink.purple, pick?.rightCap, tag(pair.right), pick == null && waiting == null && !controller.busy) { choose(pair.right) }
    if (pick != null) {
        val winner = if (pick.winner == pick.pair.left.id) pick.pair.left else pick.pair.right
        Column(Modifier.semantics { liveRegion = LiveRegionMode.Polite }) {
            Text(if (pick.correct) "Верно!" else "Мимо", color = if (pick.correct) Ink.lime else Ink.red,
                fontWeight = FontWeight.Bold, style = MaterialTheme.typography.titleLarge)
            BodyText("Капитализация " + winner.symbol + " выше на " + percent(pick.difference) + ".")
        }
        PrimaryAction(if (match.index == 5) "Посмотреть результат" else "Дальше", !controller.busy, controller::next)
    } else if (waiting != null && controller.busy) {
        BodyText("Сохраняем твой выбор…")
    }
    SourceLine(if (pick != null) match.snapshot else null)
}
