// Challenge a friend: a finished free game becomes a link. A friend who opens it plays the
// same five pairs on the same snapshot, and both see each other's score. A link lives 7 days
// and each friend can take it once.
import { ApiError } from '../../server/util.mjs';
import { pageShell } from './site.mjs';
import { lookup, skrLabel } from './identity.mjs';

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

/**
 * Everyone a challenge went to by name (0.9.4), newest first, and where each one stands:
 * played (with the score), declined, expired, playing (a game started) or waiting.
 */
async function invitesOf(db, rows, now) {
  const invites = new Map(rows.map(r => [r.code, []]));
  if (!rows.length) return invites;
  const expires = new Map(rows.map(r => [r.code, r.expires]));
  const found = (await db.prepare(`SELECT i.code,i.to_address,i.created,i.declined,n.label,m.finished,m.score,m.points,
      (m.id IS NOT NULL) AS started
    FROM challenge_invites i ${nameFor('i.to_address')}
    LEFT JOIN games m ON m.challenge=i.code AND m.address=i.to_address
    WHERE i.code IN (${rows.map(() => '?').join(',')}) ORDER BY i.created DESC, i.rowid DESC`)
    .bind(Date.parse(now), ...rows.map(r => r.code)).all()).results;
  for (const r of found) {
    const status = r.finished ? 'played' : r.declined ? 'declined' : expires.get(r.code) <= now ? 'expired'
      : r.started ? 'playing' : 'waiting';
    invites.get(r.code).push({address:r.to_address, displayName:r.label ?? null, sentAt:r.created, status,
      score:r.finished ? r.score : null, points:r.finished ? r.points : null, finishedAt:r.finished ?? null, declinedAt:r.declined ?? null});
  }
  return invites;
}

/** The challenges the caller has sent, newest first, with every friend's result and who each one went to. */
export async function myChallenges(db, address, now, origin) {
  const rows = (await db.prepare(`SELECT c.code,c.created,c.expires,g.score,g.points,g.kind FROM duel_challenges c
    JOIN games g ON g.id=c.game_id WHERE c.address=? ORDER BY c.created DESC LIMIT 20`).bind(address).all()).results;
  const [plays, invites] = await Promise.all([playsOf(db, rows.map(r => r.code), now), invitesOf(db, rows, now)]);
  return {challenges:rows.map(r => ({code:r.code, url:linkOf(origin, r.code), kind:r.kind, createdAt:r.created, expiresAt:r.expires,
    expired:r.expires <= now, score:r.score, points:r.points, plays:plays.get(r.code), invites:invites.get(r.code)}))};
}

// Challenge by name: the sender types a friend's .skr (or a nickname from the board, or taps a
// player there). The friend sees it on the home screen and in an hourly notification; the
// link still works for everyone else. Limits keep it friendly: 10 a day, one open per friend.
export const INVITES_PER_DAY = 10;
const nameFor = column => `LEFT JOIN player_names n ON n.address=${column} AND (n.valid_until IS NULL OR n.valid_until>?)`;

/** The player behind a friend's name: a name already on the board, else the owner of a .skr on mainnet who has played. */
async function findFriend(db, {to, toAddress} = {}, now, rpcUrl, resolve) {
  const time = Date.parse(now);
  if (typeof toAddress === 'string' && toAddress) {
    const row = await db.prepare(`SELECT p.address,n.label FROM profiles p ${nameFor('p.address')} WHERE p.address=?`)
      .bind(time, toAddress).first();
    if (!row) throw new ApiError(404, 'friend_not_playing', 'This player has not played Cap Duel yet.');
    return row;
  }
  if (typeof to !== 'string' || !to.trim()) throw new ApiError(400, 'invalid_friend', 'Enter your friend’s .skr name.');
  let name = to.trim().replace(/^@/, '');
  const skr = name.toLowerCase().endsWith('.skr');
  if (skr) name = skrLabel(name);
  const known = await db.prepare('SELECT address,label FROM player_names WHERE label=? AND (valid_until IS NULL OR valid_until>?)')
    .bind(name, time).first();
  if (known) return known;
  if (!skr) throw new ApiError(404, 'friend_not_found', `No player goes by ${name}. Check the spelling, or send a link instead.`);
  const proof = await resolve(name, rpcUrl);
  if (!proof?.owner || (proof.expiresAt != null && Number(proof.expiresAt) * 1000 <= time)) {
    throw new ApiError(404, 'skr_not_found', `${name} is not a registered .skr name.`);
  }
  // A player who hides their Seeker ID behind a nickname can't be found by it (0.9.1, privacy):
  // the answer is the same as for a .skr that has never played.
  const player = await db.prepare(`SELECT address FROM profiles p WHERE address=? AND (seeker_id IS NULL OR seeker_id<>?
    OR EXISTS(SELECT 1 FROM player_names n WHERE n.address=p.address AND n.label=p.seeker_id))`).bind(proof.owner, name).first();
  if (!player) throw new ApiError(404, 'friend_not_playing', `${name} hasn’t played Cap Duel yet. Send them a link instead.`);
  return {address:proof.owner, label:name};
}

