// Stage 2: combos, Meme only, Endless, challenges, badges and the Genesis board filter.
import assert from 'node:assert/strict';
import test from 'node:test';
import { openDB } from '../../server/database.mjs';
import { visit } from '../../server/auth.mjs';
import * as local from '../../server/game.mjs';
import * as hosted from '../worker/game.mjs';
import { challengePage, challengeView, createChallenge, declineChallenge, friendFor, inbox, inviteFriend, myChallenges, INVITES_PER_DAY } from '../worker/challenges.mjs';
import { updateName } from '../worker/identity.mjs';
import { enrich, setAvatar } from '../worker/avatars.mjs';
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

test('Meme only ranks on its own all-time board by best game and still counts on the points boards', async t => {
  const s = setup(t);
  const low = await s.finish(await s.start('wallet-A', {kind:'meme'}), 'wallet-A', [true, true, false, false, false]);
  const high = await s.finish(await s.start('wallet-A', {kind:'meme'}), 'wallet-A', [true, true, true, true, true]);
  const other = await s.finish(await s.start('wallet-B', {kind:'meme'}), 'wallet-B', [true, true, true, false, false]);
  const classic = await s.finish(await s.start('wallet-C'), 'wallet-C', [true, true, true, true, true]);
  await s.start('wallet-D', {kind:'meme'});
  assert.deepEqual([low.points, high.points, other.points, classic.points], [300, 1050, 525, 1050]);
  const page = {offset:0, limit:25};
  const memes = await hosted.leaderboard(s.db, 'wallet-C', 'meme-all', s.clock(), page);
  assert.deepEqual(memes.rows.map(r => [r.address, r.points, r.games, r.rank]), [['wallet-A', 1050, 2, 1], ['wallet-B', 525, 1, 2]]);
  assert.equal(memes.total, 2);
  assert.equal(memes.own.rank, null);
  assert.equal(memes.own.points, 0);
  same(memes, local.leaderboard(s.sqlite, 'wallet-C', 'meme-all', s.clock(), page));
  const all = await hosted.leaderboard(s.db, 'wallet-A', 'all', s.clock(), page);
  assert.deepEqual(all.rows.map(r => [r.address, r.points]), [['wallet-A', 1350], ['wallet-C', 1050], ['wallet-B', 525]]);
  assert.equal((await hosted.leaderboard(s.db, 'wallet-A', 'endless-all', s.clock(), page)).rows.length, 0);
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
  assert.deepEqual(me.badges, ['first', 'perfect', 'on_fire', 'streak_3', 'podium', 'meme_lord', 'quick_draw', 'genesis',
    'regular', 'club_1k', 'hat_trick', 'on_target', 'photo_finish', 'long_tail', 'meme_fan']);
  same(me, local.profile(s.sqlite, 'wallet-A', s.clock()));
  assert.ok(!(await hosted.profile(s.db, 'wallet-D', s.clock())).badges.includes('first'));
  assert.equal(local.longestDailyRun(['2026-12-01/x', '2026-12-02/x', '2026-12-04/x', '2026-12-05/x', '2026-12-06/x']), 3);

  const page = {offset:0, limit:25};
  const genesis = await hosted.leaderboard(s.db, 'wallet-B', 'all', s.clock(), page, true);
  assert.deepEqual(genesis.rows.map(r => r.address), ['wallet-A']);
  assert.equal(genesis.total, 1);
  assert.equal(genesis.own.rank, null);
  same(genesis, local.leaderboard(s.sqlite, 'wallet-B', 'all', s.clock(), page, true));
  const all = await hosted.leaderboard(s.db, 'wallet-B', 'all', s.clock(), page);
  assert.equal(all.rows.length, 3);
  // Rows carry each player's badges: saved with the profile, worked out on the spot when never saved.
  assert.deepEqual(all.rows.find(r => r.address === 'wallet-A').badges, me.badges);
  assert.deepEqual(all.rows.find(r => r.address === 'wallet-C').badges, ['first', 'podium']);
  assert.equal(s.sqlite.prepare('SELECT badges FROM profiles WHERE address=?').get('wallet-C').badges, '["first","podium"]');
  same(all, local.leaderboard(s.sqlite, 'wallet-B', 'all', s.clock(), page));
});

