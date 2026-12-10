// Challenge a friend: a finished free game becomes a link. A friend who opens it plays the
// same five pairs on the same snapshot, and both see each other's score. A link lives 7 days
// and each friend can take it once.
import { ApiError } from '../../server/util.mjs';
import { pageShell } from './site.mjs';

export const CHALLENGE_DAYS = 7;
const ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
const notFound = () => new ApiError(404, 'not_found', 'Challenge not found.');
const nameJoin = `LEFT JOIN player_names n ON n.address=g.address AND (n.valid_until IS NULL OR n.valid_until>?)`;

export function challengeCode(value) {
  const code = typeof value === 'string' ? value.trim().toUpperCase() : '';
  if (!/^[A-HJ-NP-Z2-9]{6}$/.test(code)) throw new ApiError(400, 'invalid_challenge_code', 'Invalid challenge code.');
  return code;
}

function newCode() {
  const bytes = crypto.getRandomValues(new Uint8Array(6));
  return [...bytes].map(b => ALPHABET[b % ALPHABET.length]).join('');
}

const linkOf = (origin, code) => `${origin}/c/${code}`;
const player = row => ({address:row.address, displayName:row.label ?? null, score:row.score, points:row.points});

/** Turns one of the caller's finished free games (Classic or Meme only) into a challenge link. */
export async function createChallenge(db, gameId, address, now, origin) {
  const game = await db.prepare('SELECT * FROM games WHERE id=? AND address=?').bind(gameId, address).first();
  if (!game) throw new ApiError(404, 'not_found', 'Not found.');
  if (!game.finished || game.mode !== 'free' || game.kind === 'endless') {
    throw new ApiError(400, 'not_challengeable', 'Only a finished free game can become a challenge.');
  }
  const expires = new Date(Date.parse(now) + CHALLENGE_DAYS * 86400000).toISOString();
  const existing = () => db.prepare('SELECT code,expires FROM duel_challenges WHERE game_id=?').bind(gameId).first();
  for (let attempt = 0; attempt < 5; attempt++) {
    const found = await existing();
    if (found) return {code:found.code, url:linkOf(origin, found.code), expiresAt:found.expires};
    await db.prepare(`INSERT OR IGNORE INTO duel_challenges(code,game_id,address,created,expires) VALUES(?,?,?,?,?)`)
      .bind(newCode(), gameId, address, now, expires).run();
  }
  throw new ApiError(503, 'challenge_unavailable', 'Could not create a challenge. Please try again.');
}

/** The sender's score, shown to the friend during and after a challenge game. */
export async function rivalOf(db, code, now) {
  const row = await db.prepare(`SELECT g.address,g.score,g.points,n.label FROM duel_challenges c JOIN games g ON g.id=c.game_id
    ${nameJoin} WHERE c.code=?`).bind(Date.parse(now), code).first();
  return row ? {code, rival:player(row)} : null;
}

async function playsOf(db, codes, now) {
  if (!codes.length) return new Map();
  const rows = (await db.prepare(`SELECT g.challenge,g.address,g.score,g.points,g.finished,n.label FROM games g ${nameJoin}
    WHERE g.challenge IN (${codes.map(() => '?').join(',')}) AND g.finished IS NOT NULL ORDER BY g.points DESC, g.finished`)
    .bind(Date.parse(now), ...codes).all()).results;
  const plays = new Map(codes.map(c => [c, []]));
  for (const row of rows) plays.get(row.challenge).push({...player(row), finishedAt:row.finished});
  return plays;
}

/** One challenge as the viewer sees it: who sent it, the score to beat, the viewer's own try and everyone's results. */
export async function challengeView(db, rawCode, viewer, now, origin) {
  const code = challengeCode(rawCode);
  const row = await db.prepare(`SELECT c.code,c.created,c.expires,g.address,g.score,g.points,g.kind,n.label
    FROM duel_challenges c JOIN games g ON g.id=c.game_id ${nameJoin} WHERE c.code=?`).bind(Date.parse(now), code).first();
  if (!row) throw notFound();
  const [mine, plays] = await Promise.all([
    db.prepare('SELECT id,finished,score,points FROM games WHERE challenge=? AND address=?').bind(code, viewer).first(),
    playsOf(db, [code], now),
  ]);
  return {code, url:linkOf(origin, code), kind:row.kind, createdAt:row.created, expiresAt:row.expires, expired:row.expires <= now,
    own:row.address === viewer, creator:player(row),
    played:mine ? {gameId:mine.id, status:mine.finished ? 'completed' : 'active', score:mine.score, points:mine.points} : null,
    plays:plays.get(code)};
}

/** The challenges the caller has sent, newest first, with every friend's result. */
export async function myChallenges(db, address, now, origin) {
  const rows = (await db.prepare(`SELECT c.code,c.created,c.expires,g.score,g.points,g.kind FROM duel_challenges c
    JOIN games g ON g.id=c.game_id WHERE c.address=? ORDER BY c.created DESC LIMIT 20`).bind(address).all()).results;
  const plays = await playsOf(db, rows.map(r => r.code), now);
  return {challenges:rows.map(r => ({code:r.code, url:linkOf(origin, r.code), kind:r.kind, createdAt:r.created, expiresAt:r.expires,
    expired:r.expires <= now, score:r.score, points:r.points, plays:plays.get(r.code)}))};
}

const escape = text => String(text).replace(/[&<>"']/g, ch => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[ch]));
const shortAddress = address => address.slice(0, 4) + '…' + address.slice(-4);

/**
 * The web page behind a challenge link. With Cap Duel installed the link opens the app
 * directly (Android App Links); otherwise this page offers the app and an "Open" button.
 */
export async function challengePage(db, rawCode, now, release) {
  let code;
  try { code = challengeCode(rawCode); } catch { code = null; }
  const row = code ? await db.prepare(`SELECT c.expires,g.address,g.score,g.points,g.kind,n.label FROM duel_challenges c
    JOIN games g ON g.id=c.game_id ${nameJoin} WHERE c.code=?`).bind(Date.parse(now), code).first() : null;
  if (!row) {
    return {status:404, html:pageShell('Cap Duel — challenge not found', `<h1>Challenge not found</h1>
<p class="lead">This link is broken or was never created. Ask your friend to send it again.</p>
<a class="btn" href="/">Get Cap Duel</a>`, 'Cap Duel challenge')};
  }
  const name = escape(row.label ? '@' + row.label : shortAddress(row.address));
  const expired = row.expires <= now;
  const kind = row.kind === 'meme' ? 'Meme only' : 'Classic';
  const intent = `intent://c/${code}#Intent;scheme=capduel;package=com.cooper.capduel;end`;
  return {status:200, html:pageShell(`${name} challenges you on Cap Duel`, `
<section class="hero"><div>
<p class="muted">${kind} challenge · code ${code}</p>
<h1>${name} scored ${row.score}/5</h1>
<p class="lead">${row.points} points. Same five token duels, ten seconds each: can you beat it?</p>
${expired ? '<p class="lead"><b>This challenge has expired.</b> Ask for a new one.</p>' :
  `<a class="btn" href="${intent}">Open in Cap Duel</a>`}
<a class="btn ghost" href="/cap-duel.apk" download>Get the app v${escape(release)}</a>
<p class="muted">Cap Duel is a free market-cap guessing game for Solana Seeker. No purchases, no bets.</p></div></section>`,
    `${name} scored ${row.score}/5 on Cap Duel. Can you beat it?`)};
}