/** One open challenge per friend and INVITES_PER_DAY a day. */
async function checkInvite(db, address, to, who, now) {
  const open = await db.prepare(`SELECT 1 AS x FROM challenge_invites i JOIN duel_challenges c ON c.code=i.code
    WHERE i.from_address=? AND i.to_address=? AND c.expires>? AND i.declined IS NULL
      AND NOT EXISTS(SELECT 1 FROM games g WHERE g.challenge=i.code AND g.address=i.to_address AND g.finished IS NOT NULL)`)
    .bind(address, to, now).first();
  if (open) throw new ApiError(409, 'invite_open', `${who} hasn’t played your last challenge yet. Wait for their score.`);
  const sent = await db.prepare('SELECT COUNT(*) AS n FROM challenge_invites WHERE from_address=? AND created>?').bind(address, dayBefore(now)).first();
  if (sent.n >= INVITES_PER_DAY) throw inviteLimit();
}
const dayBefore = now => new Date(Date.parse(now) - 86400000).toISOString();
const inviteLimit = () => new ApiError(429, 'invite_limit', `You can send ${INVITES_PER_DAY} challenges a day. Try again tomorrow.`);

/**
 * Finds the friend to challenge before the game is played ({to}: .skr name or nickname),
 * with the same checks a send makes, so a typo or a friend without Cap Duel shows up front.
 */
export async function friendFor(db, address, body, now, rpcUrl, resolve = lookup) {
  const friend = await findFriend(db, body, now, rpcUrl, resolve);
  if (friend.address === address) throw new ApiError(400, 'own_invite', 'That’s you. Enter a friend’s name.');
  await checkInvite(db, address, friend.address, friend.label ?? 'Your friend', now);
  return {friend:{address:friend.address, displayName:friend.label ?? null}};
}

/**
 * Sends one of the caller's finished free games to a friend by name ({to}) or by wallet ({toAddress}).
 * The friend gets the same challenge code a link would carry, so either way they play the same five pairs.
 */
export async function inviteFriend(db, gameId, address, body, now, origin, rpcUrl, resolve = lookup) {
  const friend = await findFriend(db, body, now, rpcUrl, resolve);
  if (friend.address === address) throw new ApiError(400, 'own_invite', 'That’s you. Enter a friend’s name.');
  const link = await createChallenge(db, gameId, address, now, origin);
  const label = friend.label ?? null;
  const who = label ?? 'Your friend';
  const reply = {...link, friend:{address:friend.address, displayName:label}};
  const same = await db.prepare('SELECT declined FROM challenge_invites WHERE code=? AND to_address=?').bind(link.code, friend.address).first();
  if (same?.declined) throw new ApiError(409, 'friend_declined', `${who} passed on this challenge. Play a new game to challenge them again.`);
  if (same) return reply;
  const played = await db.prepare('SELECT 1 AS x FROM games WHERE challenge=? AND address=?').bind(link.code, friend.address).first();
  if (played) throw new ApiError(409, 'friend_played', `${who} already took this challenge.`);
  await checkInvite(db, address, friend.address, who, now);
  // The day's limit is checked again inside the insert: a batch of sends started together all passed the
  // check above before any of them was stored, and one wallet could fill a friend's list.
  const stored = await db.prepare(`INSERT OR IGNORE INTO challenge_invites(code,from_address,to_address,created)
    SELECT ?1,?2,?3,?4 WHERE (SELECT COUNT(*) FROM challenge_invites WHERE from_address=?2 AND created>?5)<${INVITES_PER_DAY}`)
    .bind(link.code, address, friend.address, now, dayBefore(now)).run();
  if (!stored.meta.changes && !await db.prepare('SELECT 1 AS x FROM challenge_invites WHERE code=? AND to_address=?').bind(link.code, friend.address).first()) {
    throw inviteLimit();
  }
  return reply;
}