// 0.9: the Seeker ID name and challenges sent by .skr name.
const skrOwners = {'gabanna.skr':'wallet-B', 'keepcalm.skr':'wallet-C', 'cooper.skr':'wallet-A', 'cooper2.skr':'wallet-A',
  'stranger.skr':'wallet-Z'};
const resolver = calls => async name => { calls?.push(name); return skrOwners[name] ? {owner:skrOwners[name], expiresAt:null} : null; };

test('a verified .skr is the player\'s Seeker ID: it can hide behind a nickname and come back, never swap for another .skr', async t => {
  const s = setup(t);
  const name = (address, value) => updateName(s.db, address, value, s.clock(), null, resolver());
  const label = address => s.sqlite.prepare('SELECT label FROM player_names WHERE address=?').get(address)?.label ?? null;
  const seekerId = address => s.sqlite.prepare('SELECT seeker_id FROM profiles WHERE address=?').get(address)?.seeker_id ?? null;
  const own = async address => hosted.ownProfile(s.db, address, s.clock());
  await name('wallet-A', 'PlayerA2');
  assert.equal(label('wallet-A'), 'PlayerA2');
  assert.equal((await own('wallet-A')).skrHidden, false);
  await name('wallet-A', '  Cooper.SKR ');
  assert.equal(label('wallet-A'), 'cooper.skr');
  assert.equal(seekerId('wallet-A'), 'cooper.skr');
  assert.equal((await own('wallet-A')).skrHidden, false);
  // Privacy (0.9.1): the Seeker ID hides behind a nickname or the wallet address, and the profile says so.
  await name('wallet-A', 'Coop');
  assert.equal(label('wallet-A'), 'Coop');
  assert.equal(seekerId('wallet-A'), 'cooper.skr');
  assert.equal((await own('wallet-A')).skrHidden, true);
  assert.equal((await own('wallet-A')).displayName, 'Coop');
  assert.equal((await hosted.profile(s.db, 'wallet-A', s.clock())).skrHidden, undefined);
  await name('wallet-A', '');
  assert.equal(label('wallet-A'), null);
  assert.equal((await own('wallet-A')).skrHidden, true);
  // No other .skr while the wallet still owns its Seeker ID, not even one it also owns.
  await assert.rejects(name('wallet-A', 'cooper2.skr'), e => e.status === 409 && e.code === 'skr_locked' && /cooper\.skr/.test(e.message));
  await assert.rejects(name('wallet-A', 'gabanna.skr'), e => e.code === 'skr_locked');
  // Switching back is always allowed and re-checked on mainnet.
  await name('wallet-A', 'COOPER.skr');
  assert.equal(label('wallet-A'), 'cooper.skr');
  assert.equal((await own('wallet-A')).skrHidden, false);
  // A player without a Seeker ID can't claim someone else's .skr.
  await assert.rejects(name('wallet-D', 'gabanna.skr'), e => e.status === 422 && e.code === 'skr_not_owned');
  // Once the wallet no longer owns its Seeker ID, it may verify the .skr it owns now.
  delete skrOwners['cooper.skr'];
  try {
    await name('wallet-A', 'cooper2.skr');
    assert.equal(seekerId('wallet-A'), 'cooper2.skr');
  } finally { skrOwners['cooper.skr'] = 'wallet-A'; }
  // A nickname player can still clear the name.
  await name('wallet-D', 'Dee');
  await name('wallet-D', '');
  assert.equal(label('wallet-D'), null);
});

test('0.9.6: a nickname can\'t pass for the game, its maker or a platform, or be an insult; held names stay', async t => {
  const s = setup(t);
  const name = (address, value) => updateName(s.db, address, value, s.clock(), null, resolver());
  const refused = value => assert.rejects(name('wallet-D', value), e => e.status === 400 && e.code === 'name_not_allowed', value);
  // Digits that look like letters and separators don't make a new name.
  for (const value of ['0xC00per', 'c-o-o-p-e-r', 'Cooper_', 'CapDuel', 'Cap_Duel_Team', 'SolanaMobile', 'C01nGecko', 'admin', 'Support',
    'You', 'fuckface', 'H1tler']) await refused(value);
  assert.equal(s.sqlite.prepare("SELECT label FROM player_names WHERE address='wallet-D'").get(), undefined);
  // Ordinary names that only contain a short reserved word pass.
  for (const value of ['Modest', 'DevDan', 'Seeker42', 'Solana_fan', 'teamwork']) await name('wallet-D', value);
  // A name held from before the rule can be saved again: nobody is renamed by it.
  s.sqlite.prepare("UPDATE player_names SET label='Admin' WHERE address='wallet-D'").run();
  await name('wallet-D', 'Admin');
  assert.equal(s.sqlite.prepare("SELECT label FROM player_names WHERE address='wallet-D'").get().label, 'Admin');
});

