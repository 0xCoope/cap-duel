-- Who to ask mainnet about next (Seeker Genesis Token): the cron takes the player of today or yesterday asked
-- about longest ago, every five minutes. With this index that is two rows read, not every profile.
CREATE INDEX genesis_queue ON profiles(last_day, genesis_checked);
