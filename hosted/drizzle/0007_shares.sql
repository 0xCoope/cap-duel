-- 0.9.2: every shared result links to a page for the game. Free and Meme only games use their
-- challenge code; Daily Duels and Endless runs get a share code here. The preview picture the
-- app draws (1200x630 JPEG) is kept per game for link previews on X and Telegram.
CREATE TABLE game_shares (code TEXT PRIMARY KEY, game_id TEXT NOT NULL UNIQUE REFERENCES games(id), address TEXT NOT NULL, created TEXT NOT NULL);
CREATE TABLE share_cards (game_id TEXT PRIMARY KEY REFERENCES games(id), address TEXT NOT NULL, image BLOB NOT NULL, created TEXT NOT NULL);
