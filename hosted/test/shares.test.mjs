// 0.9.2 sharing: every shared result links to a page for that game, and the page unfurls on X
// with the preview picture the app uploaded (or the site's own picture without one).
// Also the Daily Duel number and the home screen's "Yesterday" line.
import assert from 'node:assert/strict';
import test from 'node:test';
import { openDB } from '../../server/database.mjs';
import { visit } from '../../server/auth.mjs';
import * as hosted from '../worker/game.mjs';
import { cardImage, dailyNumber, jpegSize, sharePage, shareGame, CARD_MAX_BYTES, CARD_REPLACE_MS, CARDS_KEPT } from '../worker/shares.mjs';
import { challengePage } from '../worker/challenges.mjs';
import { landingPage, privacyPage } from '../worker/site.mjs';
import { SHOTS, SHOT_WIDTH, SHOT_HEIGHT } from '../worker/shots.mjs';
import { OG_JPG } from '../worker/og.mjs';
import { d1 } from './d1-fixture.mjs';

const origin = 'https://cap-duel.example';
// A JPEG laid out as Android writes it: the JFIF header, a quantization table, the frame header with the
// picture's size, the scan header, picture data and the end marker. The server reads the segments up to the
// scan and the end marker. tint makes two pictures differ.
const jpegBytes = (size = 4000, width = 1200, height = 630, tint = 0) => {
  const b = new Uint8Array(size);
  b.set([0xFF,0xD8, 0xFF,0xE0,0x00,0x10,0x4A,0x46,0x49,0x46,0x00,0x01,0x01,0x00,0x00,0x01,0x00,0x01,0x00,0x00,
    0xFF,0xDB,0x00,0x43,0x00, ...new Array(64).fill(1),
    0xFF,0xC0,0x00,0x11,0x08, height >> 8, height & 255, width >> 8, width & 255, 0x03,0x01,0x22,0x00,0x02,0x11,0x01,0x03,0x11,0x01,
    0xFF,0xDA,0x00,0x0C,0x03,0x01,0x00,0x02,0x11,0x03,0x11,0x00,0x3F,0x00]);
  b[size - 3] = tint;
  b.set([0xFF,0xD9], size - 2);
  return b;
};
const jpeg = (...args) => Buffer.from(jpegBytes(...args)).toString('base64');

function setup(t, start = '2026-12-13T10:00:00.000Z') {
  const sqlite = openDB(':memory:');
  t.after(() => sqlite.close());
  const db = d1(sqlite);
  const coins = Array.from({length:60}, (_, i) => ({id:'t'+i, symbol:'T'+i, name:'Token '+i, image:null,
    cap:Math.round(1_000_000 * 1.1 ** i), tag:i % 2 ? 'DeFi' : 'Meme', chain:null}));
  const cap = new Map(coins.map(c => [c.id, c.cap]));
  const day = start.slice(0,10) + '/pool-v2';
  sqlite.prepare('INSERT INTO snapshots VALUES(?,?,?)').run(day, start, JSON.stringify(coins));
  const market = {ensure:async () => ({day, taken:start, coins:JSON.stringify(coins)})};
  ['wallet-A','wallet-B'].forEach(w => visit(sqlite, w, start));
  sqlite.prepare('INSERT INTO player_names VALUES(?,?,NULL,NULL)').run('wallet-A','dima.skr');
  let requests = 0;
  async function finish(address, mode, kind, marks) {
    let game = await hosted.startGame(db, market, address, 'r' + (++requests), () => start, mode, kind);
    for (const right of marks) {
      const {left, right: other} = game.question;
      const bigger = cap.get(left.id) > cap.get(other.id) ? left.id : other.id;
      await hosted.answerGame(db, game.id, address, {index:game.index, tokenId:right ? bigger : (bigger === left.id ? other.id : left.id)}, start);
      game = await hosted.nextQuestion(db, game.id, address, game.index, start);
    }
    return game;
  }
  return {sqlite, db, start, finish};
}

