#!/usr/bin/env python3
"""Append only the Cap Duel entry to the account's crontab via its own editor."""
import collections
import os
from pathlib import Path
import shlex
import subprocess
import sys

LINE = b'*/5 * * * * /usr/bin/python3 "$HOME/cap-duel-market/collect.py" >> "$HOME/cap-duel-market/collector.log" 2>&1'
MARK = b'/cap-duel-market/collect.py'


def current():
    return subprocess.check_output(['/usr/bin/crontab', '-l'], stderr=subprocess.DEVNULL)


def check_entries(lines):
    ours = [line for line in lines if MARK in line and not line.strip().startswith(b'#')]
    if ours not in ([], [LINE]):
        raise SystemExit('A conflicting collector cron entry is present.')
    return bool(ours)


def append(path):
    # Work on the fresh edit buffer from crontab -e. Abort a conflicting edit
    # before touching the buffer. crontab performs its normal syntax checks.
    initial = path.read_bytes()
    if initial.splitlines() != current().splitlines():
        raise SystemExit('Crontab changed during edit. Retry.')
    if check_entries(initial.splitlines()):
        return
    stat = path.stat()
    with path.open('ab') as edit:
        if initial and not initial.endswith(b'\n'):
            edit.write(b'\n')
        edit.write(LINE + b'\n')
    os.utime(str(path), (stat.st_atime, stat.st_mtime + 2))


def install():
    before = current().splitlines()
    if check_entries(before):
        print('Exactly one collector cron entry is already active.')
        return
    command = '{} {} --edit'.format(shlex.quote(sys.executable), shlex.quote(str(Path(__file__).resolve())))
    env = dict(os.environ, EDITOR=command, VISUAL=command)
    subprocess.check_call(['/usr/bin/crontab', '-e'], env=env)
    after = current().splitlines()
    if not check_entries(after) or collections.Counter(before) - collections.Counter(after):
        raise SystemExit('Crontab verification failed.')
    print('Exactly one collector entry is active. All prior entries are present.')


if __name__ == '__main__':
    if len(sys.argv) == 3 and sys.argv[1] == '--edit':
        append(Path(sys.argv[2]))
    else:
        install()
