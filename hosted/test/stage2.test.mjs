// Stage 2: combos, Meme only, Endless, challenges, badges and the Genesis board filter.
import assert from 'node:assert/strict';
import test from 'node:test';
import { openDB } from '../../server/database.mjs';
import { visit } from '../../server/auth.mjs';
import * as local from '../../server/game.mjs';
import * as hosted from '../worker/game.mjs';
import { challengePage, challengeView, createChallenge, myChallenges } from '../worker/challenges.mjs';
import { d1 } from './d1-fixture.mjs';

const json = value => JSON.parse(JSON.stringify(value));
const same = (a,b) => assert.deepEqual(json(a),json(b));
const origin = 'https://cap-duel.example';

function setup(t, start = '2026-12-12T10:00:00.000Z') {
  const sqlite = openDB(':memory:');
  t.after(() => sqlite.close());
  const db = d1(sqlite);
  const state = {now:start};
  const clock = () => state.now;
  // 60 tokens 10% apart; every other one is a meme.
  const coins = Array.from({length:60}, (_, i) => ({id:'t'+i, symbol:'T'+i, name:'Token '+i, image:null,
    cap:Math.round(1_000_000 * 1.1 ** i), tag:i % 2 ? 'DeFi' : 'Meme', chain:null}));
  const cap = new Map(coins.map(c => [c.id, c.cap]));
  const day = start.slice(0,10) + '/pool-v2';
  sqlite.prepare('INSERT INTO snapshots VALUES(?,?,?)').run(day, start, JSON.stringify(coins));
  const market = {ensure:async () => ({day, taken:start, coins:JSON.stringify(coins)})};
  const wallets = ['wallet-A','wallet-B','wallet-C','wallet-D'];
  wallets.forEach(w => visit(sqlite, w, start));
  sqlite.prepare('INSERT INTO player_names VALUES(?,?,NULL,NULL)').run('wallet-A','PlayerA');
  let requests = 0;
  const start_ = (address, body = {}) => hosted.startGame(db, market, address, 'r' + (++requests), clock, body.mode, body.kind, body.challenge);
  // Answers the current question right (or wrong) and moves on.
  async function play(game, address, right = true) {
    const {left, right: other} = game.question;
    const bigger = cap.get(left.id) > cap.get(other.id) ? left.id : other.id;
    const tokenId = right ? bigger : (bigger === left.id ? other.id : left.id);
    const answered = await hosted.answerGame(db, game.id, address, {index:game.index, tokenId}, clock());
    return hosted.nextQuestion(db, game.id, address, game.index, clock());
  }
  async function finish(game, address, marks) {
    for (const right of marks) game = await play(game, address, right);
    return game;
  }
  return {sqlite, db, state, clock, coins, cap, market, start:start_, play, finish};
}

test('combo: x1.5 on the third and fourth right answer in a row, x2 on the fifth; a miss resets the run', async t => {
  const s = setup(t);
  let g = await s.start('wallet-A');
  assert.equal(g.combo, true);
  g = await s.finish(g, 'wallet-A', [true, true, true, false, true]);
  assert.deepEqual(g.answers.map(a => a.multiplier), [1, 1, 1.5, 1, 1]);
  assert.deepEqual(g.answers.map(a => a.points), [150, 150, 225, 0, 150]);
  assert.equal(g.points, 675);
  same(g, local.getGame(s.sqlite, g.id, 'wallet-A', s.clock()));
  const perfect = await s.finish(await s.start('wallet-A'), 'wallet-A', [true, true, true, true, true]);
  assert.equal(perfect.points, 150 + 150 + 225 + 225 + 300);
  assert.ok(perfect.badges.includes('on_fire'));
});

test('Daily Duels score combos only from the switch-over day', async t => {
  const before = setup(t, '2026-12-10T10:00:00.000Z');
  const old = await before.finish(await before.start('wallet-A', {mode:'daily'}), 'wallet-A', [true, true, true, true, true]);
  assert.equal(old.combo, false);
  assert.equal(old.points, 750);
  const after = setup(t, '2026-12-11T00:10:00.000Z');
  const fresh = await after.finish(await after.start('wallet-A', {mode:'daily'}), 'wallet-A', [true, true, true, true, true]);
  assert.equal(fresh.combo, true);
  assert.equal(fresh.points, 1050);
  await assert.rejects(after.start('wallet-B', {mode:'daily', kind:'meme'}), e => e.code === 'invalid_kind');
});

