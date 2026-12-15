// 0.9.6 audit (15 Dec): rules and read costs fixed after the independent reviews. Each rule is played on the
// hosted worker's code and on the local server, like the final-round tests.
import assert from 'node:assert/strict';
import test from 'node:test';
import { openDB } from '../../server/database.mjs';
import { visit } from '../../server/auth.mjs';
import { snapshotKey, KNOWN_VOLUME } from '../../server/markets.mjs';
import * as local from '../../server/game.mjs';
import * as hosted from '../worker/game.mjs';
import { d1 } from './d1-fixture.mjs';

globalThis.__CAP_DUEL_MAINTENANCE__ = false;   // wrangler's "define" in production
const worker = (await import('../worker/index.mjs')).default;

const coins = Array.from({length:200}, (_, i) => ({id:'t'+i, symbol:'T'+i, name:'Token '+i, image:null,
  cap:Math.round(2e12 / 1.03 ** i), price:1, change24h:0, rank:i < 100 ? i + 1 : null, volume:KNOWN_VOLUME * 5,
  sol:false, tag:i % 2 ? 'DeFi' : 'Meme', chain:null}));
const cap = new Map(coins.map(c => [c.id, c.cap]));

function setup(t, api, wallets, start = '2026-12-16T10:00:00.000Z') {
  const sqlite = openDB(':memory:');
  t.after(() => sqlite.close());
  const prepared = [];
  const base = d1(sqlite);
  const db = api === hosted ? {...base, prepare(sql, ...rest) { prepared.push(sql); return base.prepare(sql, ...rest); }} : sqlite;
  const state = {now:start};
  const clock = () => state.now;
  const market = {ensure:async () => {
    const day = snapshotKey(clock());
    sqlite.prepare('INSERT OR IGNORE INTO snapshots VALUES(?,?,?)').run(day, clock(), JSON.stringify(coins));
    return sqlite.prepare('SELECT * FROM snapshots WHERE day=?').get(day);
  }};
  wallets.forEach(w => visit(sqlite, w, start));
  let requests = 0;
  const start_ = (address, body = {}, requestId = 'r' + (++requests)) => api.startGame(db, market, address, requestId, clock, body.mode, body.kind);
  const pick = (game, right) => {
    const good = cap.get(game.question.left.id) > cap.get(game.question.right.id) ? game.question.left.id : game.question.right.id;
    return right ? good : good === game.question.left.id ? game.question.right.id : game.question.left.id;
  };
  const answer = (game, address, right = true) => api.answerGame(db, game.id, address, {index:game.index, tokenId:right === null ? null : pick(game, right)}, clock());
  async function finish(game, address, marks) {
    for (const right of marks) { await answer(game, address, right); game = await api.nextQuestion(db, game.id, address, game.index, clock()); }
    return game;
  }
  const plan = (sql, ...args) => sqlite.prepare('EXPLAIN QUERY PLAN ' + sql).all(...args).map(row => row.detail).join(' | ');
  return {sqlite, db, state, clock, start:start_, answer, finish, plan, prepared, api};
}

