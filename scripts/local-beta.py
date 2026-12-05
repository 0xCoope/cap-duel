#!/usr/bin/env python3
"""Prepare LAN TLS and run this Mac's beta backend in the current user session."""
import argparse
import ipaddress
import os
import plistlib
import shutil
import subprocess
import tempfile
import time
from pathlib import Path

PROJECT = Path(__file__).resolve().parents[1]
RUNTIME = Path.home() / "Library/Application Support/CapDuelBeta"
TLS = RUNTIME / "tls"
LABEL = "com.cooper.capduel.beta"
AGENT = Path.home() / "Library/LaunchAgents" / (LABEL + ".plist")


def run(*args, **kw):
    return subprocess.run(list(map(str, args)), check=True, **kw)


def wifi_address():
    route = run("/sbin/route", "-n", "get", "default", capture_output=True, text=True).stdout
    device = next(x.split(":")[1].strip() for x in route.splitlines() if "interface:" in x)
    return run("/usr/sbin/ipconfig", "getifaddr", device, capture_output=True, text=True).stdout.strip()


def prepare(ip):
    TLS.mkdir(parents=True, exist_ok=True, mode=0o700)
    RUNTIME.chmod(0o700)
    ssl = shutil.which("openssl") or "/usr/bin/openssl"
    ca, key = TLS / "ca.pem", TLS / "ca-key.pem"
    if not key.exists():
        run(ssl, "req", "-x509", "-newkey", "rsa:2048", "-nodes", "-days", "3650",
            "-subj", "/CN=Cap Duel Local Beta CA", "-keyout", key, "-out", ca,
            "-addext", "basicConstraints=critical,CA:TRUE", "-addext", "keyUsage=critical,keyCertSign,cRLSign")
        key.chmod(0o600)
    active = TLS / "ip.txt"
    cert = TLS / "server.pem"
    valid = cert.exists() and subprocess.run([ssl, "x509", "-checkend", "604800", "-noout", "-in", str(cert)], stdout=subprocess.DEVNULL).returncode == 0
    if not valid or not active.exists() or active.read_text().strip() != ip:
        server_key = TLS / "server-key.pem"
        run(ssl, "req", "-newkey", "rsa:2048", "-nodes", "-subj", "/CN=Cap Duel LAN",
            "-keyout", server_key, "-out", TLS / "server.csr")
        server_key.chmod(0o600)
        ext = TLS / "server.ext"
        ext.write_text(f"basicConstraints=CA:FALSE\nkeyUsage=digitalSignature,keyEncipherment\nextendedKeyUsage=serverAuth\nsubjectAltName=IP:{ip}\n")
        run(ssl, "x509", "-req", "-CA", ca, "-CAkey", key, "-CAcreateserial", "-days", "365",
            "-in", TLS / "server.csr", "-extfile", ext, "-out", cert)
        active.write_text(ip)
    res = PROJECT / "android/app/src/release/res"
    (res / "xml").mkdir(parents=True, exist_ok=True)
    (res / "raw").mkdir(parents=True, exist_ok=True)
    shutil.copy2(ca, res / "raw/seeker_beta_ca.pem")
    (res / "xml/seeker_network_security.xml").write_text(f'''<?xml version="1.0" encoding="utf-8"?>
<network-security-config>
    <base-config cleartextTrafficPermitted="false"><trust-anchors><certificates src="system"/></trust-anchors></base-config>
    <domain-config cleartextTrafficPermitted="false">
        <domain includeSubdomains="false">{ip}</domain>
        <trust-anchors><certificates src="@raw/seeker_beta_ca"/></trust-anchors>
    </domain-config>
</network-security-config>
''')


