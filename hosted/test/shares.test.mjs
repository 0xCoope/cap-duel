// 0.9.2 sharing: every shared result links to a page for that game, and the page unfurls on X
// with the preview picture the app uploaded (or the site's own picture without one).
// Also the Daily Duel number and the home screen's "Yesterday" line.
import assert from 'node:assert/strict';
import test from 'node:test';
import { openDB } from '../../server/database.mjs';
import { visit } from '../../server/auth.mjs';
import * as hosted from '../worker/game.mjs';
import { cardImage, dailyNumber, sharePage, shareGame, CARD_MAX_BYTES } from '../worker/shares.mjs';
import { challengePage } from '../worker/challenges.mjs';
import { landingPage } from '../worker/site.mjs';
import { OG_JPG } from '../worker/og.mjs';
import { d1 } from './d1-fixture.mjs';

const origin = 'https://cap-duel.example';
// A fake JPEG: the right magic bytes and a plausible size are all the server checks.
const jpeg = (size = 4000) => { const b = new Uint8Array(size); b.set([0xFF,0xD8,0xFF,0xE0]); return Buffer.from(b).toString('base64'); };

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
