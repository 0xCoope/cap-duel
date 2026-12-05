#!/bin/bash
set -euo pipefail
project_dir="$(cd "$(dirname "$0")/.." && pwd)"
runtime_dir="$HOME/Library/Application Support/CapDuelBeta"
lan_ip="${1:-$(ipconfig getifaddr "$(route -n get default | awk '/interface:/ {print $2}')")}"
python3 "$project_dir/scripts/local-beta.py" --ip "$lan_ip"
local_apk="$project_dir/dist/cap-duel.apk"
"$project_dir/scripts/build-apk.sh" --lan "https://$lan_ip:9443" "$local_apk"
cp "$local_apk" "$runtime_dir/cap-duel.apk.tmp"
mv "$runtime_dir/cap-duel.apk.tmp" "$runtime_dir/cap-duel.apk"
