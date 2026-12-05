#!/usr/bin/env python3
"""Import a consistent SQLite snapshot and publish the matching Seeker APK."""

import argparse
import getpass
import hashlib
import json
import os
from pathlib import Path
import sqlite3
import sys
import tempfile
from urllib.error import HTTPError, URLError
from urllib.parse import urlsplit
from urllib.request import build_opener, HTTPRedirectHandler, Request

TABLES = {
    "profiles": ("address", "last_day", "streak", "best_streak"),
    "player_names": ("address", "label", "valid_until", "next_check"),
    "snapshots": ("day", "taken", "coins"),
    "games": ("id", "address", "day", "started", "finished", "position", "phase",
              "pairs", "answers", "score"),
    "game_requests": ("address", "request_key", "game_id"),
    "sessions": ("digest", "address", "expires"),
}
MARKER = "cap-duel-lan-v1"
APK_LIMIT = 16 * 1024 * 1024
BACKUP_LIMIT = 3 * 1024 * 1024


class Failure(Exception):
    pass


class NoRedirects(HTTPRedirectHandler):
    def redirect_request(self, req, fp, code, msg, headers, newurl):
        # The operator credential is scoped to the exact HTTPS origin.
        return None


class Remote:
    def __init__(self, origin, token):
        self.origin = origin
        self.token = token
        self.opener = build_opener(NoRedirects())

    def request(self, method, route, data=None, media_type=None):
        headers = {"X-Cap-Duel-Operator": "Bearer " + self.token, "Accept": "application/json",
                   "User-Agent": "Cap Duel/0.5 (Seeker game administration)"}
        if media_type:
            headers["Content-Type"] = media_type
        req = Request(self.origin + "/_ops/" + route, method=method, headers=headers, data=data)
        try:
            with self.opener.open(req, timeout=90) as response:
                raw = response.read(64 * 1024 + 1)
        except HTTPError as error:
            raise Failure(f"{route} returned HTTP {error.code}") from None
        except (URLError, OSError) as error:
            raise Failure(f"{route} failed ({type(error).__name__})") from None
        if len(raw) > 64 * 1024:
            raise Failure(f"{route} returned an oversized response")
        try:
            result = json.loads(raw)
        except (ValueError, UnicodeError):
            raise Failure(f"{route} returned invalid JSON") from None
        if not isinstance(result, dict):
            raise Failure(f"{route} returned an invalid result")
        return result


def backup_and_export(source, archive):
    if not source.is_file():
        raise Failure("Local source database does not exist")
    archive = archive.absolute()
    # Build the backup under a private temporary name. Atomically publish it
    # with a hard link only after SQLite has copied & validated all pages.
    fd, temporary = tempfile.mkstemp(prefix=".cap-duel-", dir=archive.parent)
    os.close(fd)
    temporary = Path(temporary)
    try:
        source_db = sqlite3.connect(source.resolve().as_uri() + "?mode=ro", uri=True)
        try:
            saved = sqlite3.connect(temporary)
            try:
                source_db.backup(saved)
                if saved.execute("PRAGMA integrity_check").fetchone()[0] != "ok":
                    raise Failure("SQLite backup integrity check failed")
                if saved.execute("PRAGMA foreign_key_check").fetchone() is not None:
                    raise Failure("SQLite backup contains invalid references")
                saved.row_factory = sqlite3.Row
                tables = {
                    table: [dict(row) for row in saved.execute(
                        "SELECT " + ",".join(columns) + " FROM " + table
                    )] for table, columns in TABLES.items()
                }
            finally:
                saved.close()
        finally:
            source_db.close()
        try:
            os.link(temporary, archive)
        except FileExistsError:
            raise Failure("Backup path already exists. Use a new path") from None
    finally:
        temporary.unlink(missing_ok=True)
    return tables


def counts_for(status):
    counts = status.get("counts")
    if not isinstance(counts, dict) or any(
        type(counts.get(table)) is not int or counts[table] < 0 for table in TABLES
    ):
        raise Failure("Status is missing expected table counts")
    return {table: counts[table] for table in TABLES}


def print_status(status):
    counts = counts_for(status)
    print("  ".join(f"{name}={count}" for name, count in counts.items()))
    apk = status.get("apk")
    size = apk.get("size") if isinstance(apk, dict) else None
    print("imported=" + str(status.get("marker") == MARKER).lower(),
          "apk_bytes=" + (str(size) if type(size) is int else "absent"))