/** Challenges sent to the caller by name that are still open (not expired, finished or declined), newest first. */
export async function incomingChallenges(db, address, now, limit = 10) {
  const rows = (await db.prepare(`SELECT i.code,i.from_address,i.created,c.expires,g.score,g.points,g.kind,n.label,
      (SELECT m.id FROM games m WHERE m.challenge=i.code AND m.address=i.to_address) AS game_id
    FROM challenge_invites i JOIN duel_challenges c ON c.code=i.code JOIN games g ON g.id=c.game_id
    ${nameFor('i.from_address')}
    WHERE i.to_address=? AND c.expires>? AND i.declined IS NULL
      AND NOT EXISTS(SELECT 1 FROM games m WHERE m.challenge=i.code AND m.address=i.to_address AND m.finished IS NOT NULL)
    ORDER BY i.created DESC LIMIT ?`).bind(Date.parse(now), address, now, limit).all()).results;
  return rows.map(r => ({code:r.code, kind:r.kind, sentAt:r.created, expiresAt:r.expires, gameId:r.game_id ?? null,
    from:{address:r.from_address, displayName:r.label ?? null, score:r.score, points:r.points}}));
}

/**
 * "Decline" on a challenge a friend sent you by name (0.9.4): it leaves your list and the
 * notifications, the sender sees "Declined" and may send you a new one. A started or
 * finished game can't be declined. The link itself keeps working, as links always do.
 */
export async function declineChallenge(db, rawCode, address, now) {
  const code = challengeCode(rawCode);
  const invite = await db.prepare('SELECT declined FROM challenge_invites WHERE code=? AND to_address=?').bind(code, address).first();
  if (!invite) throw notFound();
  if (!invite.declined) {
    const game = await db.prepare('SELECT finished FROM games WHERE challenge=? AND address=?').bind(code, address).first();
    if (game) throw new ApiError(409, game.finished ? 'challenge_played' : 'challenge_started',
      game.finished ? 'You already took this challenge.' : 'You started this challenge. Finish your game instead.');
    await db.prepare('UPDATE challenge_invites SET declined=? WHERE code=? AND to_address=? AND declined IS NULL').bind(now, code, address).run();
  }
  return {code, declined:true};
}

/** Friends' finished plays of the caller's challenges in the last week, newest first: "X beat your score". */
export async function challengeResults(db, address, now, limit = 10) {
  const since = new Date(Date.parse(now) - CHALLENGE_DAYS * 86400000).toISOString();
  const rows = (await db.prepare(`SELECT c.code,g.address,g.score,g.points,g.finished,n.label,o.points AS own_points
    FROM duel_challenges c JOIN games o ON o.id=c.game_id JOIN games g ON g.challenge=c.code ${nameJoin}
    WHERE c.address=? AND g.finished>? ORDER BY g.finished DESC LIMIT ?`).bind(Date.parse(now), address, since, limit).all()).results;
  return rows.map(r => ({code:r.code, ...player(r), finishedAt:r.finished, ownPoints:r.own_points, beat:r.points > r.own_points}));
}

/**
 * The players the caller last traded challenges with, newest first: whose challenge they took (by link or by
 * name), who took one of theirs, who they sent one to and who sent them one. The "Challenge a friend" sheet
 * offers them for a one-tap send. Each part reads only a few of the caller's own latest rows.
 */