test('0.9.6: a new name removes the pictures of results shared under the old one', async t => {
  const s = setup(t);
  const name = (address, value) => updateName(s.db, address, value, s.clock(), null, resolver());
  const card = async address => s.sqlite.prepare('INSERT INTO share_cards(game_id,address,image,created) VALUES(?,?,?,?)')
    .run((await s.finish(await s.start(address), address, [true, false, true, true, false])).id, address, Buffer.from([1, 2, 3]), s.clock());
  const cards = address => s.sqlite.prepare('SELECT COUNT(*) AS n FROM share_cards WHERE address=?').get(address).n;
  await name('wallet-A', 'cooper.skr');
  await card('wallet-A'); await card('wallet-A'); await card('wallet-B');
  // Saving the name the player already has keeps them.
  await name('wallet-A', 'cooper.skr');
  assert.equal(cards('wallet-A'), 2);
  // Hiding the .skr behind a nickname: the pictures that show it go. Another player's stay.
  await name('wallet-A', 'Coop');
  assert.equal(cards('wallet-A'), 0);
  assert.equal(cards('wallet-B'), 1);
  await card('wallet-A');
  await assert.rejects(name('wallet-A', 'admin'));
  assert.equal(cards('wallet-A'), 1);
  await name('wallet-A', '');
  assert.equal(cards('wallet-A'), 0);
});

test('a player who hides their .skr can\'t be found by it; their nickname still works', async t => {
  const s = setup(t);
  const calls = [];
  const find = (address, to) => friendFor(s.db, address, {to}, s.clock(), null, resolver(calls));
  await updateName(s.db, 'wallet-B', 'gabanna.skr', s.clock(), null, resolver());
  assert.equal((await find('wallet-A', 'gabanna.skr')).friend.address, 'wallet-B');
  await updateName(s.db, 'wallet-B', 'Gaby', s.clock(), null, resolver());
  await assert.rejects(find('wallet-A', 'gabanna.skr'), e => e.status === 404 && e.code === 'friend_not_playing' && /hasn’t played/.test(e.message));
  assert.equal((await find('wallet-A', 'Gaby')).friend.address, 'wallet-B');
  // A Seeker who never showed their .skr hasn't hidden it: mainnet still finds them.
  assert.equal((await find('wallet-A', 'keepcalm.skr')).friend.address, 'wallet-C');
});

