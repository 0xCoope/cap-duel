// Counters by UTC day (0016 daily_limits): what one wallet, or everyone together, may use up in a day.
// Spending costs one row written and none read beyond it, whatever the count, so the check itself cannot be
// used to run the database's daily allowance down. The cron drops the rows of earlier days.
import { ApiError, dayOf } from '../../server/util.mjs';

/** Counts one more use of `name` today; false once it is over `limit`. */
export async function spend(db, name, now, limit) {
  const row = await db.prepare(`INSERT INTO daily_limits(day,name,used) VALUES(?,?,1)
    ON CONFLICT(day,name) DO UPDATE SET used=used+1 RETURNING used`).bind(dayOf(now), name).first();
  return row.used <= limit;
}

// Looking a .skr name up asks a public Solana node. A wallet has forty a day: a friend's name typed wrong a
// few times, or its own Seeker ID set, is a handful. Without a limit a script signed in with one wallet could
// send the node as many requests as it liked from this server's address and have it refuse the real players.
export const LOOKUPS_A_DAY = 40;
export const limitedLookup = (db, address, now, lookup) => async (name, rpcUrl) => {
  if (!await spend(db, 'lookup:' + address, now, LOOKUPS_A_DAY)) {
    throw new ApiError(429, 'lookup_limit', 'Too many name look-ups today. Try again tomorrow.');
  }
  return lookup(name, rpcUrl);
};

/** The cron's daily tidy-up: counters of earlier days. */
export const tidyLimits = (db, now) => db.prepare('DELETE FROM daily_limits WHERE day<?').bind(dayOf(now)).run();
