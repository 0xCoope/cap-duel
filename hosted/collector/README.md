# Cap Duel market collector

The HOSTiQ account runs a private Python 3.6+ job in `$HOME/cap-duel-market`. The cron entry checks every five minutes, including at UTC midnight. A file lock allows one collector at a time. After delivery it reads the day's success marker and exits without network I/O. The API keeps the first accepted snapshot for each UTC day. A retry resumes a partially fetched snapshot, respects CoinGecko's Retry-After, and backs off on errors. A snapshot that the game rejects as invalid is discarded and fetched again after the backoff. Failure details and the next retry deadline are in `state.json`.

To install from the repository root using the configured SSH alias:

```sh
ssh magnitos-hostiq 'umask 077; mkdir -p "$HOME/cap-duel-market"; chmod 700 "$HOME/cap-duel-market"'
scp hosted/collector/collect.py hosted/collector/install_cron.py magnitos-hostiq:cap-duel-market/
node --input-type=module -e "import {tokenIds} from './server/markets.mjs'; process.stdout.write(JSON.stringify(tokenIds))" |
  ssh magnitos-hostiq 'umask 077; cd "$HOME/cap-duel-market"; cat > solana-ids.json.new && mv solana-ids.json.new solana-ids.json'
```

Generate a 32-byte random token on the collector and save its lowercase hexadecimal text in `feed.token` with permissions 0600. Configure the same value as the cloud Worker's private `CAP_DUEL_FEED_TOKEN` environment variable. Preserve the token on subsequent installs. Then enable the job:

```sh
ssh magnitos-hostiq 'cd "$HOME/cap-duel-market" && umask 077 && touch collector.log && python3 install_cron.py && python3 collect.py'
```

The installer uses the account's `crontab -e` editor, checks for concurrent edits, and verifies that exactly one Cap Duel entry and all preceding entries remain. Run it again to verify installation. For a service check, inspect the last invocation time in the modification timestamp of `collector.lock` and the day's `delivered`, `taken`, and `coinCount` fields in the private `state.json`. The cloud health endpoint reports the snapshot in use at `/v1/health`. Keep the runtime directory outside all public web roots.
