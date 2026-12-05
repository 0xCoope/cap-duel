"""Prepare a source-only Sites checkout, separate from Android and runtime data."""
import argparse
import shutil
from pathlib import Path

repo = Path(__file__).resolve().parents[2]
parser = argparse.ArgumentParser()
parser.add_argument("checkout", type=Path)
checkout = parser.parse_args().checkout.resolve()
if checkout == repo or checkout in repo.parents:
    parser.error("Use a separate Site checkout.")
manifest = checkout / ".openai/hosting.json"
manifest.parent.mkdir(parents=True, exist_ok=True)
shutil.copyfile(repo / "hosted/hosting.json", manifest)
for path in ["hosted/worker", "hosted/drizzle"]:
    target = checkout / ("drizzle" if path.endswith("drizzle") else path)
    shutil.copytree(repo / path, target, dirs_exist_ok=True)
for path in ["hosted/package.json", "hosted/package-lock.json", "hosted/build.mjs",
             "server/game.mjs", "server/util.mjs", "server/markets.mjs"]:
    target = checkout / path
    target.parent.mkdir(parents=True, exist_ok=True)
    shutil.copyfile(repo / path, target)
(checkout / ".gitignore").write_text("node_modules/\ndist/\n.DS_Store\n")