for (const [name, api] of [['hosted', hosted], ['local', local]]) {
  test(`${name}: a Daily Duel closed without one answer is not a game played`, async t => {
    const s = setup(t, api, ['A', 'B', 'C']);
    const at = time => { s.state.now = time; };
    for (const day of ['16', '17', '18']) {
      at(`2026-12-${day}T10:00:00.000Z`);
      await s.start('A', {mode:'daily'});                                   // opened, never answered
      await s.answer(await s.start('B', {mode:'daily'}), 'B', false);       // one wrong answer, then left
      at(`2026-12-${day}T10:00:11.000Z`);
      await s.answer(await s.start('C', {mode:'daily'}), 'C', null);        // the fuse ran out on the first duel, then left
      at(`2026-12-${Number(day) + 1}T01:05:00.000Z`);
      assert.equal(await api.closeStaleDailies(s.db, s.clock()), 3);
    }
    at('2026-12-19T02:00:00.000Z');
    const [a, b, c] = await Promise.all(['A', 'B', 'C'].map(w => api.profile(s.db, w, s.clock())));
    // A never played: no game, no accuracy, no streak, no badge, an empty week.
    assert.deepEqual([a.games, a.points, a.accuracy, a.currentStreak, a.bestStreak, a.badges, a.week.filter(Boolean).length], [0, 0, null, 0, 0, [], 0]);
    // B and C played each day, however badly: three games, a three-day streak and the badges for both.
    for (const p of [b, c]) {
      assert.deepEqual([p.games, p.accuracy, p.currentStreak, p.bestStreak, p.week.filter(Boolean).length], [3, 0, 3, 3, 3]);
      assert.ok(p.badges.includes('first') && p.badges.includes('streak_3'), JSON.stringify(p.badges));
    }
    // The closed duels are still A's own history, five missed duels each, and A can play on.
    const history = await api.history(s.db, 'A', 'A', s.clock(), {offset:0, limit:10});
    assert.deepEqual(history.games.map(g => [g.status, g.answered, g.points]), [['completed', 5, 0], ['completed', 5, 0], ['completed', 5, 0]]);
    at('2026-12-19T10:00:00.000Z');
    const played = await s.finish(await s.start('A', {mode:'daily'}), 'A', [true, true, false, true, true]);
    assert.equal(played.phase, 'result');
    const after = await api.profile(s.db, 'A', s.clock());
    assert.deepEqual([after.games, after.currentStreak, after.bestStreak, after.badges.includes('first'), after.badges.includes('streak_3')], [1, 1, 1, true, false]);
  });

  test(`${name}: a Daily Duel start kept over midnight gets today's duel, and the same day's start is replayed`, async t => {
    const s = setup(t, api, ['A', 'B'], '2026-12-16T23:50:00.000Z');
    // A's start reply is lost; the phone asks again after the night with the same request. The cron closed the duel at 01:00.
    const lost = await s.start('A', {mode:'daily'}, 'kept');
    s.state.now = '2026-12-17T01:05:00.000Z';
    assert.equal(await api.closeStaleDailies(s.db, s.clock()), 1);
    s.state.now = '2026-12-17T09:00:00.000Z';
    const today = await s.start('A', {mode:'daily'}, 'kept');
    assert.notEqual(today.id, lost.id);
    assert.deepEqual([today.phase, today.index, today.status, today.startedAt], ['question', 1, 'active', '2026-12-17T09:00:00.000Z']);
    // B finished the duel; the same request on the same day shows that result, and on the next day deals the new duel.
    s.state.now = '2026-12-17T10:00:00.000Z';
    const done = await s.finish(await s.start('B', {mode:'daily'}, 'b-key'), 'B', [true, false, true, true, true]);
    const replay = await s.start('B', {mode:'daily'}, 'b-key');
    assert.deepEqual([replay.id, replay.phase], [done.id, 'result']);
    s.state.now = '2026-12-18T10:00:00.000Z';
    const next = await s.start('B', {mode:'daily'}, 'b-key');
    assert.notEqual(next.id, done.id);
    assert.deepEqual([next.phase, next.index, next.startedAt], ['question', 1, '2026-12-18T10:00:00.000Z']);
    // A Free play request tied to a finished game still replays it: only the Daily Duel belongs to a day.
    const free = await s.finish(await s.start('A', {mode:'free'}, 'free-key').then(async g => g.mode === 'free' ? g
      : (await s.finish(g, 'A', [true, true, true, true, true]), s.start('A', {mode:'free'}, 'free-key'))), 'A', [true, true, true, true, true]);
    s.state.now = '2026-12-19T10:00:00.000Z';
    assert.equal((await s.start('A', {mode:'free'}, 'free-key')).id, free.id);
  });
}

test('a start finds the open game and today\'s duel by index, never through the wallet\'s history', async t => {
  const s = setup(t, hosted, ['A']);
  await s.start('A', {mode:'daily'});
  const link = s.prepared.find(sql => sql.includes('INSERT OR IGNORE INTO game_requests') && sql.includes('UNION ALL'));
  assert.ok(link, 'the statement that ties a request to a game');
  const plan = s.plan(link.slice(link.indexOf('SELECT address,?1')), 'key', 'A', 'daily', '2026-12-16/pool-v2');
  assert.match(plan, /open_games/);
  assert.match(plan, /one_daily/);
  assert.doesNotMatch(plan, /wallet_history|SCAN games\b(?! USING)/, plan);
});

