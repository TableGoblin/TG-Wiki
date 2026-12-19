"""
Build the release of Table Goblin Creature Tokens: refresh the bundled creature-tokens snapshot from the site's data API, stamp
module.json, and write dist/module.json + dist/module.zip. The GitHub workflow (.github/workflows/foundry-tokens-release.yml) runs it
on a tag table-goblin-creature-tokens-vX.Y.Z; run it locally for a dry run (no network needed with --no-fetch).

    python foundry-tokens/tools/build_release.py --version 1.0.0 [--repo TableGoblin/TG-Wiki] [--api https://tablegoblin.com/api/v1/]
                                          [--api-dir PATH] [--no-fetch] [--require-fetch] [--out foundry/dist]

  --api-dir PATH   read the API from a local folder (e.g. the bot repo's docs/api/v1) instead of the site
  --no-fetch       keep the committed snapshot as it is
  --require-fetch  fail when the site can't be reached (the workflow sets it; locally the committed snapshot is fine)

Checks (exit 1 on any): module.json's required fields; every esmodule / style / language file exists; every relative `import` in
scripts/ resolves to a file that ships; every snapshot dataset matches its index revision; the version is semantic (x.y.z).
Standard library only (the workflow's runner has python3, nothing else is installed).
"""
import argparse
import hashlib
import json
import re
import sys
import urllib.request
import zipfile
from pathlib import Path

MODULE = Path(__file__).resolve().parent.parent
REQUIRED = ("id", "title", "description", "version", "compatibility", "esmodules", "manifest", "download")
SHIP = ("module.json", "README.md", "LICENSE", "ORC-NOTICE.md", "CHANGELOG.md", "MIGRATION.md", "scripts", "styles", "lang", "data")
DATASETS = {"creature-tokens"}                      # the only dataset this module bundles
DEFAULT_API = "https://tablegoblin.com/api/v1/"
_IMPORT = re.compile(r"""^\s*(?:import|export)\s[^'"]*?from\s+["'](\.[^"']+)["']|^\s*import\s+["'](\.[^"']+)["']""", re.M)


def revision(data: bytes) -> str:
    return hashlib.sha256(data.replace(b"\r\n", b"\n")).hexdigest()[:12]


def _get(url: str) -> bytes:
    req = urllib.request.Request(url, headers={"User-Agent": "tablegoblin-tokens-module-release"})
    with urllib.request.urlopen(req, timeout=30) as res:
        return res.read()


def reader(api: str, api_dir):
    if api_dir:
        root = Path(api_dir)
        return lambda rel: (root / rel).read_bytes()
    base = api if api.endswith("/") else api + "/"
    return lambda rel: _get(base + rel)


def refresh(read) -> list:
    """The creature-tokens snapshot from the API. Returns the files written. Raises on any mismatch (nothing half-written matters: the
    committed copies are restored by git in CI, and locally the dry run is re-runnable)."""
    index_bytes = read("index.json")
    index = json.loads(index_bytes)
    if index.get("format") != "tablegoblin-api":
        raise SystemExit("the API index is not a tablegoblin-api index")
    files = {}
    datasets = {k: v for k, v in index["datasets"].items() if k in DATASETS}
    if set(datasets) != DATASETS:
        raise SystemExit(f"the API index lacks {sorted(DATASETS - set(datasets))}")
    for name, entry in sorted(datasets.items()):
        data = read(entry["file"])
        if revision(data) != entry["revision"]:
            raise SystemExit(f"dataset {name}: revision mismatch")
        files[f"data/snapshot/{entry['file']}"] = data
    slim = {k: v for k, v in index.items() if k not in ("datasets", "libs")}
    slim["datasets"] = datasets
    files["data/snapshot/index.json"] = (json.dumps(slim, indent=1, ensure_ascii=False) + "\n").encode("utf-8")
    for rel, data in files.items():
        dest = MODULE / rel
        dest.parent.mkdir(parents=True, exist_ok=True)
        dest.write_bytes(data.replace(b"\r\n", b"\n"))
    return sorted(files)


def shipped_files() -> list:
    out = []
    for item in SHIP:
        p = MODULE / item
        if p.is_file():
            out.append(p)
        elif p.is_dir():
            out.extend(sorted(x for x in p.rglob("*") if x.is_file() and "__pycache__" not in x.parts))
    return out


