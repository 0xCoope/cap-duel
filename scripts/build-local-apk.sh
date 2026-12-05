#!/bin/bash
set -euo pipefail
project_dir="$(cd "$(dirname "$0")/.." && pwd)"
runtime_dir="$HOME/Library/Application Support/CapDuelBeta"
lan_ip="${1:-$(ipconfig getifaddr "$(route -n get default | awk '/interface:/ {print $2}')")}"
sdk_dir="${ANDROID_HOME:-$HOME/Library/Android/sdk}"
python3 "$project_dir/scripts/local-beta.py" --ip "$lan_ip"
export ANDROID_HOME="$sdk_dir"
if [[ -d "/Applications/Android Studio.app/Contents/jbr/Contents/Home" ]]; then
    export JAVA_HOME="/Applications/Android Studio.app/Contents/jbr/Contents/Home"
    export PATH="$JAVA_HOME/bin:$PATH"
fi
cd "$project_dir/android"
./gradlew --console=plain "-PapiBaseUrl=https://$lan_ip:9443" "-PauthOrigin=https://$lan_ip:9443" :app:assembleRelease
build_tools="$(ls -d "$sdk_dir"/build-tools/* | sort -V | tail -1)"
keys="$runtime_dir/signing"
mkdir -p "$keys" "$project_dir/dist"
chmod 700 "$keys"
if [[ ! -e "$keys/beta.p12" ]]; then
    (umask 077; openssl rand -base64 32 > "$keys/pass")
    keytool -genkeypair -alias capduel -keystore "$keys/beta.p12" -storetype PKCS12 \
        -storepass:file "$keys/pass" -keypass:file "$keys/pass" -keyalg RSA -keysize 3072 \
        -validity 3650 -dname "CN=Cap Duel Local Beta"
    chmod 600 "$keys/beta.p12"
fi
release_apk="$project_dir/dist/cap-duel.apk"
temp_dir="$(mktemp -d)"
trap 'rm -rf "$temp_dir"' EXIT
"$build_tools/zipalign" -P 16 -f 4 app/build/outputs/apk/release/app-release-unsigned.apk "$temp_dir/aligned.apk"
"$build_tools/apksigner" sign --ks "$keys/beta.p12" --ks-key-alias capduel --ks-pass "file:$keys/pass" \
    --out "$temp_dir/cap-duel.apk" "$temp_dir/aligned.apk"
"$build_tools/apksigner" verify --verbose --print-certs "$temp_dir/cap-duel.apk"
cp "$temp_dir/cap-duel.apk" "$release_apk"
cp "$release_apk" "$runtime_dir/cap-duel.apk.tmp"
mv "$runtime_dir/cap-duel.apk.tmp" "$runtime_dir/cap-duel.apk"
shasum -a 256 "$release_apk"
