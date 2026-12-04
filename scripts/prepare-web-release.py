#!/usr/bin/env python3
"""Prepare one atomic web release with content-addressed assets and an SW commit.

Unchanged JS/CSS/image URLs keep their previous fingerprint. The service worker
can then reuse their verified bytes rather than redownloading the whole app.
Run after tests and before the atomic FTP publisher. Does not touch the APK.
"""
import argparse
import hashlib
import json
import os
from pathlib import Path
import re

def digest(path):
    return hashlib.sha256(path.read_bytes()).hexdigest()

def prepare(root, commit):
    if not re.fullmatch(r"[0-9a-f]{40}", commit):
        raise ValueError("Invalid commit SHA")
    index = root / "index.php"
    worker = root / "sw.js"
    html = index.read_text(encoding="utf-8")
    sw = worker.read_text(encoding="utf-8")
    marker = 'content="__DAG_BUILD_COMMIT__"'
    if html.count(marker) != 1:
        raise ValueError("Missing deployment build identity")
    html = html.replace(marker, 'content="' + commit + '"')

    # Only local files. A unique content hash gives a stable URL on no-op
    # releases, including for assets referenced from index.php without ?v.
    def local_file(url):
        if not re.fullmatch(r"/?[a-zA-Z0-9_.\\-/]+", url):
            return None
        relative = url.lstrip("/")
        if any(part in (".", "..") for part in Path(relative).parts):
            return None
        path = root / relative
        return path if path.is_file() else None

    asset_pattern = re.compile(
        r'(?P<prefix>(?:src|href)=")(?P<path>/?[A-Za-z0-9_.\\-/]+'
        r'\\.(?:js|css|svg|png|webp|json|woff2))'
        r'(?:\\?v=(?P<version>[a-zA-Z0-9_.-]+))?(?P<suffix>")'
    )
    referenced = set()
    def version(match):
        target = local_file(match.group("path"))
        if target is None:
            return match.group(0)
        fingerprint = digest(target)[:12]
        original = match.group("version") or "1"
        prefix = original.split("-")[0] if re.fullmatch(r"\\d+-[0-9a-f]{12}", original) else original
        path = "/" + match.group("path").lstrip("/")
        referenced.add(path)
        return match.group("prefix") + match.group("path") + "?v=" + prefix + "-" + fingerprint + match.group("suffix")
    html, count = asset_pattern.subn(version, html)
    if count < 2:
        raise ValueError("Missing local JS/CSS assets to version")
    index.write_text(html, encoding="utf-8")

    sw_marker = "const DAG_SHELL_BUILD_COMMIT = '__DAG_SW_BUILD_COMMIT__';"
    if sw.count(sw_marker) != 1:
        raise ValueError("Missing service worker release identity")
    sw = sw.replace(sw_marker, "const DAG_SHELL_BUILD_COMMIT = '" + commit + "';")
    worker.write_text(sw, encoding="utf-8")

    # The static CORE_ASSETS list provides a development fallback; the actual
    # published PWA precaches these content-fingerprinted URLs from HTML.
    match = re.search(r"const CORE_ASSETS = \\[([\\s\\S]*?)\\];", sw)
    if not match:
        raise ValueError("Service worker asset list missing")
    listed = re.findall(r"'(/[^']+)'", match.group(1))
    html_assets = [
        "/" + m.group("path").lstrip("/") + "?v=" + m.group("version")
        for m in asset_pattern.finditer(html)
        if m.group("version") and local_file(m.group("path"))
    ]
    distinct = dict.fromkeys(["/", "/index.php"] + listed + html_assets)
    files = {}
    for url in distinct:
        pathname = url.split("?", 1)[0]
        if pathname == "/":
            path = index
        else:
            path = local_file(pathname)
        if path is None:
            raise ValueError("Missing release asset: " + url)
        # Do not download a second un-hashed copy when the HTML uses a
        # content-hashed URL for the same path.
        if "?v=" in url and not re.search(r"-[0-9a-f]{12}$", url):
            if pathname in referenced:
                continue
        files[url] = digest(path)

    payload = {"commit": commit, "assets": files}
    (root / "web-assets-manifest.json").write_text(
        json.dumps(payload, ensure_ascii=False, sort_keys=True, indent=2) + "\n",
        encoding="utf-8"
    )
    print("WEB_RELEASE_PREPARED", commit, "references", count, "verified assets", len(files))

if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    parser.add_argument("--root", type=Path, default=Path("."))
    parser.add_argument("--commit", default=os.environ.get("GITHUB_SHA", ""))
    args = parser.parse_args()
    prepare(args.root.resolve(), args.commit)