def check(manifest: dict, files: list) -> list:
    errors = []
    for key in REQUIRED:
        if not manifest.get(key):
            errors.append(f"module.json: missing {key}")
    if not re.fullmatch(r"\d+\.\d+\.\d+", str(manifest.get("version", ""))):
        errors.append("module.json: version must be x.y.z")
    rels = {f.relative_to(MODULE).as_posix() for f in files}
    for key in ("esmodules", "styles"):
        for rel in manifest.get(key, []):
            if rel not in rels:
                errors.append(f"module.json {key}: {rel} is not shipped")
    for lang in manifest.get("languages", []):
        if lang.get("path") not in rels:
            errors.append(f"module.json languages: {lang.get('path')} is not shipped")
        else:
            try:
                json.loads((MODULE / lang["path"]).read_text(encoding="utf-8"))
            except ValueError as e:
                errors.append(f"{lang['path']}: not valid JSON ({e})")
    for f in files:
        if f.suffix != ".mjs":
            continue
        for m in _IMPORT.finditer(f.read_text(encoding="utf-8")):
            target = (f.parent / (m.group(1) or m.group(2))).resolve()
            try:
                rel = target.relative_to(MODULE).as_posix()
            except ValueError:
                rel = None
            if rel not in rels:
                errors.append(f"{f.relative_to(MODULE).as_posix()}: imports {m.group(1) or m.group(2)}, which does not ship")
    for f in files:                                  # the token art stays on tablegoblin.com: no image ships in the package
        if f.suffix.lower() in (".webp", ".png", ".jpg", ".jpeg", ".gif", ".svg", ".avif"):
            errors.append(f"{f.relative_to(MODULE).as_posix()}: image files must not ship")
    snap = MODULE / "data" / "snapshot" / "index.json"
    if not snap.exists():
        errors.append("data/snapshot/index.json is missing (run without --no-fetch)")
    else:
        index = json.loads(snap.read_bytes())
        for name, entry in index.get("datasets", {}).items():
            p = MODULE / "data" / "snapshot" / entry["file"]
            if not p.exists():
                errors.append(f"snapshot: {entry['file']} missing")
            elif revision(p.read_bytes()) != entry["revision"]:
                errors.append(f"snapshot: {entry['file']} does not match its revision")
    return errors


SITE = "https://tablegoblin.com/"
MANIFEST_URL = SITE + "creature-tokens-module/module.json"
NOTES_URL = SITE + "creature-tokens.html#vtt-module"    # the module's page on the site: install link, readme and changes
BUGS_URL = "https://discord.gg/cHMex5xFsV"          # the Table Goblin Discord


def stamp(manifest: dict, version: str, repo: str) -> dict:
    """Every link in the released manifest points at tablegoblin.com (or the Discord), never at the GitHub repo (owner 2026-12-13).
    The release workflow copies module.zip to creature-tokens-module/<version>/ on the site; `repo` is kept for the CLI's compatibility."""
    m = dict(manifest)
    m["version"] = version
    m["manifest"] = MANIFEST_URL                     # the site's copy (creature-tokens-module/module.json), updated by the release workflow
    m["download"] = f"{SITE}creature-tokens-module/{version}/module.zip"
    m["readme"] = NOTES_URL
    m["changelog"] = NOTES_URL
    m["bugs"] = BUGS_URL
    return m


def main(argv=None) -> int:
    ap = argparse.ArgumentParser(description=__doc__.split("\n\n")[0])
    ap.add_argument("--version", required=True)
    ap.add_argument("--repo", default="TableGoblin/TG-Wiki")
    ap.add_argument("--api", default=DEFAULT_API)
    ap.add_argument("--api-dir", default=None)
    ap.add_argument("--no-fetch", action="store_true")
    ap.add_argument("--require-fetch", action="store_true")
    ap.add_argument("--out", default=str(MODULE / "dist"))
    args = ap.parse_args(argv)
    version = re.sub(r"^(table-goblin-creature-tokens-)?v", "", args.version)

    if not args.no_fetch:
        try:
            written = refresh(reader(args.api, args.api_dir))
            print(f"refreshed {len(written)} snapshot files from {args.api_dir or args.api}")
        except (OSError, ValueError) as e:
            if args.require_fetch:
                print(f"ERROR: the data API could not be read: {e}")
                return 1
            print(f"warn: the data API could not be read ({e}); keeping the committed snapshot")

    manifest = stamp(json.loads((MODULE / "module.json").read_text(encoding="utf-8")), version, args.repo)
    files = shipped_files()
    errors = check(manifest, files)
    for e in errors:
        print(f"  ERROR {e}")
    if errors:
        return 1

    out = Path(args.out)
    out.mkdir(parents=True, exist_ok=True)
    manifest_bytes = (json.dumps(manifest, indent=2, ensure_ascii=False) + "\n").encode("utf-8")
    (out / "module.json").write_bytes(manifest_bytes)
    with zipfile.ZipFile(out / "module.zip", "w", zipfile.ZIP_DEFLATED) as z:
        for f in files:
            rel = f.relative_to(MODULE).as_posix()
            z.writestr(rel, manifest_bytes if rel == "module.json" else f.read_bytes())
    total = sum(f.stat().st_size for f in files)
    print(f"built v{version}: {len(files)} files, {total // 1024} KB before compression -> {out / 'module.zip'}")
    print(f"manifest URL: {manifest['manifest']}")
    return 0


if __name__ == "__main__":
    sys.exit(main())