def migrate(remote, args):
    if not args.apk.is_file() or not 4 <= args.apk.stat().st_size <= APK_LIMIT:
        raise Failure("APK missing, empty, or over the upload size limit")
    apk = args.apk.read_bytes()
    if not apk.startswith(b"PK\x03\x04") or len(apk) > APK_LIMIT:
        raise Failure("Invalid APK file")
    apk_sha = hashlib.sha256(apk).hexdigest()

    archive = args.backup
    if archive is None:
        from datetime import datetime, timezone
        stamp = datetime.now(timezone.utc).strftime("%Y%m%dT%H%M%S%fZ")
        archive = args.db.with_name("cap-duel-before-cutover-" + stamp + ".sqlite")
    tables = backup_and_export(args.db, archive)
    print("Private SQLite backup saved at", archive)
    counts = {table: len(rows) for table, rows in tables.items()}
    payload = json.dumps({"tables": tables}, ensure_ascii=False, separators=(",", ":")).encode()
    if len(payload) > BACKUP_LIMIT:
        raise Failure("Backup is over the import size limit")

    before = remote.request("GET", "status")
    existing = counts_for(before)
    if before.get("marker") == MARKER:
        if existing != counts:
            raise Failure("Cloud counts differ from local source after a previous import")
    elif before.get("marker") is not None or any(existing.values()):
        raise Failure("Cloud database already contains records without the expected import marker")
    else:
        imported = remote.request("POST", "import", payload, "application/json")
        if imported.get("marker") != MARKER:
            raise Failure("Cloud did not confirm import marker")
    checked = remote.request("GET", "status")
    if checked.get("marker") != MARKER or counts_for(checked) != counts:
        raise Failure("Cloud and source table counts differ after import")
    print("Imported table counts verified.")

    asset = {"size": len(apk), "sha256": apk_sha}
    if checked.get("apk") != asset:
        uploaded = remote.request("PUT", "apk", apk, "application/vnd.android.package-archive")
        if any(uploaded.get(key) != value for key, value in asset.items()):
            raise Failure("Uploaded APK digest or size does not match the local file")
    final = remote.request("GET", "status")
    if (final.get("marker") != MARKER or counts_for(final) != counts
            or final.get("apk") != asset):
        raise Failure("Final database or APK verification failed")
    print_status(final)
    print("APK SHA-256 verified.")


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--origin", required=True, help="HTTPS origin of the deployed game")
    commands = parser.add_subparsers(dest="action", required=True)
    migrate_parser = commands.add_parser("migrate")
    migrate_parser.add_argument("--db", required=True, type=Path, help="Live SQLite file")
    migrate_parser.add_argument("--apk", required=True, type=Path, help="Signed release APK")
    migrate_parser.add_argument("--backup", type=Path,
                                help="New backup file (default: timestamped sibling of source)")
    commands.add_parser("status")
    commands.add_parser("clean", help="Remove only the designated QA emulator account")
    commands.add_parser("markets", help="Probe market upstream from the deployed worker")
    args = parser.parse_args()
    origin = urlsplit(args.origin)
    if (origin.scheme != "https" or not origin.hostname or origin.username is not None
            or origin.password is not None or origin.query or origin.fragment
            or origin.path not in ("", "/")):
        raise Failure("--origin requires a bare HTTPS origin")
    if not sys.stdin.isatty():
        raise Failure("Run in an interactive terminal to enter the deployment token")
    token = getpass.getpass("Deployment token: ")
    if not token or len(token) > 512 or not token.isascii() or any(c.isspace() for c in token):
        raise Failure("Invalid deployment token format")
    remote = Remote("https://" + origin.netloc, token)
    if args.action == "migrate":
        migrate(remote, args)
    elif args.action == "status":
        print_status(remote.request("GET", "status"))
    elif args.action == "clean":
        if remote.request("POST", "qa-clean", b"").get("cleaned") is not True:
            raise Failure("QA cleanup was not confirmed")
        print("QA cleanup confirmed.")
        print_status(remote.request("GET", "status"))
    elif args.action == "markets":
        probe = remote.request("GET", "markets")
        if probe.get("ok") is not True or type(probe.get("coinCount")) is not int:
            status = probe.get("upstreamStatus")
            code = str(status) if type(status) is int else "unavailable"
            raise Failure("Market data probe failed. Upstream HTTP status: " + code)
        print("Market data probe passed. coin_count=" + str(probe["coinCount"]))


if __name__ == "__main__":
    try:
        main()
    except Failure as error:
        sys.exit(str(error))
    except (OSError, sqlite3.Error, ValueError) as error:
        sys.exit("Cutover operation failed (" + type(error).__name__ + ")")
