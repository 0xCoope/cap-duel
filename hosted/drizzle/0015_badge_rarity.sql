-- Badge rarity (final round): the share of players holding each badge, counted once an hour and kept in
-- one row, so an answer with a profile reads this row and not every profile and badge in the table.
CREATE TABLE badge_rarity (id INTEGER PRIMARY KEY CHECK (id = 1), at INTEGER NOT NULL, value TEXT NOT NULL);
