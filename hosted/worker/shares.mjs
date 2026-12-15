// Shared results (0.9.2): every share carries a link to a page for that game, and the link
// unfurls on X and Telegram with the preview picture the app drew. Free and Meme only games
// link to their challenge (same five pairs); Daily Duels and Endless runs get a page of their own.
import { ApiError, daysBetween } from '../../server/util.mjs';
import { pageShell } from './site.mjs';
import { createChallenge, challengeCode } from './challenges.mjs';

/** Daily Duel #1 was played on 10 Dec 2026; the number counts UTC days from there. */
export const FIRST_DAILY = '2026-12-10';
export const dailyNumber = day => Math.round(daysBetween(FIRST_DAILY, day.slice(0,10))) + 1;
export const STORE_URL = 'solanadappstore://details?id=com.cooper.capduel';
/** Opens the installed app; without it Chrome falls back to the page with the download links. */
export const openAppIntent = origin =>
  `intent://open#Intent;scheme=capduel;package=com.cooper.capduel;S.browser_fallback_url=${encodeURIComponent(origin + '/')};end`;
// The preview is the 1200x630 JPEG the app draws (75-80 KB each so far); anything else is refused. Until 0.9.6
// any file up to 400 KB that began like a JPEG was kept, with no limit per wallet, and could be swapped at any
// time: a script could fill the database, or change the picture under a link already posted next to @0xC00per.
export const CARD_MAX_BYTES = 150 * 1024, CARD_WIDTH = 1200, CARD_HEIGHT = 630;
/** A wallet keeps the pictures of its last 20 shared games; older links unfurl with the site's own picture. */
export const CARDS_KEPT = 20;
/** A game's picture can be sent again (a second tap on Share) for ten minutes after the first one. */
export const CARD_REPLACE_MS = 10 * 60_000;
// The limit of 20 is per wallet, and wallets are free: a hundred of them could have filled the database's
// 500 MB with pictures (audit, 15 Dec). So new pictures also have a budget for everyone together by UTC day
// (the first week saw 23 in all), and the cron keeps the newest CARDS_TOTAL of the last CARD_DAYS days.
// A share over the budget still gets its link; the link unfurls with the site's own picture.
export const CARDS_A_DAY = 300, CARDS_TOTAL = 2000, CARD_DAYS = 30;
const CARDS_LIMIT = 'cards';

/** The cron's daily tidy-up of share pictures (see CARDS_A_DAY). */
export const tidyCards = (db, now, total = CARDS_TOTAL) => db.prepare(`DELETE FROM share_cards WHERE created<?1
  OR game_id IN (SELECT game_id FROM share_cards ORDER BY created DESC, game_id LIMIT -1 OFFSET ${Number(total)})`)
  .bind(new Date(Date.parse(now) - CARD_DAYS * 86_400_000).toISOString()).run();

/**
 * {width, height} from a JPEG's frame header, or null when the bytes are not a JPEG laid out as an encoder
 * writes one: the start marker, segments with a length, one frame header, then the picture data up to the end
 * marker. The first check read only as far as the frame header, so a 1200x630 header with anything after it
 * passed, and so did a file whose made-up segment (FF 00 with a length, which no decoder skips) hid a
 * picture of another size.
 */
export function jpegSize(bytes) {
  const end = bytes.length;
  if (end < 4 || bytes[0] !== 0xFF || bytes[1] !== 0xD8 || bytes[end - 2] !== 0xFF || bytes[end - 1] !== 0xD9) return null;
  let size = null;
  for (let i = 2; i + 8 < end;) {
    if (bytes[i] !== 0xFF) return null;
    const marker = bytes[i + 1];
    if (marker === 0xFF) { i++; continue; }                                         // padding before a marker
    // Before the picture data every marker is C0 or above and has a length. FF 00 is a stuffed data byte,
    // 01-BF are reserved, D0-D9 (restart, start, end) do not belong here.
    if (marker < 0xC0 || (marker >= 0xD0 && marker <= 0xD9)) return null;
    const length = bytes[i + 2] << 8 | bytes[i + 3];
    if (length < 2) return null;
    if (marker === 0xDA) return size;                                               // picture data: there must be a frame before it
    // SOF0-SOF15 carry the size; C4, C8 and CC in that range are tables, not frames.
    if (marker <= 0xCF && marker !== 0xC4 && marker !== 0xC8 && marker !== 0xCC) {
      if (size) return null;                                                        // one frame only
      size = {height:bytes[i + 5] << 8 | bytes[i + 6], width:bytes[i + 7] << 8 | bytes[i + 8]};
    }
    i += 2 + length;
  }
  return null;
}

const ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
const newCode = () => [...crypto.getRandomValues(new Uint8Array(6))].map(b => ALPHABET[b % ALPHABET.length]).join('');
const escape = text => String(text).replace(/[&<>"']/g, ch => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[ch]));
const shortAddress = address => address.slice(0, 4) + '…' + address.slice(-4);
const nameJoin = `LEFT JOIN player_names n ON n.address=g.address AND (n.valid_until IS NULL OR n.valid_until>?)`;

function decodeCard(card) {
  if (card == null) return null;
  if (typeof card !== 'string' || card.length > Math.ceil(CARD_MAX_BYTES * 4 / 3) + 4) throw new ApiError(400, 'invalid_card', 'Invalid preview picture.');
  let bytes;
  try { bytes = Uint8Array.from(atob(card), c => c.charCodeAt(0)); }
  catch { throw new ApiError(400, 'invalid_card', 'Invalid preview picture.'); }
  const size = bytes.length >= 1000 && bytes.length <= CARD_MAX_BYTES ? jpegSize(bytes) : null;
  if (size?.width !== CARD_WIDTH || size.height !== CARD_HEIGHT) throw new ApiError(400, 'invalid_card', 'Invalid preview picture.');
  return bytes;
}

/**
 * POST /v1/games/:id/share {card?: base64 JPEG}: the link for one of the caller's finished games,
 * made once and reused. Free and Meme only games share their challenge link.
 */
export async function shareGame(db, gameId, address, body, now, origin) {
  const game = await db.prepare('SELECT id,mode,kind,finished FROM games WHERE id=? AND address=?').bind(gameId, address).first();
  if (!game) throw new ApiError(404, 'not_found', 'Not found.');
  if (!game.finished) throw new ApiError(400, 'not_finished', 'Finish the game first.');
  const card = decodeCard(body?.card);
  if (card) {
    // created stays the time of the first picture, so the ten minutes do not start again with each one.
    // A game's first picture counts against the day's budget before it is stored (the count is taken first,
    // so the insert compares with <=); sending a game's picture again does not count.
    const day = now.slice(0, 10);
    await db.batch([
      db.prepare(`INSERT INTO daily_limits(day,name,used) SELECT ?1,'${CARDS_LIMIT}',1 WHERE NOT EXISTS(SELECT 1 FROM share_cards WHERE game_id=?2)
        ON CONFLICT(day,name) DO UPDATE SET used=used+1`).bind(day, gameId),
      db.prepare(`INSERT INTO share_cards(game_id,address,image,created)
        SELECT ?1,?2,?3,?4 WHERE EXISTS(SELECT 1 FROM share_cards WHERE game_id=?1)
          OR coalesce((SELECT used FROM daily_limits WHERE day=?6 AND name='${CARDS_LIMIT}'),0)<=${CARDS_A_DAY}
        ON CONFLICT(game_id) DO UPDATE SET image=excluded.image WHERE share_cards.created>?5`)
        .bind(gameId, address, card, now, new Date(Date.parse(now) - CARD_REPLACE_MS).toISOString(), day),
      db.prepare(`DELETE FROM share_cards WHERE address=?1 AND game_id NOT IN
        (SELECT game_id FROM share_cards WHERE address=?1 ORDER BY created DESC, game_id LIMIT ${CARDS_KEPT})`).bind(address),
    ]);
  }
  if (game.mode === 'free' && game.kind !== 'endless') {
    const link = await createChallenge(db, gameId, address, now, origin);
    return {url:link.url, code:link.code, challenge:true};
  }
  const existing = () => db.prepare('SELECT code FROM game_shares WHERE game_id=?').bind(gameId).first();
  for (let attempt = 0; attempt < 5; attempt++) {
    const found = await existing();
    if (found) return {url:`${origin}/s/${found.code}`, code:found.code, challenge:false};
    await db.prepare('INSERT OR IGNORE INTO game_shares(code,game_id,address,created) VALUES(?,?,?,?)')
      .bind(newCode(), gameId, address, now).run();
  }
  throw new ApiError(503, 'share_unavailable', 'Could not make a link. Please try again.');
}

/** GET /c/CODE/card.jpg and /s/CODE/card.jpg: the preview picture, or null when there is none. */
export async function cardImage(db, kind, rawCode) {
  let code;
  try { code = challengeCode(rawCode); } catch { return null; }
  const table = kind === 'c' ? 'duel_challenges' : 'game_shares';
  const row = await db.prepare(`SELECT s.image FROM ${table} x JOIN share_cards s ON s.game_id=x.game_id WHERE x.code=?`).bind(code).first();
  if (!row?.image) return null;
  return row.image instanceof Uint8Array ? row.image : new Uint8Array(row.image);
}

/** Link-preview tags for a page; [image] is an absolute URL. */
export const previewOf = (origin, image) => ({image: image ?? `${origin}/og.jpg`});

/** /s/CODE: a shared Daily Duel or Endless run, with the way in for whoever opens it. */
export async function sharePage(db, rawCode, now, release, origin) {
  let code;
  try { code = challengeCode(rawCode); } catch { code = null; }
  const row = code ? await db.prepare(`SELECT g.address,g.score,g.points,g.mode,g.kind,g.day,n.label,
      (SELECT 1 FROM share_cards s WHERE s.game_id=g.id) AS card
    FROM game_shares x JOIN games g ON g.id=x.game_id ${nameJoin} WHERE x.code=?`).bind(Date.parse(now), code).first() : null;
  if (!row) {
    return {status:404, html:pageShell('Cap Duel — link not found', `<h1>Link not found</h1>
<p class="lead">This link is broken or was never made.</p><a class="btn" href="/">Get Cap Duel</a>`, 'Cap Duel', previewOf(origin))};
  }
  // As in the app: a .skr name stands as it is, a nickname gets an @.
  const name = escape(row.label ? (row.label.endsWith('.skr') ? row.label : '@' + row.label) : shortAddress(row.address));
  const endless = row.kind === 'endless';
  const title = endless ? `${name}: ${row.score} in a row on Cap Duel` : `${name} scored ${row.score}/5 on Daily Duel #${dailyNumber(row.day)}`;
  // A Daily Duel link outlives its day: the next day those five duels can't be played any more, so the page
  // stops saying "today" and "beat it" and points at the duel of the day it is opened on.
  const sameDay = row.day.slice(0, 10) === now.slice(0, 10);
  const lead = endless
    ? 'Endless: which market cap is bigger, until the first miss. Can you go further?'
    : sameDay ? `${row.points} points. Every player gets the same five market-cap duels today, ten seconds each. Can you beat it?`
    : `${row.points} points on Daily Duel #${dailyNumber(row.day)}. A new Daily Duel is dealt every day at 00:00 UTC: the same five market-cap duels for every player.`;
  const description = endless ? `${row.score} in a row on Cap Duel Endless. Can you go further?`
    : sameDay ? `${row.score}/5 on today's Daily Duel. Can you beat it?` : `${row.score}/5 on Daily Duel #${dailyNumber(row.day)}. Play today’s.`;
  return {status:200, html:pageShell(title, `
<section class="hero"><div>
<p class="muted">${endless ? 'Endless run' : 'Daily Duel #' + dailyNumber(row.day)} · code ${code}</p>
<h1>${title}</h1>
<p class="lead">${lead}</p>
<a class="btn" href="${escape(openAppIntent(origin))}">${endless ? 'Play Endless' : 'Play today’s Daily Duel'}</a>
<a class="btn ghost" href="${STORE_URL}">Get it on Solana dApp Store</a>
<p class="muted"><a href="/cap-duel.apk" download>Or download the APK v${escape(release)}</a>. Cap Duel is a free market-cap guessing game for Solana Seeker. No purchases, no bets.</p></div></section>`,
    description, previewOf(origin, row.card ? `${origin}/s/${code}/card.jpg` : null))};
}