test('challenge by .skr: the friend sees it on home and in the inbox, plays it, the sender sees the result', async t => {
  const s = setup(t);
  const calls = [];
  const invite = (gameId, address, body) => inviteFriend(s.db, gameId, address, body, s.clock(), origin, null, resolver(calls));
  s.sqlite.prepare("INSERT INTO player_names VALUES('wallet-B','gabanna.skr',?,?)").run(Date.parse(s.clock()) + 86400000, Date.parse(s.clock()) + 3600000);
  const mine = await s.finish(await s.start('wallet-A'), 'wallet-A', [true, true, false, true, false]);
  // A name already on the board needs no mainnet lookup; case and the .skr suffix are normalized.
  const sent = await invite(mine.id, 'wallet-A', {to:'Gabanna.SKR'});
  assert.deepEqual(sent.friend, {address:'wallet-B', displayName:'gabanna.skr'});
  assert.match(sent.url, /\/c\/[A-Z2-9]{6}$/);
  assert.deepEqual(calls, []);
  // Sending the same game again to the same friend is a no-op, not an error.
  assert.equal((await invite(mine.id, 'wallet-A', {to:'gabanna.skr'})).code, sent.code);

  const home = await hosted.home(s.db, 'wallet-B', s.clock());
  assert.equal(home.incoming.length, 1);
  same(home.incoming[0].from, {address:'wallet-A', displayName:'PlayerA', score:3, points:mine.points});
  assert.equal(home.incoming[0].code, sent.code);
  assert.equal(home.incoming[0].gameId, null);
  assert.deepEqual((await hosted.home(s.db, 'wallet-A', s.clock())).incoming, []);
  assert.equal((await inbox(s.db, 'wallet-B', s.clock())).incoming[0].code, sent.code);

  // One open challenge per friend: a second game waits until the first is played.
  const second = await s.finish(await s.start('wallet-A'), 'wallet-A', [true, true, true, true, true]);
  await assert.rejects(invite(second.id, 'wallet-A', {to:'gabanna.skr'}), e => e.status === 409 && e.code === 'invite_open');

  // The friend starts it: still on the home card (to resume), then gone once finished.
  let theirs = await s.start('wallet-B', {challenge:sent.code});
  assert.equal((await hosted.home(s.db, 'wallet-B', s.clock())).incoming[0].gameId, theirs.id);
  theirs = await s.finish(theirs, 'wallet-B', [true, true, true, true, true]);
  assert.deepEqual((await hosted.home(s.db, 'wallet-B', s.clock())).incoming, []);
  const results = (await inbox(s.db, 'wallet-A', s.clock())).results;
  assert.equal(results.length, 1);
  assert.equal(results[0].address, 'wallet-B');
  assert.equal(results[0].displayName, 'gabanna.skr');
  assert.equal(results[0].beat, true);
  assert.equal(results[0].ownPoints, mine.points);
  assert.equal(results[0].code, sent.code);
  // A friend who already took the challenge from its link can't be sent it again by name.
  visit(s.sqlite, 'wallet-D', s.clock());
  await s.finish(await s.start('wallet-D', {challenge:sent.code}), 'wallet-D', [false, false, false, false, false]);
  await assert.rejects(invite(mine.id, 'wallet-A', {toAddress:'wallet-D'}), e => e.status === 409 && e.code === 'friend_played');
  assert.equal((await inbox(s.db, 'wallet-A', s.clock())).results.find(r => r.address === 'wallet-D').beat, false);

  // Now the next game can go to the same friend.
  const again = await invite(second.id, 'wallet-A', {to:'gabanna.skr'});
  assert.notEqual(again.code, sent.code);
});

test('0.9.6: recent rivals are everyone the player traded challenges with, a played link included; only when asked for', async t => {
  const s = setup(t);
  const step = () => { s.state.now = new Date(Date.parse(s.state.now) + 60000).toISOString(); };
  // B plays the link A made: nobody was invited by name, and B's game is finished.
  const mine = await s.finish(await s.start('wallet-A'), 'wallet-A', [true, true, false, true, false]);
  const link = await createChallenge(s.db, mine.id, 'wallet-A', s.clock(), origin);
  step();
  await s.finish(await s.start('wallet-B', {challenge:link.code}), 'wallet-B', [true, true, true, true, true]);
  // The hourly check does not ask for rivals and gets none.
  assert.equal((await inbox(s.db, 'wallet-B', s.clock())).rivals, undefined);
  same((await inbox(s.db, 'wallet-B', s.clock(), true)).rivals, [{address:'wallet-A', displayName:'PlayerA'}]);
  same((await inbox(s.db, 'wallet-A', s.clock(), true)).rivals, [{address:'wallet-B', displayName:null}]);
  // C sends B a challenge by name: the newest rival comes first, each wallet once, never the player themselves.
  step();
  const theirs = await s.finish(await s.start('wallet-C'), 'wallet-C', [true, false, false, false, false]);
  await inviteFriend(s.db, theirs.id, 'wallet-C', {toAddress:'wallet-B'}, s.clock(), origin, null, resolver([]));
  same((await inbox(s.db, 'wallet-B', s.clock(), true)).rivals.map(r => r.address), ['wallet-C', 'wallet-A']);
  same((await inbox(s.db, 'wallet-C', s.clock(), true)).rivals.map(r => r.address), ['wallet-B']);
  // A wallet with no challenges has an empty list.
  same((await inbox(s.db, 'wallet-D', s.clock(), true)).rivals, []);
  // A name that ran out is not shown.
  s.sqlite.prepare("UPDATE player_names SET valid_until=? WHERE address='wallet-A'").run(Date.parse(s.clock()) - 1);
  same((await inbox(s.db, 'wallet-B', s.clock(), true)).rivals.find(r => r.address === 'wallet-A'), {address:'wallet-A', displayName:null});
});

