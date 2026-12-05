#!/usr/bin/env python3
"""Collect one CoinGecko market snapshot per UTC day and deliver it to Cap Duel."""
import datetime
import email.utils
import fcntl
import json
import os
from pathlib import Path
import re
import sys
import tempfile
import time
from urllib import error, parse, request

BASE = Path(__file__).resolve().parent
MARKETS = 'https://api.coingecko.com/api/v3/coins/markets'
FEED = 'https://cap-duel-seeker.affiliatewebclub.chatgpt.site/feeds/coingecko'
AGENT = 'Cap Duel/0.5 (Seeker market-cap game)'
FIELDS = ('id', 'symbol', 'name', 'image', 'market_cap')


def utc(now):
    return datetime.datetime.fromtimestamp(now, datetime.timezone.utc).isoformat(timespec='milliseconds').replace('+00:00', 'Z')


def read_json(path, default=None):
    if not path.exists():
        return default
    with path.open(encoding='utf-8') as source:
        return json.load(source)


def write_json(path, value):
    with tempfile.NamedTemporaryFile(mode='w', dir=str(path.parent), delete=False) as file:
        tmp = file.name
        try:
            json.dump(value, file, separators=(',', ':'))
            file.flush()
            os.fsync(file.fileno())
        except BaseException:
            os.unlink(tmp)
            raise
    os.replace(tmp, str(path))


class RemoteFailure(Exception):
    def __init__(self, message, wait=0):
        super().__init__(message)
        self.wait = wait


class RejectedSnapshot(RemoteFailure):
    pass


def retry_seconds(value):
    if not value:
        return 0
    if value.strip().isdigit():
        return int(value)
    try:
        return max(0, email.utils.parsedate_to_datetime(value).timestamp() - time.time())
    except (TypeError, ValueError, OverflowError):
        return 0


# A redirect on the private ingestion route must never receive its credential.
class NoRedirect(request.HTTPRedirectHandler):
    def redirect_request(self, req, fp, code, msg, headers, newurl):
        return None


opener = request.build_opener(NoRedirect())


def fetch_json(url, headers=None, body=None):
    req = request.Request(url, data=body, headers=dict({'User-Agent': AGENT, 'Accept': 'application/json'}, **(headers or {})))
    try:
        with opener.open(req, timeout=18) as response:
            data = response.read(2000001)
    except error.HTTPError as exc:
        with exc:
            wait = retry_seconds(exc.headers.get('Retry-After'))
            if url == FEED and exc.code == 400:
                try:
                    message = json.loads(exc.read(1024).decode())
                except (UnicodeError, ValueError):
                    message = None
                if isinstance(message, dict) and message.get('error') in (
                        'invalid_market_lists', 'invalid_market_feed', 'invalid_feed_time'):
                    raise RejectedSnapshot(message['error'], wait)
            raise RemoteFailure('HTTP {}'.format(exc.code), wait)
    except (error.URLError, TimeoutError, OSError):
        raise RemoteFailure('connection failed')
    if len(data) > 2000000:
        raise RemoteFailure('response too large')
    try:
        return json.loads(data.decode('utf-8'))
    except (UnicodeError, ValueError):
        raise RemoteFailure('invalid JSON response')


def listings(kind, ids):
    params = {'vs_currency': 'usd', 'per_page': '100', 'sparkline': 'false'}
    if kind == 'ranked':
        params.update(order='market_cap_desc', page='1')
    else:
        params.update(ids=','.join(ids))
    rows = fetch_json(MARKETS + '?' + parse.urlencode(params))
    size = len(rows) if isinstance(rows, list) else 0
    if (kind == 'ranked' and size != 100) or (kind == 'solana' and not 1 <= size <= len(ids)):
        raise RemoteFailure('unexpected number of listings')
    if any(not isinstance(row, dict) or not isinstance(row.get('id'), str) or
           (kind == 'solana' and row['id'] not in ids) for row in rows):
        raise RemoteFailure('invalid listings')
    return [{key: row.get(key) for key in FIELDS} for row in rows]


def collect(base, clock=time.time):
    state_path, cache_path = base / 'state.json', base / 'pending.json'
    now = clock()
    day = utc(now)[:10]
    state = read_json(state_path, {})
    if state.get('delivered') == day or now < state.get('retry', 0):
        return
    cached = read_json(cache_path, {})
    if cached.get('day') != day:
        cached = {'day': day}
    stage = 'configuration'
    try:
        token = (base / 'feed.token').read_text().strip()
        if not re.fullmatch('[0-9a-f]{64}', token):
            raise RemoteFailure('invalid local credential')
        ids = read_json(base / 'solana-ids.json', [])
        if not ids or len(set(ids)) != len(ids):
            raise RemoteFailure('invalid local Solana ID list')
        for stage in ('ranked', 'solana'):
            if stage not in cached:
                cached[stage] = listings(stage, ids)
                if utc(clock())[:10] != day:
                    return
                cached['taken'] = utc(clock())
                write_json(cache_path, cached)
        stage = 'upload'
        if utc(clock())[:10] != day:
            return
        payload = {key: cached[key] for key in ('taken', 'ranked', 'solana')}
        response = fetch_json(FEED, {'X-Cap-Duel-Feed': token, 'Content-Type': 'application/json'},
                              json.dumps(payload, separators=(',', ':')).encode('utf-8'))
        if not isinstance(response, dict) or response.get('ok') is not True or response.get('day') not in (day, day + '/global100-v1') or not isinstance(response.get('inserted'), bool):
            raise RemoteFailure('unconfirmed ingestion')
        write_json(state_path, {'delivered': day, 'taken': cached['taken'], 'coinCount': response.get('coinCount'),
                                'inserted': response['inserted']})
        cache_path.unlink()
    except RemoteFailure as exc:
        if isinstance(exc, RejectedSnapshot) and cache_path.exists():
            cache_path.unlink()
        attempts = state.get('attempts', 0) + 1
        delay = max(300 * 2 ** min(attempts - 1, 5), exc.wait)
        write_json(state_path, {'attempts': attempts, 'retry': clock() + delay, 'stage': stage, 'error': str(exc)})
        print('{} {}: {}. Retrying in {}s'.format(utc(clock()), stage, exc, round(delay)), file=sys.stderr)


def main():
    os.umask(0o077)
    with (BASE / 'collector.lock').open('a') as lock:
        try:
            fcntl.flock(lock, fcntl.LOCK_EX | fcntl.LOCK_NB)
        except BlockingIOError:
            return
        # The lock timestamp confirms cron is running even on already-delivered days.
        os.utime(lock.name, None)
        collect(BASE)


if __name__ == '__main__':
    main()