test('Meme only deals five pairs of meme tokens', async t => {
  const s = setup(t);
  const g = await s.start('wallet-A', {kind:'meme'});
  assert.equal(g.kind, 'meme');
  const pairs = JSON.parse(s.sqlite.prepare('SELECT pairs FROM games WHERE id=?').get(g.id).pairs);
  assert.equal(pairs.length, 5);
  for (const id of pairs.flat()) assert.equal(s.coins.find(c => c.id === id).tag, 'Meme');
  await assert.rejects(s.start('wallet-B', {kind:'turbo'}), e => e.code === 'invalid_kind');
});

test('Endless runs past five rounds until the first miss and ranks on its own board', async t => {
  const s = setup(t);
  let g = await s.start('wallet-A', {kind:'endless'});
  assert.equal(g.rounds, null);
  assert.equal(g.combo, false);
  for (let i = 0; i < 12; i++) g = await s.play(g, 'wallet-A', true);
  assert.equal(g.index, 13);
  assert.equal(g.phase, 'question');
  assert.equal(g.score, 12);
  const pairs = JSON.parse(s.sqlite.prepare('SELECT pairs FROM games WHERE id=?').get(g.id).pairs);
  assert.equal(new Set(pairs.flat()).size, pairs.length * 2);
  same(g, local.getGame(s.sqlite, g.id, 'wallet-A', s.clock()));
  g = await s.play(g, 'wallet-A', false);
  assert.equal(g.phase, 'result');
  assert.equal(g.status, 'completed');
  assert.equal(g.score, 12);
  assert.ok(g.badges.includes('endless_10'));
  const page = {offset:0, limit:25};
  const board = await hosted.leaderboard(s.db, 'wallet-A', 'endless-all', s.clock(), page);
  assert.equal(board.rows[0].points, 12);
  same(board, local.leaderboard(s.sqlite, 'wallet-A', 'endless-all', s.clock(), page));
  assert.equal((await hosted.leaderboard(s.db, 'wallet-A', 'week', s.clock(), page)).rows.length, 0);
  const me = await hosted.profile(s.db, 'wallet-A', s.clock());
  assert.equal(me.games, 0);
  assert.equal(me.bestEndless, 12);
  await assert.rejects(createChallenge(s.db, g.id, 'wallet-A', s.clock(), origin), e => e.code === 'not_challengeable');
});

