-- Read budget (D1 free plan: 5 million rows read a day for the whole account). From 14 Dec the week boards
-- hold only Daily Duels, so this small covering index ranks a wallet from the week's Daily Duels alone
-- instead of reading every game ever played.
CREATE INDEX daily_points ON games(finished, address, points, score) WHERE mode='daily';