def install(ip, qa=False):
    candidates = [shutil.which("node")] + sorted((Path.home()/".nvm/versions/node").glob("v*/bin/node"), reverse=True)
    node = next((str(n) for n in candidates if n and subprocess.run([str(n), "-e", "require('node:sqlite')"],
                stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL).returncode == 0), None)
    if not node:
        raise SystemExit("Install Node.js 22.13 or newer with node:sqlite.")
    dest = RUNTIME / "server"
    dest.mkdir(exist_ok=True)
    source = PROJECT / "server"
    lock = source / "package-lock.json"
    saved = dest / lock.name
    modules = dest / "node_modules"
    if not (modules / "@solana-mobile/skr-domain/package.json").is_file() or not saved.exists() or saved.read_bytes() != lock.read_bytes():
        with tempfile.TemporaryDirectory(dir=RUNTIME) as tmp:
            staging = Path(tmp)
            for filename in ("package.json", "package-lock.json"):
                shutil.copy2(source / filename, staging / filename)
            npm_env = {**os.environ, "PATH": str(Path(node).parent) + os.pathsep + os.environ.get("PATH", "")}
            run("npm", "ci", "--omit=dev", "--ignore-scripts", "--no-audit", "--no-fund", cwd=staging, env=npm_env)
            if modules.exists():
                modules.rename(staging / "previous-modules")
            try:
                (staging / "node_modules").rename(modules)
            except OSError:
                if (staging / "previous-modules").exists():
                    (staging / "previous-modules").rename(modules)
                raise
            shutil.copy2(lock, saved)
    shutil.copy2(source / "package.json", dest / "package.json")
    for f in (PROJECT/"server").glob("*.mjs"):
        shutil.copy2(f, dest/f.name)
    if not (dest/"index.mjs").is_file():
        raise SystemExit("Missing server/index.mjs")
    shutil.copy2(PROJECT/"ops/lan-gateway.mjs", RUNTIME/"lan-gateway.mjs")
    uid = f"gui/{os.getuid()}"
    database = "emulator-qa.sqlite" if qa else "game.sqlite"
    env = {"LAN_IP": ip, "PUBLIC_ORIGIN": f"https://{ip}:9443", "DB_PATH": str(RUNTIME/database)}
    # Optional CoinGecko credentials stay in this private directory.
    env_file = RUNTIME / "server.env"
    if env_file.exists():
        for line in env_file.read_text().splitlines():
            name, sep, value = line.partition("=")
            if sep and name in ("COINGECKO_DEMO_API_KEY", "COINGECKO_PRO_API_KEY", "SOLANA_MAINNET_RPC_URL"):
                env[name] = value.strip()
    AGENT.parent.mkdir(parents=True, exist_ok=True)
    AGENT.write_bytes(plistlib.dumps({
        "Label":LABEL, "ProgramArguments":[node, str(RUNTIME/"lan-gateway.mjs")],
        "EnvironmentVariables":env, "WorkingDirectory":str(RUNTIME), "RunAtLoad":True,
        "KeepAlive":True, "ThrottleInterval":10, "ProcessType":"Background",
        "StandardErrorPath":str(RUNTIME/"service.log"), "StandardOutPath":str(RUNTIME/"service.log")
    }))
    AGENT.chmod(0o600)
    subprocess.run(["launchctl","bootout",uid+"/"+LABEL], stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
    for attempt in range(15):
        boot = subprocess.run(["launchctl","bootstrap",uid,str(AGENT)], capture_output=True, text=True)
        if boot.returncode == 0:
            break
        if attempt == 14:
            raise SystemExit(boot.stderr.strip() or "Could not load beta service")
        time.sleep(0.5)


if __name__ == "__main__":
    parser=argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--ip", help="Mac LAN IPv4, detected from default route if omitted")
    parser.add_argument("--install", action="store_true", help="Also install the backend as a login service")
    parser.add_argument("--qa", action="store_true", help="Use the separate emulator test database when installing")
    opts=parser.parse_args()
    address=str(ipaddress.IPv4Address(opts.ip or wifi_address()))
    if not ipaddress.ip_address(address).is_private or ipaddress.ip_address(address).is_loopback:
        parser.error("Use a private LAN address on this Mac")
    os.umask(0o077)
    prepare(address)
    if opts.install:
        install(address, qa=opts.qa)
    print(f"API https://{address}:9443   APK http://{address}:9480/cap-duel.apk")
