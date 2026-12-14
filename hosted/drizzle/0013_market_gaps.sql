-- A market that fails for a while (final round).
--
-- void_days: UTC days on which no market snapshot could be taken, so no Daily Duel was dealt. They are
--   written when the next snapshot is taken and do not break a player's streak.
-- hint_refresh: the card hints of a day's snapshot while some CoinGecko list is still missing: how many
--   times they were asked for, how many lists have loaded, when to ask again, and the lists that loaded (JSON,
--   the pool's token ids of each), so the next attempt asks only for the rest. No row: the hints are whole.
CREATE TABLE void_days (day TEXT PRIMARY KEY) WITHOUT ROWID;
CREATE TABLE hint_refresh (day TEXT PRIMARY KEY, tries INTEGER NOT NULL, loaded INTEGER NOT NULL, retry_after INTEGER NOT NULL, lists TEXT) WITHOUT ROWID;