test('Daily Duel numbers count from 10 December 2026', () => {
  assert.equal(dailyNumber('2026-12-10/pool-v2'), 1);
  assert.equal(dailyNumber('2026-12-13'), 4);
  assert.equal(dailyNumber('2027-01-01/pool-v2'), 23);
});

test('a Daily Duel share gets one /s link with its card; the page names the player and unfurls with the card', async t => {
  const s = setup(t);
  const game = await s.finish('wallet-A', 'daily', 'classic', [true, true, true, true, false]);
  const first = await shareGame(s.db, game.id, 'wallet-A', {card:jpeg()}, s.start, origin);
  assert.match(first.url, /^https:\/\/cap-duel\.example\/s\/[A-Z2-9]{6}$/);
  assert.equal(first.challenge, false);
  const again = await shareGame(s.db, game.id, 'wallet-A', {}, s.start, origin);
  assert.equal(again.url, first.url, 'the same game keeps one link');

  const image = await cardImage(s.db, 's', first.code);
  assert.equal(image.length, 4000);
  assert.deepEqual([...image.slice(0,3)], [0xFF,0xD8,0xFF]);
  assert.equal(await cardImage(s.db, 'c', first.code), null, 'a /s code is not a challenge code');

  const page = await sharePage(s.db, first.code.toLowerCase(), s.start, '0.9.2', origin);
  assert.equal(page.status, 200);
  assert.match(page.html, /dima\.skr scored 4\/5 on Daily Duel #4/);
  assert.match(page.html, new RegExp(`<meta property="og:image" content="${origin}/s/${first.code}/card.jpg"`));
  assert.match(page.html, /<meta name="twitter:card" content="summary_large_image"/);
  assert.match(page.html, /<meta name="twitter:site" content="@0xC00per"/);
  assert.match(page.html, /solanadappstore:\/\/details\?id=com\.cooper\.capduel/);
  assert.match(page.html, /intent:\/\/open#Intent;scheme=capduel;package=com\.cooper\.capduel/);
  // On its own day the page dares the visitor to beat it; from the next day on those five duels are gone.
  assert.match(page.html, /same five market-cap duels today, ten seconds each\. Can you beat it\?/);
  const later = await sharePage(s.db, first.code, new Date(Date.parse(s.start) + 86_400_000).toISOString(), '0.9.6', origin);
  assert.doesNotMatch(later.html, /Can you beat it|duels today/);
  assert.match(later.html, /points on Daily Duel #4\. A new Daily Duel is dealt every day at 00:00 UTC/);
  assert.match(later.html, /<meta name="description" content="4\/5 on Daily Duel #4\. Play today’s\.">/);
});

test('an Endless share without a card unfurls with the site picture', async t => {
  const s = setup(t);
  const run = await s.finish('wallet-B', 'free', 'endless', [true, true, true, false]);
  const link = await shareGame(s.db, run.id, 'wallet-B', {}, s.start, origin);
  const page = await sharePage(s.db, link.code, s.start, '0.9.2', origin);
  assert.match(page.html, /: 3 in a row on Cap Duel/);
  assert.match(page.html, /Play Endless/);
  assert.match(page.html, new RegExp(`<meta property="og:image" content="${origin}/og.jpg"`));
  assert.equal(await cardImage(s.db, 's', link.code), null);
});

test('free and Meme only shares are challenges: the /c page shows the uploaded card', async t => {
  const s = setup(t);
  const game = await s.finish('wallet-A', 'free', 'meme', [true, false, true, true, true]);
  const link = await shareGame(s.db, game.id, 'wallet-A', {card:jpeg()}, s.start, origin);
  assert.equal(link.challenge, true);
  assert.match(link.url, /\/c\/[A-Z2-9]{6}$/);
  assert.ok(await cardImage(s.db, 'c', link.code));
  const page = await challengePage(s.db, link.code, s.start, '0.9.2', origin);
  assert.match(page.html, new RegExp(`<meta property="og:image" content="${origin}/c/${link.code}/card.jpg"`));
  // A .skr name stands without an @, as in the app; the mode is named as the app names it.
  assert.match(page.html, /<h1>dima\.skr scored 4\/5<\/h1>/);
  assert.match(page.html, /Meme only challenge/);
  const free = await s.finish('wallet-B', 'free', 'classic', [true, false, true, true, true]);
  const freePage = await challengePage(s.db, (await shareGame(s.db, free.id, 'wallet-B', {}, s.start, origin)).code, s.start, '0.9.6', origin);
  assert.match(freePage.html, /Free play challenge/);
  assert.doesNotMatch(freePage.html, /Classic/);
});

test('share is refused for unfinished games, other players\' games and anything that is not a small JPEG', async t => {
  const s = setup(t);
  const done = await s.finish('wallet-A', 'free', 'classic', [true, true, true, true, true]);
  const open = await hosted.startGame(s.db, {ensure:async () => s.sqlite.prepare('SELECT * FROM snapshots').get()}, 'wallet-B', 'r-open', () => s.start, 'free', 'classic');
  const code = promise => promise.then(() => null, e => e.code);
  assert.equal(await code(shareGame(s.db, open.id, 'wallet-B', {}, s.start, origin)), 'not_finished');
  assert.equal(await code(shareGame(s.db, done.id, 'wallet-B', {}, s.start, origin)), 'not_found');
  assert.equal(await code(shareGame(s.db, done.id, 'wallet-A', {card:Buffer.from('GIF89a'.repeat(400)).toString('base64')}, s.start, origin)), 'invalid_card');
  assert.equal(await code(shareGame(s.db, done.id, 'wallet-A', {card:jpeg(CARD_MAX_BYTES + 1)}, s.start, origin)), 'invalid_card');
  assert.equal(await code(shareGame(s.db, done.id, 'wallet-A', {card:'not base64!'}, s.start, origin)), 'invalid_card');
  // Only the picture the app draws: a JPEG of exactly 1200x630, 200 KB at most.
  assert.equal(CARD_MAX_BYTES, 200 * 1024);
  const magicOnly = new Uint8Array(4000); magicOnly.set([0xFF,0xD8,0xFF,0xE0]);
  for (const card of [Buffer.from(magicOnly).toString('base64'), jpeg(4000, 1200, 631), jpeg(4000, 1201, 630), jpeg(4000, 630, 1200), jpeg(4000, 4000, 2100), jpeg(900)]) {
    assert.equal(await code(shareGame(s.db, done.id, 'wallet-A', {card}, s.start, origin)), 'invalid_card');
  }
  assert.equal(s.sqlite.prepare('SELECT COUNT(*) AS n FROM share_cards').get().n, 0);
  assert.equal(await code(shareGame(s.db, done.id, 'wallet-A', {card:jpeg(CARD_MAX_BYTES)}, s.start, origin)), null);
});

test('the size of a JPEG is read from its frame header', () => {
  assert.deepEqual(jpegSize(jpegBytes()), {width:1200, height:630});
  assert.deepEqual(jpegSize(jpegBytes(4000, 640, 480)), {width:640, height:480});
  // A progressive JPEG (SOF2), padding before a marker, and a table that only looks like a frame (DHT, C4).
  const progressive = jpegBytes(); progressive[90] = 0xC2;
  assert.deepEqual(jpegSize(progressive), {width:1200, height:630});
  const frame = [0xFF,0xC0,0x00,0x0B,0x08,0x02,0x76,0x04,0xB0,0x01,0x01,0x11,0x00], scan = [0xFF,0xDA,0x00,0x08,0x01,0x01,0x00,0x00,0x3F,0x00];
  const file = (...parts) => { const b = new Uint8Array(400); b.set([0xFF,0xD8, ...parts.flat()]); b.set([0xFF,0xD9], 398); return b; };
  assert.deepEqual(jpegSize(file([0xFF,0xC4,0x00,0x05,1,2,3], [0xFF,0xFF], frame, scan)), {width:1200, height:630});
  // A small frame inside a comment segment is not the picture's frame.
  assert.deepEqual(jpegSize(file([0xFF,0xFE,0x00,0x0F, ...frame.map((x, i) => i === 6 ? 0x10 : x)], frame, scan)), {width:1200, height:630});
  const cut = jpegBytes().slice(0, 3998), noScan = file(frame), twoFrames = file(frame, frame, scan);
  // Not a JPEG at all; a header with nothing after it; picture data before any frame; no end marker; no picture
  // data; two frames; and a made-up segment (FF 00 with a length) that would hide whatever follows it.
  for (const bad of [new Uint8Array(4000), Uint8Array.from([0xFF,0xD8,0xFF,0xE0]), Uint8Array.from([0x89,0x50,0x4E,0x47, ...new Array(100).fill(0)]),
    file(scan, frame), cut, noScan, twoFrames, file([0xFF,0x00,0x00,0x04,9,9], frame, scan), file([0xFF,0x01], frame, scan), file([0xFF,0xD0], frame, scan)]) {
    assert.equal(jpegSize(bad), null);
  }
  // The header alone, as the check before 0.9.6 accepted it: the right size and then zeros.
  const headerOnly = jpegBytes(); headerOnly.fill(0, 110);
  assert.equal(jpegSize(headerOnly), null);
});

test('a share picture can be replaced for ten minutes, and a wallet keeps the pictures of its last 20 games', async t => {
  const s = setup(t);
  const game = await s.finish('wallet-A', 'daily', 'classic', [true, true, true, true, true]);
  const at = ms => new Date(Date.parse(s.start) + ms).toISOString();
  const link = await shareGame(s.db, game.id, 'wallet-A', {card:jpeg(4000, 1200, 630, 1)}, s.start, origin);
  const tint = async () => (await cardImage(s.db, 's', link.code)).at(-3);
  assert.equal(await tint(), 1);
  // A second tap on Share nine minutes later sends the picture again: it replaces the first.
  await shareGame(s.db, game.id, 'wallet-A', {card:jpeg(4000, 1200, 630, 2)}, at(CARD_REPLACE_MS - 1000), origin);
  assert.equal(await tint(), 2);
  // After ten minutes from the first picture (not from the last) the link keeps the preview it has; the share still answers.
  const late = await shareGame(s.db, game.id, 'wallet-A', {card:jpeg(4000, 1200, 630, 3)}, at(CARD_REPLACE_MS + 1000), origin);
  assert.equal(late.code, link.code);
  assert.equal(await tint(), 2);
  assert.equal(s.sqlite.prepare('SELECT created FROM share_cards WHERE game_id=?').get(game.id).created, s.start);

  // 25 more finished games shared one a minute: the 20 newest pictures stay, another wallet's are not touched.
  const other = await s.finish('wallet-B', 'daily', 'classic', [true, false, false, false, false]);
  await shareGame(s.db, other.id, 'wallet-B', {card:jpeg()}, s.start, origin);
  const games = [];
  for (let i = 0; i < 25; i++) {
    const id = 'old-' + String(i).padStart(2, '0');
    s.sqlite.prepare(`INSERT INTO games (id,address,day,started,finished,position,phase,pairs,answers,score,mode,points,kind)
      SELECT ?,address,day,started,finished,position,phase,pairs,answers,score,'free',points,'endless' FROM games WHERE id=?`).run(id, game.id);
    await shareGame(s.db, id, 'wallet-A', {card:jpeg()}, at((20 + i) * 60_000), origin);
    games.push(id);
  }
  const kept = s.sqlite.prepare("SELECT game_id FROM share_cards WHERE address='wallet-A' ORDER BY created").all().map(r => r.game_id);
  assert.equal(kept.length, CARDS_KEPT);
  assert.deepEqual(kept, games.slice(-CARDS_KEPT));
  assert.equal(s.sqlite.prepare("SELECT COUNT(*) AS n FROM share_cards WHERE address='wallet-B'").get().n, 1);
  // The first game's link is still there; it unfurls with the site's picture now.
  assert.equal(await cardImage(s.db, 's', link.code), null);
  assert.match((await sharePage(s.db, link.code, s.start, '0.9.6', origin)).html, /og\.jpg/);
});

test('unknown share codes get a 404 page that still unfurls with the site picture', async t => {
  const s = setup(t);
  const page = await sharePage(s.db, 'ZZZZZZ', s.start, '0.9.2', origin);
  assert.equal(page.status, 404);
  assert.match(page.html, new RegExp(`${origin}/og.jpg`));
});

test('the landing page and the site picture are ready for link previews', () => {
  const html = landingPage('0.9.2', origin);
  assert.match(html, new RegExp(`<meta property="og:image" content="${origin}/og.jpg"`));
  assert.match(html, /<meta property="og:image:width" content="1200"/);
  const bytes = Buffer.from(OG_JPG, 'base64');
  assert.deepEqual([...bytes.slice(0,3)], [0xFF,0xD8,0xFF]);
  // The JPEG's SOF0/SOF2 frame says how big it is: 1200x630, the large X card.
  const sof = bytes.findIndex((b, i) => b === 0xFF && (bytes[i+1] === 0xC0 || bytes[i+1] === 0xC2));
  assert.equal(bytes.readUInt16BE(sof + 5), 630);
  assert.equal(bytes.readUInt16BE(sof + 7), 1200);
});

test('home shows yesterday\'s Daily Duel: your rank and score, the field and the best score', async t => {
  const s = setup(t, '2026-12-13T10:00:00.000Z');
  await s.finish('wallet-A', 'daily', 'classic', [true, true, true, true, false]);
  await s.finish('wallet-B', 'daily', 'classic', [true, true, true, true, true]);
  visit(s.sqlite, 'wallet-C', s.start);
  const nextDay = '2026-12-14T08:00:00.000Z';
  const a = await hosted.home(s.db, 'wallet-A', nextDay);
  // wallet-B won with 5/5; it has no name, so the app prints its short wallet.
  assert.deepEqual(a.yesterday, {day:'2026-12-13/pool-v2', players:2, best:5, bestName:null, bestAddress:'wallet-B', rank:2, score:4});
  const c = await hosted.home(s.db, 'wallet-C', nextDay);
  assert.deepEqual(c.yesterday, {day:'2026-12-13/pool-v2', players:2, best:5, bestName:null, bestAddress:'wallet-B', rank:null, score:null});
  // Nobody played the day before: no line at all.
  assert.equal((await hosted.home(s.db, 'wallet-A', s.start)).yesterday, null);
});

test('the privacy policy names everything the server keeps about a player', () => {
  for (const kept of ['Wallet address', 'Display name', 'Coin', 'Game results', 'Challenges', 'Result pictures', 'Sign-in session']) {
    assert.match(privacyPage, new RegExp(`<li><b>${kept}\\.</b>`), kept);
  }
  // What the phone does on its own, and what a stranger with a link sees.
  assert.match(privacyPage, /about once an hour/);
  assert.match(privacyPage, /Anyone who opens a link/);
});

test('the landing page shows the game in three captures the Worker can serve', () => {
  const html = landingPage('0.9.6', origin);
  for (const name of ['question', 'reveal', 'result']) {
    assert.match(html, new RegExp(`<img src="/shots/${name}\\.webp" width="${SHOT_WIDTH}" height="${SHOT_HEIGHT}"[^>]* alt="[^"]{20,}"`), name);
    const bytes = Buffer.from(SHOTS[name], 'base64');
    assert.equal(bytes.toString('latin1', 0, 4) + bytes.toString('latin1', 8, 12), 'RIFFWEBP', name);
    assert.ok(bytes.length < 60_000, `${name} stays light: ${bytes.length} bytes`);
  }
  assert.match(html, /Download APK v0\.9\.6/);
  assert.match(html, /24 badges/);
  assert.match(html, /github\.com\/0xCoope\/cap-duel/);
});