test('0.9.4: sent challenges list who each went to and where it stands; Decline', async t => {
  const s = setup(t);
  const invite = (gameId, body, address = 'wallet-A') => inviteFriend(s.db, gameId, address, body, s.clock(), origin, null, resolver());
  const status = async code => (await myChallenges(s.db, 'wallet-A', s.clock(), origin)).challenges.find(c => c.code === code).invites
    .map(i => [i.address, i.status, i.points]);
  const mine = await s.finish(await s.start('wallet-A'), 'wallet-A', [true, true, false, true, false]);
  const sent = await invite(mine.id, {toAddress:'wallet-B'});
  await invite(mine.id, {toAddress:'wallet-C'});
  await invite(mine.id, {toAddress:'wallet-D'});
  assert.deepEqual(await status(sent.code), [['wallet-D','waiting',null], ['wallet-C','waiting',null], ['wallet-B','waiting',null]]);
  // A link-only challenge has nobody to list.
  const linkOnly = await s.finish(await s.start('wallet-A'), 'wallet-A', [true, true, true, true, true]);
  const link = await createChallenge(s.db, linkOnly.id, 'wallet-A', s.clock(), origin);
  assert.deepEqual((await myChallenges(s.db, 'wallet-A', s.clock(), origin)).challenges.find(c => c.code === link.code).invites, []);

  // B plays it, C starts it, D declines it.
  const b = await s.finish(await s.start('wallet-B', {challenge:sent.code}), 'wallet-B', [true, true, true, true, true]);
  const c = await s.start('wallet-C', {challenge:sent.code});
  assert.equal((await inbox(s.db, 'wallet-D', s.clock())).incoming.length, 1);
  same(await declineChallenge(s.db, sent.code.toLowerCase(), 'wallet-D', s.clock()), {code:sent.code, declined:true});
  // Twice is fine; the declined challenge leaves home and the inbox.
  await declineChallenge(s.db, sent.code, 'wallet-D', s.clock());
  assert.deepEqual((await hosted.home(s.db, 'wallet-D', s.clock())).incoming, []);
  assert.deepEqual((await inbox(s.db, 'wallet-D', s.clock())).incoming, []);
  assert.deepEqual(await status(sent.code), [['wallet-D','declined',null], ['wallet-C','playing',null], ['wallet-B','played',b.points]]);
  // Only your own open challenge can be declined.
  await assert.rejects(declineChallenge(s.db, sent.code, 'wallet-B', s.clock()), e => e.status === 409 && e.code === 'challenge_played');
  await assert.rejects(declineChallenge(s.db, sent.code, 'wallet-C', s.clock()), e => e.status === 409 && e.code === 'challenge_started');
  await assert.rejects(declineChallenge(s.db, link.code, 'wallet-B', s.clock()), e => e.status === 404);
  await assert.rejects(declineChallenge(s.db, 'nope', 'wallet-D', s.clock()), e => e.status === 400);
  // The same game can't be pushed on D again, but a new one can go out right away.
  await assert.rejects(invite(mine.id, {toAddress:'wallet-D'}), e => e.status === 409 && e.code === 'friend_declined');
  assert.equal((await friendFor(s.db, 'wallet-A', {toAddress:'wallet-D'}, s.clock(), null, resolver())).friend.address, 'wallet-D');
  const next = await invite(linkOnly.id, {toAddress:'wallet-D'});
  assert.equal((await inbox(s.db, 'wallet-D', s.clock())).incoming[0].code, next.code);
  // After seven days whoever never played shows as expired; a played one keeps its score.
  await s.finish(c, 'wallet-C', [false, false, false, false, false]);
  s.state.now = '2026-12-19T11:00:00.000Z';
  const expired = await status(sent.code);
  assert.deepEqual(expired.map(r => r.slice(0, 2)), [['wallet-D','declined'], ['wallet-C','played'], ['wallet-B','played']]);
  const old = (await myChallenges(s.db, 'wallet-A', s.clock(), origin)).challenges.find(ch => ch.code === link.code);
  assert.equal(old.expired, true);
  assert.deepEqual(old.invites.map(i => [i.address, i.status]), [['wallet-D','expired']]);
});