test('the cron finds stale duels among the unfinished games; the latest snapshot is read without a sort', async t => {
  const s = setup(t, hosted, ['A']);
  assert.match(s.plan(local.staleDailiesSql, ...local.staleDailiesArgs('2026-12-20T01:05:00.000Z')), /open_games/);
  for (const sql of [local.latestSnapshotSql, local.showcaseSql]) assert.doesNotMatch(s.plan(sql), /TEMP B-TREE/, sql);
  // "Latest" is the last day's snapshot, whenever each was written.
  s.sqlite.prepare('INSERT INTO snapshots VALUES(?,?,?)').run('2026-12-14/pool-v2', '2026-12-14T00:05:00.000Z', '[]');
  s.sqlite.prepare('INSERT INTO snapshots VALUES(?,?,?)').run('2026-12-15/pool-v2', '2026-12-15T00:07:00.000Z', '[]');
  s.sqlite.prepare('INSERT INTO snapshots VALUES(?,?,?)').run('2026-12-13/pool-v2', '2026-12-13T00:05:00.000Z', '[]');
  const health = await (await worker.fetch(new Request('https://cap-duel.example/health'), {DB:s.db, PUBLIC_ORIGIN:'https://cap-duel.example'}, {waitUntil() {}})).json();
  assert.deepEqual([health.snapshotDay, health.snapshotAt], ['2026-12-15', '2026-12-15T00:07:00.000Z']);
});

test('a board period that is not one of ours is refused, whatever JavaScript makes of its name', () => {
  for (const name of ['constructor', '__proto__', 'toString', 'hasOwnProperty', 'nope', '', undefined, null, 7]) {
    assert.throws(() => local.period(name, '2026-12-16T10:00:00.000Z'), error => error.status === 400 && error.code === 'invalid_period', String(name));
  }
  for (const name of ['day', 'yesterday', 'week', 'all', 'meme-all', 'endless-all', 'endless-week']) assert.ok(local.period(name, '2026-12-16T10:00:00.000Z').sql);
});

test('a podium is judged on the latest closed duels and kept once seen', async t => {
  const s = setup(t, hosted, ['A', 'B', 'C', 'D']);
  const day = async (date, marks) => {
    s.state.now = `2026-12-${date}T10:00:00.000Z`;
    for (const [wallet, right] of Object.entries(marks)) await s.finish(await s.start(wallet, {mode:'daily'}), wallet, right);
  };
  const all = [true, true, true, true, true], none = [false, false, false, false, false];
  await day('16', {A:all, B:all, C:all});                       // three players: A stands on the podium of the 16th
  s.state.now = '2026-12-17T02:00:00.000Z';                      // the day is closed
  assert.ok((await hosted.profile(s.db, 'A', s.clock())).badges.includes('podium'));
  // A week of duels that place A nowhere (no right answer): the place of the 16th is long out of the latest three.
  for (const date of ['17', '18', '19', '20', '21']) await day(date, {A:none, B:all, C:all, D:all});
  s.state.now = '2026-12-22T02:00:00.000Z';
  assert.ok((await hosted.profile(s.db, 'A', s.clock())).badges.includes('podium'), 'a badge once held stays');
  // D never opened the app between duels, and each finished duel still judged the one before it.
  assert.ok((await hosted.profile(s.db, 'D', s.clock())).badges.includes('podium'));
});