export async function recentRivals(db, address, now, limit = 4) {
  const rows = (await db.prepare(`SELECT x.address, n.label, MAX(x.at) AS at FROM (
      SELECT * FROM (SELECT c.address AS address, g.started AS at FROM games g JOIN duel_challenges c ON c.code=g.challenge
        WHERE g.address=?2 AND g.challenge IS NOT NULL ORDER BY g.started DESC LIMIT 12)
      UNION ALL SELECT * FROM (SELECT g.address, g.started FROM (SELECT code FROM duel_challenges WHERE address=?2 ORDER BY created DESC LIMIT 12) c
        JOIN games g ON g.challenge=c.code ORDER BY g.started DESC LIMIT 12)
      UNION ALL SELECT * FROM (SELECT to_address, created FROM challenge_invites WHERE from_address=?2 ORDER BY created DESC LIMIT 12)
      UNION ALL SELECT * FROM (SELECT from_address, created FROM challenge_invites WHERE to_address=?2 ORDER BY created DESC LIMIT 12)
    ) x LEFT JOIN player_names n ON n.address=x.address AND (n.valid_until IS NULL OR n.valid_until>?1)
    WHERE x.address<>?2 GROUP BY x.address ORDER BY at DESC, x.address LIMIT ?3`)
    .bind(Date.parse(now), address, limit).all()).results;
  return rows.map(r => ({address:r.address, displayName:r.label ?? null}));
}

/**
 * What the hourly check in the app asks for: challenges waiting for you and friends' new results.
 * withRivals (0.9.6, the "Challenge a friend" sheet asks with ?rivals=1) adds the recent rivals.
 */
export async function inbox(db, address, now, withRivals = false) {
  const [incoming, results, rivals] = await Promise.all([incomingChallenges(db, address, now, 10), challengeResults(db, address, now),
    withRivals ? recentRivals(db, address, now) : undefined]);
  return {incoming, results, rivals};
}

const escape = text => String(text).replace(/[&<>"']/g, ch => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[ch]));
const shortAddress = address => address.slice(0, 4) + '…' + address.slice(-4);

/**
 * The web page behind a challenge link. With Cap Duel installed the link opens the app
 * directly (Android App Links); otherwise this page offers the app and an "Open" button.
 */
export async function challengePage(db, rawCode, now, release, origin = '') {
  let code;
  try { code = challengeCode(rawCode); } catch { code = null; }
  const row = code ? await db.prepare(`SELECT c.expires,g.address,g.score,g.points,g.kind,n.label,
      (SELECT 1 FROM share_cards s WHERE s.game_id=g.id) AS card FROM duel_challenges c
    JOIN games g ON g.id=c.game_id ${nameJoin} WHERE c.code=?`).bind(Date.parse(now), code).first() : null;
  const preview = {image: row?.card ? `${origin}/c/${code}/card.jpg` : `${origin}/og.jpg`};
  if (!row) {
    return {status:404, html:pageShell('Cap Duel — challenge not found', `<h1>Challenge not found</h1>
<p class="lead">This link is broken or was never created. Ask your friend to send it again.</p>
<a class="btn" href="/">Get Cap Duel</a>`, 'Cap Duel challenge', preview)};
  }
  // As in the app: a .skr name stands as it is, a nickname gets an @.
  const name = escape(row.label ? (row.label.endsWith('.skr') ? row.label : '@' + row.label) : shortAddress(row.address));
  const expired = row.expires <= now;
  const kind = row.kind === 'meme' ? 'Meme only' : 'Free play';
  const intent = `intent://c/${code}#Intent;scheme=capduel;package=com.cooper.capduel;end`;
  return {status:200, html:pageShell(`${name} challenges you on Cap Duel`, `
<section class="hero"><div>
<p class="muted">${kind} challenge · code ${code}</p>
<h1>${name} scored ${row.score}/5</h1>
<p class="lead">${row.points} points. Same five token duels, ten seconds each: can you beat it?</p>
${expired ? '<p class="lead"><b>This challenge has expired.</b> Ask for a new one.</p>' :
  `<a class="btn" href="${intent}">Open in Cap Duel</a>`}
<a class="btn ghost" href="solanadappstore://details?id=com.cooper.capduel">Get it on Solana dApp Store</a>
<p class="muted"><a href="/cap-duel.apk" download>Or download the APK v${escape(release)}</a>. Cap Duel is a free market-cap guessing game for Solana Seeker. No purchases, no bets.</p></div></section>`,
    `${name} scored ${row.score}/5 on Cap Duel. Can you beat it?`, preview)};
}