test('challenge: a friend replays the same pairs, both see both scores, one try per friend', async t => {
  const s = setup(t);
  const mine = await s.finish(await s.start('wallet-A'), 'wallet-A', [true, true, false, true, false]);
  const link = await createChallenge(s.db, mine.id, 'wallet-A', s.clock(), origin);
  assert.match(link.code, /^[A-HJ-NP-Z2-9]{6}$/);
  assert.equal(link.url, origin + '/c/' + link.code);
  same(await createChallenge(s.db, mine.id, 'wallet-A', s.clock(), origin), link);
  assert.equal((await hosted.getGame(s.db, mine.id, 'wallet-A', s.clock())).challengeCode, link.code);

  const seen = await challengeView(s.db, link.code.toLowerCase(), 'wallet-B', s.clock(), origin);
  assert.equal(seen.own, false);
  assert.equal(seen.played, null);
  assert.deepEqual([seen.creator.displayName, seen.creator.score, seen.creator.points], ['PlayerA', 3, mine.points]);
  await assert.rejects(s.start('wallet-A', {challenge:link.code}), e => e.code === 'own_challenge');

  let theirs = await s.start('wallet-B', {challenge:link.code});
  assert.deepEqual(theirs.challenge.rival, {address:'wallet-A', displayName:'PlayerA', score:3, points:mine.points});
  const pairsOf = id => s.sqlite.prepare('SELECT pairs FROM games WHERE id=?').get(id).pairs;
  assert.equal(pairsOf(theirs.id), pairsOf(mine.id));
  theirs = await s.finish(theirs, 'wallet-B', [true, true, true, true, true]);
  assert.equal(theirs.challenge.rival.score, 3);
  assert.ok(theirs.badges.includes('rival'));
  same(theirs, local.getGame(s.sqlite, theirs.id, 'wallet-B', s.clock()));
  await assert.rejects(s.start('wallet-B', {challenge:link.code}), e => e.code === 'challenge_played');

  const sent = await myChallenges(s.db, 'wallet-A', s.clock(), origin);
  assert.equal(sent.challenges.length, 1);
  assert.deepEqual(sent.challenges[0].plays.map(p => [p.address, p.score]), [['wallet-B', 5]]);
  const after = await challengeView(s.db, link.code, 'wallet-B', s.clock(), origin);
  assert.equal(after.played.status, 'completed');
  assert.equal(after.plays.length, 1);

  const page = await challengePage(s.db, link.code, s.clock(), '0.8.0');
  assert.equal(page.status, 200);
  assert.match(page.html, /@PlayerA scored 3\/5/);
  assert.match(page.html, /intent:\/\/c\//);
  assert.equal((await challengePage(s.db, 'NOPE00', s.clock(), '0.8.0')).status, 404);

  s.state.now = '2026-12-19T10:00:01.000Z';
  await assert.rejects(s.start('wallet-C', {challenge:link.code}), e => e.code === 'challenge_expired');
  assert.match((await challengePage(s.db, link.code, s.clock(), '0.8.0')).html, /expired/);
  await assert.rejects(s.start('wallet-C', {challenge:'BAD'}), e => e.code === 'invalid_challenge_code');
  const other = setup(t);
  const daily = await other.finish(await other.start('wallet-A', {mode:'daily'}), 'wallet-A', [true, true, true, true, true]);
  await assert.rejects(createChallenge(other.db, daily.id, 'wallet-A', other.clock(), origin), e => e.code === 'not_challengeable');
});

test('badges come from the games: first, perfect, quick draw, meme lord, streaks, podium and Genesis', async t => {
  const s = setup(t);
  assert.deepEqual((await hosted.profile(s.db, 'wallet-A', s.clock())).badges, []);
  for (let i = 0; i < 4; i++) await s.finish(await s.start('wallet-A', {kind:'meme'}), 'wallet-A', [true, true, true, true, true]);
  s.sqlite.prepare('UPDATE profiles SET genesis=1 WHERE address=?').run('wallet-A');
  // Three earlier Daily Duels in a row, with three players on the last one.
  const days = ['2026-12-09', '2026-12-10', '2026-12-11'];
  for (const [i, day] of days.entries()) {
    s.sqlite.prepare('INSERT OR IGNORE INTO snapshots VALUES(?,?,?)').run(day + '/pool-v2', day + 'T00:05:00.000Z', '[]');
    for (const [j, address] of ['wallet-A', 'wallet-B', 'wallet-C'].entries()) {
      if (j && i < 2) continue;
      s.sqlite.prepare(`INSERT INTO games (id,address,day,started,finished,position,phase,pairs,answers,score,mode,points,kind)
        VALUES(?,?,?,?,?,5,'result','[]','[]',?,'daily',?,'classic')`).run(`d${i}${j}`, address, day + '/pool-v2', day + 'T08:00:00.000Z',
        day + 'T08:01:00.000Z', 5 - j, 700 - j * 100);
    }
  }
  const me = await hosted.profile(s.db, 'wallet-A', s.clock());
  assert.deepEqual(me.badges, ['first', 'perfect', 'on_fire', 'streak_3', 'podium', 'meme_lord', 'quick_draw', 'genesis']);
  same(me, local.profile(s.sqlite, 'wallet-A', s.clock()));
  assert.ok(!(await hosted.profile(s.db, 'wallet-D', s.clock())).badges.includes('first'));
  assert.equal(local.longestDailyRun(['2026-12-01/x', '2026-12-02/x', '2026-12-04/x', '2026-12-05/x', '2026-12-06/x']), 3);

  const page = {offset:0, limit:25};
  const genesis = await hosted.leaderboard(s.db, 'wallet-B', 'all', s.clock(), page, true);
  assert.deepEqual(genesis.rows.map(r => r.address), ['wallet-A']);
  assert.equal(genesis.total, 1);
  assert.equal(genesis.own.rank, null);
  same(genesis, local.leaderboard(s.sqlite, 'wallet-B', 'all', s.clock(), page, true));
  assert.equal((await hosted.leaderboard(s.db, 'wallet-B', 'all', s.clock(), page)).rows.length, 3);
});