// The All time, Endless and Meme only boards are rows of week_points kept by triggers (0016). Whatever happens
// to the games, each board read from those rows is the board worked out from the games themselves.
for (const [name, api] of [['hosted', hosted], ['local', local]]) {
  test(`${name}: the kept boards are the boards worked out from the games, after play and after changes by hand`, async t => {
    const wallets = ['A', 'B', 'C', 'D', 'E'];
    const s = setup(t, api, wallets, '2026-12-13T10:00:00.000Z');
    s.sqlite.prepare("UPDATE profiles SET genesis=1 WHERE address IN ('B','D')").run();
    const page = {offset:0, limit:25};
    const boards = ['all', 'endless-all', 'meme-all'];
    async function fromGames(board, viewer, genesisOnly) {
      const {sql, standing, count, start} = local.period(board, s.clock(), genesisOnly, true);
      const rows = s.sqlite.prepare(local.boardSql(sql)).all(start, page.limit, page.offset, Date.parse(s.clock()));
      const own = s.sqlite.prepare(standing).get(start, start, viewer, Date.parse(s.clock()));
      return {rows:rows.map(r => [r.address, r.rank, r.points, r.correct, r.games]), own:own ? [own.rank, own.points, own.correct, own.games] : [null, 0, 0, 0],
        total:s.sqlite.prepare(count).get(start).n};
    }
    async function kept(board, viewer, genesisOnly) {
      const b = await api.leaderboard(s.db, viewer, board, s.clock(), page, genesisOnly);
      return {rows:b.rows.map(r => [r.address, r.rank, r.points, r.correct, r.games]), own:[b.own.rank, b.own.points, b.own.correct, b.own.games], total:b.total};
    }
    let checks = 0;
    async function same(label) {
      for (const board of boards) for (const genesisOnly of [false, true]) for (const viewer of wallets) {
        assert.deepEqual(await kept(board, viewer, genesisOnly), await fromGames(board, viewer, genesisOnly), `${label}: ${board}${genesisOnly ? ' (Genesis)' : ''} seen by ${viewer}`);
        checks++;
      }
    }
    await same('empty');
    // A seeded mix of every kind of game over the days around 14 Dec, when the points boards became Daily-only.
    let seed = 20261215;
    const random = () => (seed = (seed * 1103515245 + 12345) % 2147483648) / 2147483648;
    const marks = n => Array.from({length:n}, () => random() < 0.7);
    for (const day of ['13', '14', '15', '16']) {
      for (let turn = 0; turn < 14; turn++) {
        const wallet = wallets[Math.floor(random() * wallets.length)];
        s.state.now = `2026-12-${day}T${String(10 + turn).padStart(2, '0')}:00:00.000Z`;
        const [mode, kind] = [['daily', 'classic'], ['free', 'classic'], ['free', 'meme'], ['free', 'endless']][Math.floor(random() * 4)];
        let game = await s.start(wallet, {mode, kind});
        if (game.phase === 'result') continue;                       // today's Daily Duel is already played
        if (random() < 0.15) { await s.answer(game, wallet, true); game = null; }      // left open: the next start resumes it
        else if (game.kind === 'endless' || kind === 'endless') {
          for (let i = 0; game.phase !== 'result' && i < 12; i++) game = (await s.finish(game, wallet, [random() < 0.75]));
          if (game.phase !== 'result') game = await s.finish(game, wallet, [false]);
        } else game = await s.finish(game, wallet, marks(5 - (game.index - 1)));
      }
      await same('after ' + day + ' Dec');
    }
    // Close what was left open (the cron), then touch finished games by hand, as a correction or a clean-up would.
    s.state.now = '2026-12-18T01:05:00.000Z';
    await api.closeStaleDailies(s.db, s.clock());
    await same('after the cron');
    const pick = where => s.sqlite.prepare(`SELECT id, address FROM games WHERE finished IS NOT NULL AND ${where} ORDER BY id LIMIT 1`).get();
    const by = async (label, text) => { s.sqlite.prepare(text).run(); await same(label); };
    const daily = pick("mode='daily'"), endless = pick("kind='endless'"), meme = pick("kind='meme'"), old = pick("mode='free' AND kind='classic' AND finished<'2026-12-14'");
    assert.ok(daily && endless && meme && old, 'the mix has every kind of game');
    await by('points corrected', `UPDATE games SET points=points+50, score=min(5,score+1) WHERE id='${daily.id}'`);
    await by('an Endless run raised', `UPDATE games SET score=score+40 WHERE id='${endless.id}'`);
    await by('and lowered again', `UPDATE games SET score=max(0,score-45) WHERE id='${endless.id}'`);
    await by('a Meme only game lowered', `UPDATE games SET points=0 WHERE id='${meme.id}'`);
    await by('a game moved to another wallet', `UPDATE games SET address='E' WHERE id='${old.id}'`);
    await by('a game reopened', `UPDATE games SET finished=NULL, phase='reveal' WHERE id='${meme.id}' AND NOT EXISTS (SELECT 1 FROM games WHERE address='${meme.address}' AND finished IS NULL)`);
    await by('a kind changed', `UPDATE games SET kind='classic' WHERE id='${endless.id}'`);
    s.sqlite.prepare("DELETE FROM game_requests WHERE address='B'").run();
    s.sqlite.prepare("DELETE FROM duel_challenges WHERE address='B'").run();
    await by('a wallet removed', "DELETE FROM games WHERE address='B'");
    assert.equal(s.sqlite.prepare("SELECT COUNT(*) AS n FROM week_points WHERE address='B'").get().n, 0);
    await by('a finished game inserted', `INSERT INTO games (id,address,day,started,finished,position,phase,pairs,answers,score,mode,points,kind)
      VALUES('ins','B','2026-12-13/pool-v2','2026-12-13T09:00:00.000Z','2026-12-13T09:05:00.000Z',5,'result','[]','[]',4,'free',555,'meme')`);
    assert.ok(checks > 400);
  });
}