test('challenge by .skr before playing: the friend is checked first, then the game is sent to them', async t => {
  const s = setup(t);
  const find = (to, address = 'wallet-A') => friendFor(s.db, address, {to}, s.clock(), null, resolver());
  assert.deepEqual(await find('KeepCalm.skr'), {friend:{address:'wallet-C', displayName:'keepcalm.skr'}});
  await assert.rejects(find('stranger.skr'), e => e.code === 'friend_not_playing');
  await assert.rejects(find('nobody.skr'), e => e.code === 'skr_not_found');
  await assert.rejects(find('cooper.skr'), e => e.code === 'own_invite');
  await assert.rejects(find(''), e => e.code === 'invalid_friend');
  const game = await s.finish(await s.start('wallet-A'), 'wallet-A', [true, true, false, true, false]);
  await inviteFriend(s.db, game.id, 'wallet-A', {toAddress:'wallet-C'}, s.clock(), origin, null, resolver());
  // While keepcalm.skr hasn't played it, a second challenge is refused up front, before another game.
  await assert.rejects(find('keepcalm.skr'), e => e.status === 409 && e.code === 'invite_open');
  assert.deepEqual((await find('@PlayerA', 'wallet-B')).friend, {address:'wallet-A', displayName:'PlayerA'});
});

test('challenge by .skr: mainnet lookup, players only, the board, errors and the daily limit', async t => {
  const s = setup(t);
  const calls = [];
  const invite = (gameId, body, address = 'wallet-A') => inviteFriend(s.db, gameId, address, body, s.clock(), origin, null, resolver(calls));
  const game = await s.finish(await s.start('wallet-A'), 'wallet-A', [true, false, true, false, true]);
  // keepcalm.skr is not on the board yet: its mainnet owner has played, so it works.
  assert.deepEqual((await invite(game.id, {to:'keepcalm.skr'})).friend, {address:'wallet-C', displayName:'keepcalm.skr'});
  assert.deepEqual(calls, ['keepcalm.skr']);
  await assert.rejects(invite(game.id, {to:'stranger.skr'}), e => e.status === 404 && e.code === 'friend_not_playing');
  await assert.rejects(invite(game.id, {to:'nobody.skr'}), e => e.status === 404 && e.code === 'skr_not_found');
  await assert.rejects(invite(game.id, {to:'.skr'}), e => e.status === 400 && e.code === 'invalid_skr');
  await assert.rejects(invite(game.id, {to:'NoSuchNick'}), e => e.status === 404 && e.code === 'friend_not_found');
  await assert.rejects(invite(game.id, {to:''}), e => e.status === 400 && e.code === 'invalid_friend');
  await assert.rejects(invite(game.id, {to:'cooper.skr'}), e => e.status === 400 && e.code === 'own_invite');
  // From the leaderboard: by wallet. A nickname on the board works too.
  assert.deepEqual((await invite(game.id, {toAddress:'wallet-D'})).friend, {address:'wallet-D', displayName:null});
  await assert.rejects(invite(game.id, {toAddress:'wallet-Q'}), e => e.code === 'friend_not_playing');
  const daily = await s.finish(await s.start('wallet-B', {mode:'daily'}), 'wallet-B', [true, true, true, true, true]);
  await assert.rejects(invite(daily.id, {to:'PlayerA'}, 'wallet-B'), e => e.code === 'not_challengeable');
  const free = await s.finish(await s.start('wallet-B'), 'wallet-B', [true, true, true, true, true]);
  assert.deepEqual((await invite(free.id, {to:'@PlayerA'}, 'wallet-B')).friend, {address:'wallet-A', displayName:'PlayerA'});

  // Ten a day per sender; the eleventh waits for tomorrow.
  const friends = Array.from({length:INVITES_PER_DAY}, (_, i) => 'friend-' + i);
  friends.forEach(w => visit(s.sqlite, w, s.clock()));
  const many = await s.finish(await s.start('wallet-C'), 'wallet-C', [true, true, true, true, true]);
  for (const w of friends) await invite(many.id, {toAddress:w}, 'wallet-C');
  await assert.rejects(invite(many.id, {toAddress:'wallet-D'}, 'wallet-C'), e => e.status === 429 && e.code === 'invite_limit');
  s.state.now = '2026-12-13T10:00:01.000Z';
  await invite(many.id, {toAddress:'wallet-D'}, 'wallet-C');

  // After seven days the challenge leaves the friend's home screen.
  assert.equal((await hosted.home(s.db, 'wallet-D', s.clock())).incoming.length, 2);
  s.state.now = '2026-12-20T10:00:01.000Z';
  assert.deepEqual((await hosted.home(s.db, 'wallet-D', s.clock())).incoming, []);
});

