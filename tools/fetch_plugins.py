#!/usr/bin/env python3
import json
import pathlib
import shutil
import sys
import urllib.request

ROOT = pathlib.Path(__file__).resolve().parent.parent
LIST = ROOT / "tools" / "preinstalled_plugins.txt"
TREE_URL = "https://api.github.com/repos/JannisX11/blockbench-plugins/git/trees/master?recursive=1"
PLUGINS_URL = "https://cdn.jsdelivr.net/gh/JannisX11/blockbench-plugins@master/plugins.json"
UPDATES_URL = "https://cdn.jsdelivr.net/gh/JannisX11/blockbench-plugins@master/updates.json"
RAW_URL = "https://cdn.jsdelivr.net/gh/JannisX11/blockbench-plugins@master/"
OUT = ROOT / "android" / "app" / "src" / "plugins" / "assets" / "web"
LOCK = ROOT / "tools" / "plugins.lock.json"


def fetch(url, timeout=45):
    request = urllib.request.Request(
        url,
        headers={
            "User-Agent": "Blockbench-Android-Build",
            "Accept": "application/vnd.github+json, application/json, */*",
        },
    )
    with urllib.request.urlopen(request, timeout=timeout) as response:
        return response.read()


def version_tuple(value):
    return tuple(int(part) for part in str(value).split(".") if part.isdigit())


def read_requested():
    items = []
    for raw in LIST.read_text(encoding="utf-8").split(","):
        raw = raw.strip()
        if not raw:
            continue
        plugin_id, version = raw.rsplit("@", 1)
        items.append((plugin_id.strip(), version.strip()))
    return items


def main():
    requested = read_requested()
    if not requested:
        raise SystemExit(f"empty plugin list: {LIST}")

    plugins = json.loads(fetch(PLUGINS_URL))
    updates = json.loads(fetch(UPDATES_URL))
    tree_data = json.loads(fetch(TREE_URL))
    if tree_data.get("truncated"):
        raise SystemExit("GitHub tree response is truncated")
    tree = {
        entry["path"]: entry
        for entry in tree_data["tree"]
        if entry.get("type") == "blob"
    }
    commit = tree_data.get("sha", "unknown")

    selected = {}
    assets = {}
    missing = []
    mismatches = []

    for plugin_id, requested_version in requested:
        meta = plugins.get(plugin_id)
        if not meta:
            missing.append(f"{plugin_id} (not in plugins.json)")
            continue
        new_format = bool(meta.get("new_repository_format")) or (
            meta.get("min_version")
            and version_tuple(meta["min_version"]) >= (4, 8, 0)
        )
        source_path = (
            f"plugins/{plugin_id}/{plugin_id}.js"
            if new_format
            else f"plugins/{plugin_id}.js"
        )
        if source_path not in tree:
            missing.append(f"{plugin_id} ({source_path})")
            continue
        files = [source_path]
        for path in tree:
            if path.startswith(f"plugins/{plugin_id}/") and path != source_path:
                files.append(path)
        selected[plugin_id] = {
            "version": str(meta.get("version", requested_version)),
            "requested_version": requested_version,
            "source": source_path,
            "new_repository_format": bool(new_format),
            "files": sorted(files),
        }
        for path in files:
            assets[path] = tree[path].get("size", 0)
        if str(meta.get("version")) != requested_version:
            mismatches.append(
                f"{plugin_id}: pedida {requested_version}, disponible {meta.get('version')}"
            )

    if missing:
        raise SystemExit("plugins unavailable:\n" + "\n".join(missing))

    OUT.mkdir(parents=True, exist_ok=True)
    generated_plugins = OUT / "plugins"
    if generated_plugins.exists():
        shutil.rmtree(generated_plugins)
    (OUT / "plugins.json").unlink(missing_ok=True)
    for path in sorted(assets):
        target = OUT / path
        target.parent.mkdir(parents=True, exist_ok=True)
        target.write_bytes(fetch(RAW_URL + path))

    subset = {plugin_id: plugins[plugin_id] for plugin_id in selected}
    (OUT / "plugins.json").write_text(
        json.dumps(subset, ensure_ascii=False, indent=2) + "\n", encoding="utf-8"
    )
    subset_updates = {
        plugin_id: updates[plugin_id] for plugin_id in selected if plugin_id in updates
    }
    (OUT / "plugins").mkdir(parents=True, exist_ok=True)
    (OUT / "plugins" / "updates.json").write_text(
        json.dumps(subset_updates, ensure_ascii=False, indent=2) + "\n",
        encoding="utf-8",
    )
    preinstalled = [
        {"id": plugin_id, "version": selected[plugin_id]["version"]}
        for plugin_id in selected
    ]
    (OUT / "plugins" / "preinstalled.json").write_text(
        json.dumps(preinstalled, ensure_ascii=False, indent=2) + "\n",
        encoding="utf-8",
    )

    lock = {
        "source": "JannisX11/blockbench-plugins",
        "commit": commit,
        "plugins": selected,
        "version_mismatches": mismatches,
    }
    LOCK.write_text(
        json.dumps(lock, ensure_ascii=False, indent=2) + "\n", encoding="utf-8"
    )

    total = sum(assets.values())
    print(f"plugins: {len(selected)}")
    print(f"files: {len(assets)}")
    print(f"bytes: {total}")
    print(f"lock: {LOCK.relative_to(ROOT)}")
    for line in mismatches:
        print("warning:", line)


if __name__ == "__main__":
    sys.exit(main())
