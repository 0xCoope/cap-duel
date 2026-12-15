import { createSolanaRpc } from '@solana/kit';
import { normalizeSkrName, resolveSkrDomain } from '@solana-mobile/skr-domain';
import { ApiError, transaction, nicknameAllowed, NAME_NOT_ALLOWED } from './util.mjs';

const day = 24 * 60 * 60 * 1000;
const rpc = createSolanaRpc(process.env.SOLANA_MAINNET_RPC_URL || 'https://api.mainnet-beta.solana.com');
export function lookupSkr(name) {
  return resolveSkrDomain(rpc, name, {abortSignal: AbortSignal.timeout(6500)});
}

// Local nicknames and .skr domains occupy separate namespaces. Only a current
// on-chain proof may populate a label ending in .skr.
export function nameService(db, clock, lookup = lookupSkr) {
  const remove = db.prepare('DELETE FROM player_names WHERE address=?');
  const save = db.prepare(`INSERT INTO player_names(address,label,valid_until,next_check) VALUES(?,?,?,?)
    ON CONFLICT(address) DO UPDATE SET label=excluded.label, valid_until=excluded.valid_until, next_check=excluded.next_check`);
  const labelOwner = db.prepare('SELECT address FROM player_names WHERE label=?');

  async function resolve(name) {
    try { return await lookup(name); }
    catch { throw new ApiError(503, 'skr_unavailable', 'Seeker verification is unavailable. Try again shortly.'); }
  }

  function validity(proof, now) {
    const expiry = proof.expiresAt == null ? Infinity : Number(proof.expiresAt) * 1000;
    const until = Math.min(now + day, expiry);
    return [until, Math.min(now + day / 4, until)];
  }

  async function update(address, value) {
    if (typeof value !== 'string') throw new ApiError(400, 'invalid_name', 'Enter a nickname or your .skr domain.');
    let label = value.trim();
    if (!label) {
      remove.run(address);
      return;
    }
    if (label.toLowerCase().endsWith('.skr')) {
      try { label = normalizeSkrName(label) + '.skr'; }
      catch { throw new ApiError(400, 'invalid_skr', 'Enter a valid .skr domain.'); }
      const domain = await resolve(label);
      const now = Date.parse(clock());
      if (!domain || domain.owner !== address || (domain.expiresAt != null && Number(domain.expiresAt) * 1000 <= now)) {
        throw new ApiError(422, 'skr_not_owned', 'This .skr domain does not belong to the connected wallet.');
      }
      transaction(db, () => {
        db.prepare('DELETE FROM player_names WHERE label=? AND address<>?').run(label,address);
        save.run(address, label, ...validity(domain, now));
      });
      return;
    }
    if (!/^[A-Za-z0-9][A-Za-z0-9_-]{1,19}$/.test(label)) {
      throw new ApiError(400, 'invalid_name', 'Use 2–20 letters, numbers, underscores or hyphens. Start with a letter or number.');
    }
    if (db.prepare('SELECT label FROM player_names WHERE address=?').get(address)?.label !== label && !nicknameAllowed(label)) {
      throw new ApiError(400, 'name_not_allowed', NAME_NOT_ALLOWED);
    }
    transaction(db, () => {
      const taken = labelOwner.get(label);
      if (taken && taken.address !== address) throw new ApiError(409,'name_taken','This nickname is already taken.');
      save.run(address,label,null,null);
    });
  }

  // Keep inactive players' names current too. Failed RPC reads retry later;
  // after valid_until the public query falls back to the wallet by itself.
  let refreshing = false;
  async function refreshDue() {
    if (refreshing) return;
    refreshing = true;
    try {
      const now = Date.parse(clock());
      const due = db.prepare('SELECT address,label FROM player_names WHERE next_check<=? ORDER BY next_check LIMIT 8').all(now);
      for (const {address, label} of due) {
        let proof;
        try { proof = await resolve(label); }
        catch {
          db.prepare('UPDATE player_names SET next_check=? WHERE address=? AND label=?').run(now + 5*60000, address, label);
          continue;
        }
        if (proof?.owner === address && (proof.expiresAt == null || Number(proof.expiresAt)*1000 > now)) {
          db.prepare('UPDATE player_names SET valid_until=?, next_check=? WHERE address=? AND label=?')
            .run(...validity(proof, now), address, label);
        } else {
          db.prepare('DELETE FROM player_names WHERE address=? AND label=?').run(address, label);
        }
      }
    } finally { refreshing = false; }
  }
  return { update, refreshDue };
}
