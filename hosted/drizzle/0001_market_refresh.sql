CREATE TABLE market_refresh (
  day TEXT PRIMARY KEY,
  retry_after INTEGER NOT NULL,
  owner TEXT NOT NULL
);