test('the worker sets "finished" once a game: an answer or a next that does not end it leaves the column alone', async t => {
  const s = setup(t, hosted, ['A']);
  let game = await s.start('A', {mode:'daily'});
  s.prepared.length = 0;
  game = await s.finish(game, 'A', [true, false, true, true]);
  const updates = () => s.prepared.filter(sql => /^UPDATE games SET/.test(sql.trim()));
  assert.equal(updates().length, 8);
  assert.ok(updates().every(sql => !/finished\s*=/.test(sql.split('WHERE')[0])), 'no update of the first four duels names finished');
  s.prepared.length = 0;
  await s.answer(game, 'A', true);
  assert.deepEqual(updates().map(sql => /finished\s*=/.test(sql.split('WHERE')[0])), [true]);
  s.prepared.length = 0;
  const result = await hosted.nextQuestion(s.db, game.id, 'A', 5, s.clock());
  assert.deepEqual([result.phase, result.status, updates().some(sql => /finished\s*=/.test(sql.split('WHERE')[0]))], ['result', 'completed', false]);
  assert.equal(s.sqlite.prepare("SELECT points FROM week_points WHERE week='all' AND address='A'").get().points, result.points);
});

// ---- Limits (security review) ----
import { nicknameAllowed } from '../../server/util.mjs';
import { inviteFriend, INVITES_PER_DAY } from '../worker/challenges.mjs';
import { shareGame, sharePage, tidyCards, CARDS_A_DAY, CARD_DAYS, CARD_REPLACE_MS } from '../worker/shares.mjs';
import { limitedLookup, spend, tidyLimits, LOOKUPS_A_DAY } from '../worker/limits.mjs';

test('a name that reads as the game, its maker or staff is refused however its letters are swapped', () => {
  for (const name of ['CapDueI', 'CapDue1', 'Cap-Due1', 'capdueI_', 'SoIanaMobiIe', 'C0inGeck0', 'dAppSt0re', '0xCooper', 'Admin1', 'xX_admin_Xx', 'Support_Team',
    '0fficial', 'OfficiaI', 'Moderator7', 'nuII', 'Mod', 'TEAM', 'SoIana', 'Y0u']) assert.equal(nicknameAllowed(name), false, name);
  for (const name of ['Modest', 'DevDan', 'Seeker42', 'Solana_fan', 'teamwork', 'Lilly', 'Bill_1', 'alice', 'Milo', 'hello1', 'Cooperative', 'il', 'QaBob'])
    assert.equal(nicknameAllowed(name), true, name);
});