test('0.9.5: the thirteen easier badges, progress towards counted ones, the streak week, coin avatars and rarity', async t => {
  const s = setup(t);
  // Three right in a row, a miss, then the closest (fifth) round right: answered at once, so also a quick draw.
  const g = await s.finish(await s.start('wallet-B'), 'wallet-B', [true, true, true, false, true]);
  let me = await hosted.profile(s.db, 'wallet-B', s.clock());
  assert.deepEqual(me.badges, ['first', 'quick_draw', 'hat_trick', 'on_target', 'photo_finish', 'long_tail']);
  same(me, local.profile(s.sqlite, 'wallet-B', s.clock()));
  assert.deepEqual(me.progress.regular, [1, 5]);
  assert.deepEqual(me.progress.club_1k, [675, 1000]);
  assert.deepEqual(me.progress.on_fire, [3, 5]);
  assert.deepEqual(me.progress.streak_3, [0, 3]);
  assert.deepEqual(me.progress.endless_10, [0, 10]);
  assert.ok(!('hat_trick' in me.progress), 'a held badge has no progress');
  assert.deepEqual(me.week, [false, false, false, false, false, false, false]);

  // Sharing (any link), a challenge sent by name, and playing someone else's challenge.
  const link = await createChallenge(s.db, g.id, 'wallet-B', s.clock(), origin);
  await inviteFriend(s.db, g.id, 'wallet-B', {toAddress:'wallet-C'}, s.clock(), origin, null, async () => null);
  me = await hosted.profile(s.db, 'wallet-B', s.clock());
  assert.ok(me.badges.includes('show_off') && me.badges.includes('challenger') && !me.badges.includes('game_on'));
  await s.finish(await s.start('wallet-C', {challenge:link.code}), 'wallet-C', [true, false, false, false, false]);
  const friend = await hosted.profile(s.db, 'wallet-C', s.clock());
  assert.ok(friend.badges.includes('game_on') && !friend.badges.includes('challenger') && !friend.badges.includes('show_off'));
  same(friend, local.profile(s.sqlite, 'wallet-C', s.clock()));

  // Top 10 of a Daily Duel needs ten players: tenth of eleven counts, eleventh doesn't.
  const day = '2026-12-11/pool-v2';
  s.sqlite.prepare('INSERT OR IGNORE INTO snapshots VALUES(?,?,?)').run(day, '2026-12-11T00:05:00.000Z', '[]');
  const daily = (id, address, points) => (visit(s.sqlite, address, s.clock()), s.sqlite.prepare(`INSERT INTO games (id,address,day,started,finished,position,phase,pairs,answers,score,mode,points,kind)
    VALUES(?,?,?,?,?,5,'result','[]','[]',3,'daily',?,'classic')`).run(id, address, day, '2026-12-11T08:00:00.000Z', '2026-12-11T08:01:00.000Z', points));
  for (let i = 0; i < 9; i++) daily('top' + i, 'other-' + i, 600 + i * 50);
  daily('mine', 'wallet-D', 500);
  daily('last', 'other-last', 100);
  let d = await hosted.profile(s.db, 'wallet-D', s.clock());
  assert.ok(d.badges.includes('top_ten') && !d.badges.includes('podium'));
  assert.deepEqual(d.week, [false, false, false, false, false, true, false]);
  assert.deepEqual(d.progress.streak_3, [1, 3]);
  // Overtaken later that day: the badge stays, as every badge does once earned (Genesis aside).
  daily('above', 'other-above', 9999);
  d = await hosted.profile(s.db, 'wallet-D', s.clock());
  assert.ok(d.badges.includes('top_ten'));
  same(d, local.profile(s.sqlite, 'wallet-D', s.clock()));
  assert.ok(!(await hosted.profile(s.db, 'other-last', s.clock())).badges.includes('top_ten'));
  s.sqlite.prepare("UPDATE profiles SET genesis=1 WHERE address='wallet-D'").run();
  assert.ok((await hosted.profile(s.db, 'wallet-D', s.clock())).badges.includes('genesis'));
  s.sqlite.prepare("UPDATE profiles SET genesis=0 WHERE address='wallet-D'").run();
  assert.ok(!(await hosted.profile(s.db, 'wallet-D', s.clock())).badges.includes('genesis'));

  // Long tail: neither token in the top 100 (no rank counts as outside it).
  const coins = new Map([['a', {cap:10, rank:50}], ['b', {cap:5, rank:150}], ['c', {cap:3, rank:300}], ['d', {cap:1, rank:null}]]);
  const round = pair => ({pairs:JSON.stringify([pair]), position:1, asked:null, run:0, rules:2, kind:'classic'});
  assert.equal(local.judge(round(['b', 'c']), coins, 'b', s.clock()).tailHit, 1);
  assert.equal(local.judge(round(['c', 'd']), coins, 'c', s.clock()).tailHit, 1);
  assert.equal(local.judge(round(['a', 'b']), coins, 'a', s.clock()).tailHit, 0);
  assert.equal(local.judge(round(['b', 'c']), coins, 'c', s.clock()).tailHit, 0);

  // Coin avatars: free emblems for all, badge emblems once earned; null goes back to the wallet's own.
  const avatar = () => s.sqlite.prepare('SELECT avatar FROM profiles WHERE address=?').get('wallet-D').avatar;
  await setAvatar(s.db, 'wallet-D', {emblem:'rocket', plate:'teal'}, async () => []);
  assert.equal(avatar(), 'rocket:teal');
  await assert.rejects(setAvatar(s.db, 'wallet-D', {emblem:'crown', plate:'pink'}, async () => []), e => e.status === 403 && e.code === 'avatar_locked');
  await setAvatar(s.db, 'wallet-D', {emblem:'crown', plate:'pink'}, async () => ['meme_lord']);
  assert.equal(avatar(), 'crown:pink');
  await assert.rejects(setAvatar(s.db, 'wallet-D', {emblem:'unicorn', plate:'pink'}, async () => []), e => e.code === 'invalid_avatar');
  await assert.rejects(setAvatar(s.db, 'wallet-D', {emblem:'moon', plate:'gold'}, async () => []), e => e.code === 'invalid_avatar');
  await setAvatar(s.db, 'wallet-D', {emblem:null}, async () => []);
  assert.equal(avatar(), null);

  // Every answer carries the coin of each player in it and, on a profile, how rare each badge is.
  const wallet = '8niyLEGMfifTG58kjufgC34uxMDzv1hUsgayfFf1wxG4', other = 'FXxG7Le8e9BDHmpUvS38Un3eCvsXyNbzq6C2ZguX2yRe';
  visit(s.sqlite, wallet, s.clock());
  s.sqlite.prepare("UPDATE profiles SET avatar='moon:mat' WHERE address=?").run(wallet);
  const answer = await enrich(s.db, {profile:{address:wallet, badges:['first'], progress:{}}, rows:[{address:other}, {address:wallet}]}, {client:17});
  assert.equal(answer.profile.avatar, 'moon:mat');
  assert.equal(answer.rows[0].avatar, null);
  assert.equal(answer.rows[1].avatar, 'moon:mat');
  assert.equal(answer.profile.rarity.first, 100);
  assert.ok(answer.profile.rarity.challenger >= 1 && answer.profile.rarity.challenger < 100);
  assert.ok(!('rarity' in answer.rows[0]));
  // An app before 0.9.5 sends no version and sees only the eleven badges it knows.
  const old = await enrich(s.db, {profile:{address:wallet, badges:['first', 'hat_trick', 'genesis'], progress:{}}, rows:[{address:other, badges:['regular']}]});
  assert.deepEqual(old.profile.badges, ['first', 'genesis']);
  assert.deepEqual(old.rows[0].badges, []);
});
