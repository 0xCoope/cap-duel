#!/bin/bash
set -euo pipefail
project_dir="$(cd "$(dirname "$0")/.." && pwd)"
runtime_dir="$HOME/Library/Application Support/CapDuelBeta"

mode=public
if [[ "${1:-}" == "--lan" ]]; then
    mode=lan
    shift
fi
if [[ $# -lt 1 || $# -gt 2 ]]; then
    echo "Usage: $0 https://public-host[/api-prefix] [output.apk]" >&2
    exit 2
fi
api_base="$1"
if [[ "$mode" == "lan" ]]; then
    output="${2:-$project_dir/dist/cap-duel.apk}"
else
    output="${2:-$project_dir/dist/cap-duel-public.apk}"
fi
if [[ "$output" != /* ]]; then output="$PWD/$output"; fi
if [[ "$mode" == "public" ]]; then
    api_base="$(python3 - "$api_base" <<'PYTHON'
import ipaddress
import re
import sys
from urllib.parse import urlsplit

value = sys.argv[1]
error = "Supply a public HTTPS API base such as https://game.example.com or https://example.com/cap-duel."
try:
    parsed = urlsplit(value)
    host = parsed.hostname or ""
    if (parsed.scheme != "https" or parsed.username is not None or parsed.password is not None or
            parsed.query or parsed.fragment or
            not re.fullmatch(r"https://[^/?#]+(?:/[A-Za-z0-9_-][A-Za-z0-9._~-]*)*/?", value) or not host or not host.isascii() or
            any(c.isspace() or ord(c) < 32 for c in value)):
        raise ValueError()
    port = parsed.port
    if port == 0 or parsed.netloc.endswith(":"):
        raise ValueError()
    try:
        addr = ipaddress.ip_address(host)
    except ValueError:
        labels = host.split(".")
        if (len(host) > 253 or len(labels) < 2 or not labels[-1][0:1].isalpha() or
                any(not re.fullmatch(r"[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?", s) for s in labels) or
                host.endswith((".local", ".lan", ".internal", ".localhost", ".localdomain", ".home.arpa", ".test", ".invalid"))):
            raise ValueError()
    else:
        if not addr.is_global or addr.is_multicast or "%" in host:
            raise ValueError()
        if addr.version == 6:
            host = "[" + host + "]"
    print("https://" + host + (f":{port}" if port and port != 443 else "") + parsed.path.rstrip("/"))
except (ValueError, IndexError):
    sys.exit(error)
PYTHON
)"
fi
authority_and_path="${api_base#https://}"
origin="https://${authority_and_path%%/*}"

export ANDROID_HOME="${ANDROID_HOME:-$HOME/Library/Android/sdk}"
if [[ -d "/Applications/Android Studio.app/Contents/jbr/Contents/Home" ]]; then
    export JAVA_HOME="/Applications/Android Studio.app/Contents/jbr/Contents/Home"
    export PATH="$JAVA_HOME/bin:$PATH"
fi
sdk_dir="$ANDROID_HOME"
cd "$project_dir/android"
./gradlew --console=plain "-PapiBaseUrl=$api_base" "-PauthOrigin=$origin" :app:assembleRelease
build_tools="$(ls -d "$sdk_dir"/build-tools/* | sort -V | tail -1)"
# Public builds are signed with the Cap Duel store key (dApp Store, GitHub releases).
# Its password never touches disk: pass it for this one command, e.g.
#   CAPDUEL_KS_PASS="$(bash ~/Documents/Claude_AI/.scripts/secret_get.sh capduel-signing)" scripts/build-apk.sh https://...
# LAN test builds keep using the local beta key.
store_ks="$HOME/Library/Application Support/CapDuel/signing/release.p12"
if [[ "$mode" == "public" ]]; then
    if [[ ! -e "$store_ks" ]]; then
        echo "The Cap Duel store signing key is missing: $store_ks" >&2
        exit 1
    fi
    if [[ -z "${CAPDUEL_KS_PASS:-}" ]]; then
        echo "Set CAPDUEL_KS_PASS to the store key password for this command." >&2
        exit 1
    fi
    ks="$store_ks"
    ks_pass="env:CAPDUEL_KS_PASS"
else
    keys="$runtime_dir/signing"
    mkdir -p "$keys"
    chmod 700 "$keys"
    if [[ ! -e "$keys/beta.p12" ]]; then
        (umask 077; openssl rand -base64 32 > "$keys/pass")
        keytool -genkeypair -alias capduel -keystore "$keys/beta.p12" -storetype PKCS12 \
            -storepass:file "$keys/pass" -keypass:file "$keys/pass" -keyalg RSA -keysize 3072 \
            -validity 3650 -dname "CN=Cap Duel Local Beta"
        chmod 600 "$keys/beta.p12"
    fi
    ks="$keys/beta.p12"
    ks_pass="file:$keys/pass"
fi
temp_dir="$(mktemp -d)"
trap 'rm -rf "$temp_dir"' EXIT
"$build_tools/zipalign" -P 16 -f 4 app/build/outputs/apk/release/app-release-unsigned.apk "$temp_dir/aligned.apk"
"$build_tools/apksigner" sign --ks "$ks" --ks-key-alias capduel --ks-pass "$ks_pass" \
    --out "$temp_dir/cap-duel.apk" "$temp_dir/aligned.apk"
"$build_tools/apksigner" verify --verbose --print-certs "$temp_dir/cap-duel.apk"
mkdir -p "$(dirname "$output")"
staged="$(mktemp "$(dirname "$output")/.cap-duel-apk.XXXXXXXX")"
trap 'rm -rf "$temp_dir"; rm -f "$staged"' EXIT
cp "$temp_dir/cap-duel.apk" "$staged"
chmod 644 "$staged"
mv -f "$staged" "$output"
shasum -a 256 "$output"
