-- 0.9.1: the .skr a wallet verified is its Seeker ID, kept even while the player
-- shows a nickname instead (privacy). Players who show a .skr today start with it.
ALTER TABLE profiles ADD COLUMN seeker_id TEXT;
UPDATE profiles SET seeker_id = (SELECT label FROM player_names n WHERE n.address = profiles.address AND n.label LIKE '%.skr');
