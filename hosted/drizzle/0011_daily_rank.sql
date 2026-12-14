-- Read budget, step 2: a day's Daily Duel board in board order (a wallet plays it once a day). The home screen
-- asks for the player's rank today and yesterday and for yesterday's winner on every visit; with this index a
-- rank reads only the games ahead of the player, and the winner is the first row.
CREATE INDEX daily_rank ON games(day, points DESC, address, score) WHERE mode='daily' AND finished IS NOT NULL;
