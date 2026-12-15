// Coin avatars (0.9.5) and the extras every API answer carries.
import { ApiError } from '../../server/util.mjs';

/** Emblems anyone can pick, and the ones a badge unlocks. The app draws them; the server only checks the choice. */
export const FREE_EMBLEMS = ['rocket','moon','bolt','wave','bull','whale','chart','planet','eye','cards','swords','star'];
export const BADGE_EMBLEMS = {crown:'meme_lord', flame:'on_fire', trophy:'podium', gem:'genesis'};
export const PLATES = ['signal','teal','pink','bronze','foil','mat'];

/** {emblem, plate} sets the coin; {emblem:null} goes back to the one worked out from the wallet. */
export async function setAvatar(db, address, body, heldBadges) {
  const {emblem, plate} = body ?? {};
  if (emblem === null) {
    await db.prepare('UPDATE profiles SET avatar=NULL WHERE address=?').bind(address).run();
    return;
  }
  const badge = BADGE_EMBLEMS[emblem];
  if (!FREE_EMBLEMS.includes(emblem) && !badge) throw new ApiError(400, 'invalid_avatar', 'Pick one of the emblems.');
  if (!PLATES.includes(plate)) throw new ApiError(400, 'invalid_avatar', 'Pick one of the colors.');
  if (badge && !(await heldBadges()).includes(badge)) throw new ApiError(403, 'avatar_locked', 'Earn the badge to unlock this emblem.');
  await db.prepare('UPDATE profiles SET avatar=? WHERE address=?').bind(`${emblem}:${plate}`, address).run();
}

// The share of players holding each badge, in whole percent, worked out from the badges saved with every
// profile. The count reads every profile and every badge in it, and every answer with a profile carries
// the result, so it is taken every six hours and kept in one row (badge_rarity): an answer costs one row
// read, and nothing while this instance remembers the row (five minutes). Until the final round each
// server instance counted for itself every five minutes: 1,600 rows a time with 120 players, 73,000 rows
// in the first hour of testing. Hourly it was still 13 rows a player an hour, whoever was playing; the
// shares move by a percent or two in a day.
const RARITY_TTL = 5 * 60 * 1000;
export const RARITY_STALE = 6 * 60 * 60 * 1000;
let rarityCache = {at:0, value:null};
const remembered = now => rarityCache.value && now >= rarityCache.at && now - rarityCache.at < RARITY_TTL;
const parsed = text => { try { const value = JSON.parse(text); return value && typeof value === 'object' ? value : null; } catch { return null; } };
export async function badgeRarity(db, now = Date.now()) {
  if (remembered(now)) return rarityCache.value;
  const stored = await db.prepare('SELECT at, value FROM badge_rarity WHERE id=1').first();
  let value = stored && now >= stored.at && now - stored.at < RARITY_STALE ? parsed(stored.value) : null;
  if (!value) {
    const [rows, total] = await Promise.all([
      db.prepare("SELECT j.value AS id, COUNT(*) AS n FROM profiles p, json_each(p.badges) j WHERE p.badges IS NOT NULL AND p.badges<>'[]' GROUP BY j.value").all(),
      db.prepare("SELECT COUNT(*) AS n FROM profiles WHERE badges IS NOT NULL AND badges<>'[]'").first(),
    ]);
    const players = Math.max(1, total?.n ?? 0);
    value = Object.fromEntries(rows.results.map(r => [r.id, Math.min(100, Math.max(1, Math.round(100 * r.n / players)))]));
    await db.prepare('INSERT INTO badge_rarity(id,at,value) VALUES(1,?,?) ON CONFLICT(id) DO UPDATE SET at=excluded.at, value=excluded.value')
      .bind(now, JSON.stringify(value)).run();
  }
  rarityCache = {at:now, value};
  return value;
}

const BASE58 = /^[1-9A-HJ-NP-Za-km-z]{32,44}$/;
// The badges an app before 0.9.5 (versionCode 17) knows. It sends no version, and it would count the
// new ones against its list of eleven, so it gets only these.
export const FIRST_BADGES = new Set(['first','perfect','on_fire','streak_3','streak_7','podium','meme_lord','quick_draw','endless_10','rival','genesis']);
export const BADGES_CLIENT = 17;

/**
 * Adds to an API answer what the app draws next to a player: the picked coin (avatar: "emblem:plate"
 * or null) on every object with an address, and the badge rarity on every profile. One query each.
 */
export async function enrich(db, value, {client = 0} = {}) {
  const legacy = client < BADGES_CLIENT;
  if (!value || typeof value !== 'object') return value;
  const players = [], profiles = [];
  const walk = (node, depth) => {
    if (!node || typeof node !== 'object' || depth > 6) return;
    if (Array.isArray(node)) { node.forEach(item => walk(item, depth + 1)); return; }
    if (typeof node.address === 'string' && BASE58.test(node.address)) players.push(node);
    if (Array.isArray(node.badges) && legacy) node.badges = node.badges.filter(id => FIRST_BADGES.has(id));
    else if (Array.isArray(node.badges) && node.progress && typeof node.progress === 'object') profiles.push(node);
    for (const key in node) if (node[key] && typeof node[key] === 'object') walk(node[key], depth + 1);
  };
  walk(value, 0);
  const addresses = [...new Set(players.map(p => p.address))];
  const avatars = new Map();
  for (let i = 0; i < addresses.length; i += 90) {
    const chunk = addresses.slice(i, i + 90);
    const rows = await db.prepare(`SELECT address, avatar FROM profiles WHERE avatar IS NOT NULL AND address IN (${chunk.map(() => '?').join(',')})`)
      .bind(...chunk).all();
    rows.results.forEach(r => avatars.set(r.address, r.avatar));
  }
  players.forEach(p => { if (!('avatar' in p)) p.avatar = avatars.get(p.address) ?? null; });
  if (profiles.length) {
    const rarity = await badgeRarity(db);
    profiles.forEach(p => { p.rarity = rarity; });
  }
  return value;
}