test('ten challenges a day by name, also when a batch of them is sent at once', async t => {
  const s = setup(t, hosted, ['A']);
  const friends = Array.from({length:INVITES_PER_DAY + 4}, (_, i) => 'friend-' + i);
  friends.forEach(w => visit(s.sqlite, w, s.clock()));
  const game = await s.finish(await s.start('A', {mode:'free'}), 'A', [true, true, true, true, true]);
  const sent = await Promise.allSettled(friends.map(w => inviteFriend(s.db, game.id, 'A', {toAddress:w}, s.clock(), 'https://cap-duel.example', null, async () => null)));
  assert.equal(sent.filter(r => r.status === 'fulfilled').length, INVITES_PER_DAY);
  assert.ok(sent.filter(r => r.status === 'rejected').every(r => r.reason.status === 429 && r.reason.code === 'invite_limit'));
  assert.equal(s.sqlite.prepare("SELECT COUNT(*) AS n FROM challenge_invites WHERE from_address='A'").get().n, INVITES_PER_DAY);
  // A friend who already has this challenge gets the same answer again, limit or not.
  const first = sent.findIndex(r => r.status === 'fulfilled');
  assert.equal((await inviteFriend(s.db, game.id, 'A', {toAddress:friends[first]}, s.clock(), 'https://cap-duel.example', null, async () => null)).friend.address, friends[first]);
});

// The smallest file the server takes for a share picture: a JPEG laid out as an encoder writes it, 1200x630.
const jpeg = (tint = 0, size = 4000) => {
  const b = new Uint8Array(size);
  b.set([0xFF,0xD8, 0xFF,0xE0,0x00,0x10,0x4A,0x46,0x49,0x46,0x00,0x01,0x01,0x00,0x00,0x01,0x00,0x01,0x00,0x00,
    0xFF,0xDB,0x00,0x43,0x00, ...new Array(64).fill(1),
    0xFF,0xC0,0x00,0x11,0x08, 630 >> 8, 630 & 255, 1200 >> 8, 1200 & 255, 0x03,0x01,0x22,0x00,0x02,0x11,0x01,0x03,0x11,0x01,
    0xFF,0xDA,0x00,0x0C,0x03,0x01,0x00,0x02,0x11,0x03,0x11,0x00,0x3F,0x00]);
  b[size - 3] = tint;
  b.set([0xFF,0xD9], size - 2);
  return Buffer.from(b).toString('base64');
};

test('share pictures have a budget for everyone together; over it a share still gets its link', async t => {
  const s = setup(t, hosted, ['A', 'B']);
  const origin = 'https://cap-duel.example';
  const cards = () => s.sqlite.prepare('SELECT game_id FROM share_cards ORDER BY created, game_id').all().map(r => r.game_id);
  const used = () => s.sqlite.prepare("SELECT used FROM daily_limits WHERE day='2026-12-16' AND name='cards'").get()?.used ?? 0;
  const first = await s.finish(await s.start('A', {mode:'daily'}), 'A', [true, true, true, true, true]);
  await shareGame(s.db, first.id, 'A', {card:jpeg(1)}, s.clock(), origin);
  assert.deepEqual([cards(), used()], [[first.id], 1]);
  // The same game's picture sent again (a second tap on Share) is not a new picture.
  await shareGame(s.db, first.id, 'A', {card:jpeg(2)}, s.clock(), origin);
  assert.deepEqual([cards(), used()], [[first.id], 1]);
  // The day's budget is spent: B's share gets its link and its page, without a picture of its own.
  s.sqlite.prepare("UPDATE daily_limits SET used=? WHERE name='cards'").run(CARDS_A_DAY);
  const second = await s.finish(await s.start('B', {mode:'daily'}), 'B', [true, false, true, true, true]);
  const link = await shareGame(s.db, second.id, 'B', {card:jpeg(3)}, s.clock(), origin);
  assert.match(link.url, /\/s\/[A-Z0-9]{6}$/);
  assert.deepEqual(cards(), [first.id]);
  const page = await sharePage(s.db, link.code, s.clock(), '0.9.6', origin);
  assert.equal(page.status, 200);
  assert.match(page.html, /og\.jpg/);
  assert.doesNotMatch(page.html, /card\.jpg/);
  // A's picture can still be replaced within its ten minutes, and the next UTC day has a budget again.
  s.state.now = new Date(Date.parse('2026-12-16T10:00:00.000Z') + CARD_REPLACE_MS - 1000).toISOString();
  await shareGame(s.db, first.id, 'A', {card:jpeg(4)}, s.clock(), origin);
  assert.equal(new Uint8Array(s.sqlite.prepare('SELECT image FROM share_cards WHERE game_id=?').get(first.id).image).at(-3), 4);
  s.state.now = '2026-12-17T00:00:05.000Z';
  await shareGame(s.db, second.id, 'B', {card:jpeg(5)}, s.clock(), origin);
  assert.deepEqual(cards(), [first.id, second.id]);
  // The cron keeps the newest pictures of the last thirty days.
  const third = await s.finish(await s.start('A', {mode:'daily'}), 'A', [true, true, true, true, true]);
  await shareGame(s.db, third.id, 'A', {card:jpeg(6)}, '2026-12-17T10:00:00.000Z', origin);
  await tidyCards(s.db, '2026-12-17T12:00:00.000Z', 2);
  assert.deepEqual(cards(), [second.id, third.id]);
  await tidyCards(s.db, new Date(Date.parse('2026-12-17T00:00:06.000Z') + CARD_DAYS * 86_400_000).toISOString());
  assert.deepEqual(cards(), [third.id]);
});

