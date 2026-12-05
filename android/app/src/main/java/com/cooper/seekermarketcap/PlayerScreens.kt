package com.cooper.seekermarketcap

import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.lazy.rememberLazyListState
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp

@Composable private fun StandingLine(row: Standing, me: Boolean, enabled: Boolean, onOpen: () -> Unit) {
    Row(Modifier.fillMaxWidth().clip(RoundedCornerShape(14.dp)).background(if (me) Ink.surface else Ink.bg)
        .clickable(enabled = enabled, role = Role.Button, onClick = onOpen).heightIn(min = 56.dp)
        .padding(horizontal = 12.dp, vertical = 8.dp), verticalAlignment = Alignment.CenterVertically,
        horizontalArrangement = Arrangement.spacedBy(8.dp)) {
        Text(row.rank?.let { "#" + it } ?: "—", color = if (me) Ink.lime else Ink.soft, fontWeight = FontWeight.SemiBold)
        Column(Modifier.weight(1f)) {
            Text(if (me) "Ты" else shortWallet(row.address), color = Ink.text, fontWeight = FontWeight.SemiBold)
            if (me) BodyText(if (row.rank == null) "Ещё нет места" else shortWallet(row.address))
        }
        Text(row.points.toString() + " очк.", color = Ink.text)
    }
}
@Composable internal fun BoardScreen(controller: GameSession, modifier: Modifier = Modifier) {
    val board = controller.standings
    Column(modifier.fillMaxWidth().padding(horizontal = 20.dp), verticalArrangement = Arrangement.spacedBy(12.dp)) {
        BrandBar()
        Title("Рейтинг")
        Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
            FilterChip(controller.weekly, { controller.board(true) }, { Text("Неделя") }, enabled = !controller.busy)
            FilterChip(!controller.weekly, { controller.board(false) }, { Text("Всё время") }, enabled = !controller.busy)
        }
        if (board != null) {
            StandingLine(board.own, true, !controller.busy) { controller.profile(controller.address) }
            SectionLabel(if (controller.weekly) "Очки с понедельника, 00:00 UTC" else "Очки всех завершённых партий")
            key(controller.weekly) {
                LazyColumn(state = rememberLazyListState(), contentPadding = PaddingValues(bottom = 16.dp),
                    verticalArrangement = Arrangement.spacedBy(2.dp)) {
                    if (board.rows.isEmpty()) item { BodyText("Сыграй партию, чтобы открыть таблицу счёта.") }
                    items(board.rows, key = { it.address }) { row ->
                        StandingLine(row, false, !controller.busy) { controller.profile(row.address) }
                    }
                    if (board.next != null) item { SecondaryAction("Показать ещё", !controller.busy, controller::moreRankings) }
                }
            }
        }
    }
}

@Composable internal fun ProfileScreen(controller: GameSession, logout: () -> Unit, modifier: Modifier = Modifier) {
    val player = controller.player
    val own = player?.address == controller.address
    val history = controller.history
    LazyColumn(modifier.fillMaxWidth(), contentPadding = PaddingValues(start = 20.dp, end = 20.dp, bottom = 24.dp),
        verticalArrangement = Arrangement.spacedBy(12.dp)) {
        item { BrandBar() }
        item { Title(if (own || player == null) "Профиль" else "Профиль игрока") }
        if (player != null) {
            item { SectionLabel(shortWallet(player.address)) }
            item {
                Plate {
                    Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.spacedBy(6.dp)) {
                        Stat("стрик, дн.", player.streak.toString(), Modifier.weight(1f))
                        Stat("рекорд, дн.", player.best.toString(), Modifier.weight(1f))
                    }
                    HorizontalDivider(color = Ink.line)
                    Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.spacedBy(6.dp)) {
                        Stat("партий", player.games.toString(), Modifier.weight(1f))
                        Stat("точность", player.accuracy?.let(::percent) ?: "—", Modifier.weight(1.2f))
                        Stat("игр 5/5", player.perfect.toString(), Modifier.weight(1f))
                    }
                }
            }
            if (own && controller.home?.active != null) item { PrimaryAction("Продолжить партию", !controller.busy, controller::play) }
            item { Text("История партий", color = Ink.text, fontSize = 21.sp, fontWeight = FontWeight.Bold) }
            if (history != null && history.games.isEmpty()) item { BodyText("Здесь появятся сыгранные партии.") }
            items(history?.games.orEmpty(), key = { it.id }) { entry ->
                Row(Modifier.fillMaxWidth().clip(RoundedCornerShape(15.dp)).background(Ink.surface)
                    .clickable(enabled = !controller.busy && (entry.canReview || (!entry.finished && own)), role = Role.Button) {
                        if (entry.finished) controller.openReview(entry.id) else controller.play()
                    }.padding(14.dp), verticalAlignment = Alignment.CenterVertically) {
                    Column(Modifier.weight(1f)) {
                        Text(if (entry.finished) whenText(entry.whenPlayed) else "В процессе", color = Ink.text, fontWeight = FontWeight.Medium)
                        Text(if (!entry.finished) "Ответов: " + entry.answered + " из 5" else if (entry.canReview) "Разбор партии" else "Сыграй сегодня, чтобы открыть разбор",
                            color = Ink.soft, style = MaterialTheme.typography.labelMedium)
                    }
                    Text(if (entry.finished) entry.score.toString() + " / 5" else "→", color = Ink.lime, fontWeight = FontWeight.Bold)
                }
            }
            if (history?.next != null) item { SecondaryAction("Ещё партии", !controller.busy, controller::moreHistory) }
            if (own) item { SecondaryAction("Выйти из аккаунта", !controller.busy, logout) }
        }
    }
}

@Composable internal fun ReviewScreen(controller: GameSession) {
    val review = controller.review
    var errorsOnly by rememberSaveable { mutableStateOf(false) }
    BrandBar()
    Title("Разбор партии")
    if (review != null) {
        SectionLabel("Результат " + review.score + " / 5")
        FilterChip(errorsOnly, { errorsOnly = !errorsOnly }, { Text("Только ошибки") })
        val picks = review.answers.filter { !errorsOnly || !it.correct }
        if (picks.isEmpty()) BodyText("Все пять ответов верны.")
        picks.forEach { a ->
            Plate {
                Text("Вопрос " + a.index + if (a.correct) "  ·  ✓ Верно" else "  ·  × Ошибка",
                    color = if (a.correct) Ink.lime else Ink.red, fontWeight = FontWeight.Bold)
                listOf(a.pair.left to a.leftCap, a.pair.right to a.rightCap).forEach { (coin, cap) ->
                    Column {
                        Text(coin.symbol + "  " + dollars(cap), color = Ink.text, fontWeight = FontWeight.Medium)
                        val selectedLabel = if (review.address == controller.address) "твой выбор" else "выбор игрока"
                        val labels = listOfNotNull(selectedLabel.takeIf { a.selected == coin.id }, "верный ответ".takeIf { a.winner == coin.id })
                        if (labels.isNotEmpty()) BodyText(labels.joinToString(" · "))
                    }
                }
            }
        }
        SourceLine(review.snapshot)
    }
    SecondaryAction("Назад", !controller.busy, controller::back)
}