test('a wallet has forty name look-ups a day; the counters of earlier days are dropped', async t => {
  const s = setup(t, hosted, ['A', 'B']);
  const asked = [];
  const lookup = (address, now = s.clock()) => limitedLookup(s.db, address, now, async name => { asked.push(name); return null; });
  for (let i = 0; i < LOOKUPS_A_DAY; i++) await lookup('A')('friend.skr', null);
  await assert.rejects(lookup('A')('friend.skr', null), error => error.status === 429 && error.code === 'lookup_limit');
  assert.equal(asked.length, LOOKUPS_A_DAY, 'the node is not asked once the limit is reached');
  await lookup('B')('friend.skr', null);                                      // another wallet has its own
  await lookup('A', '2026-12-17T00:00:01.000Z')('friend.skr', null);          // and tomorrow is a new day
  assert.equal(await spend(s.db, 'anything', '2026-12-17T00:00:01.000Z', 1), true);
  assert.equal(await spend(s.db, 'anything', '2026-12-17T00:00:02.000Z', 1), false);
  await tidyLimits(s.db, '2026-12-17T00:05:00.000Z');
  assert.deepEqual(s.sqlite.prepare('SELECT DISTINCT day FROM daily_limits').all().map(r => r.day), ['2026-12-17']);
});

test('the daily cron tidies up: start requests of games long finished, old counters, old pictures', async t => {
  const s = setup(t, hosted, ['A', 'B'], '2026-12-16T10:00:00.000Z');
  const old = await s.finish(await s.start('A', {mode:'free'}, 'old-key'), 'A', [true, true, true, true, true]);
  s.state.now = '2026-12-18T09:00:00.000Z';
  const recent = await s.finish(await s.start('A', {mode:'free'}, 'recent-key'), 'A', [true, true, true, true, true]);
  const open = await s.start('B', {mode:'free'}, 'open-key');
  s.sqlite.prepare("INSERT INTO daily_limits VALUES('2026-12-17','lookup:A',3)").run();
  // The day has its snapshot, so the cron's own market work has nothing to fetch.
  s.sqlite.prepare('INSERT OR IGNORE INTO snapshots VALUES(?,?,?)').run('2026-12-19/pool-v2', '2026-12-19T00:01:00.000Z', JSON.stringify(coins));
  t.mock.method(globalThis, 'fetch', async () => { throw new Error('the cron asked the network'); });
  t.mock.method(console, 'log', () => {});
  t.mock.method(console, 'warn', () => {});
  t.mock.timers.enable({apis:['Date'], now:Date.parse('2026-12-19T00:05:02.000Z')});
  const background = [];
  await worker.scheduled({cron:'5 0 * * *'}, {DB:s.db}, {waitUntil:work => background.push(work)});
  await Promise.all(background);
  assert.deepEqual(s.sqlite.prepare('SELECT request_key FROM game_requests ORDER BY request_key').all().map(r => r.request_key), ['open-key', 'recent-key']);
  assert.equal(s.sqlite.prepare('SELECT COUNT(*) AS n FROM daily_limits').get().n, 0);
  assert.ok(old.id && recent.id && open.id);
});
