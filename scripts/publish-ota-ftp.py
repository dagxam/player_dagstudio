#!/usr/bin/env python3
"""Publish versioned OTA ZIP before the manifest using short-lived FTP sessions."""
import ftplib
import hashlib
import json
import os
from pathlib import Path
import re
import ssl
import time

PUBLISH_DIR = Path("ota-publish")
MANIFEST_NAME = "DAGSTUDIO-PLAYER-web-version.json"
manifest_path = PUBLISH_DIR / MANIFEST_NAME
meta = json.loads(manifest_path.read_text(encoding="utf-8"))
version = str(meta.get("version", ""))
commit = str(meta.get("commit", ""))
checksum = str(meta.get("checksum", ""))

if not re.fullmatch(r"\d+\.\d+\.\d+", version):
    raise SystemExit("Invalid OTA version")
if not re.fullmatch(r"[a-f0-9]{40}", commit) or commit != os.environ["GITHUB_SHA"]:
    raise SystemExit("OTA manifest commit mismatch")
if not re.fullmatch(r"[a-f0-9]{64}", checksum):
    raise SystemExit("Invalid OTA checksum")
bundle_name = f"DAGSTUDIO-PLAYER-web-{version}.zip"
bundle = PUBLISH_DIR / bundle_name
if meta.get("url") != f"https://pl.khaib.ru/ota/{bundle_name}":
    raise SystemExit("Invalid OTA download URL")
if meta.get("sha256") != checksum:
    raise SystemExit("OTA checksums disagree")
if not bundle.is_file() or bundle.stat().st_size == 0:
    raise SystemExit("OTA bundle is missing")
with bundle.open("rb") as stream:
    sha = hashlib.file_digest(stream, "sha256").hexdigest()
if sha != checksum:
    raise SystemExit("OTA bundle checksum mismatch")

HOST = os.environ["FTP_SERVER"]
USER = os.environ["FTP_USERNAME"]
PASSWORD = os.environ["FTP_PASSWORD"]
PROTOCOL = os.getenv("FTP_PROTOCOL", "ftp").lower()
PORT = int(os.getenv("FTP_PORT", "21"))
DIRECTORY = os.getenv("FTP_SERVER_DIR", "")
if DIRECTORY != "/www/pl.khaib.ru/ota/":
    raise SystemExit("Unexpected OTA destination")
if PROTOCOL not in ("ftp", "ftps"):
    raise SystemExit("Unsupported FTP protocol")

def connect():
    ftp = (ftplib.FTP_TLS(context=ssl.create_default_context())
           if PROTOCOL == "ftps" else ftplib.FTP())
    ftp.connect(HOST, PORT, timeout=22)
    ftp.login(USER, PASSWORD)
    if PROTOCOL == "ftps":
        ftp.prot_p()
    ftp.set_pasv(True)
    ftp.cwd("/www/pl.khaib.ru/")
    try:
        ftp.cwd("ota")
    except ftplib.error_perm:
        ftp.mkd("ota")
        ftp.cwd("ota")
    ftp.voidcmd("TYPE I")
    return ftp

def publish_atomic(ftp, path):
    name = path.name
    staged = f"{name}.staged-{commit[:12]}"
    previous = f"{name}.rollback-{commit[:12]}"
    local_size = path.stat().st_size
    if local_size <= 0:
        raise IOError("Cannot publish an empty OTA file")
    with path.open("rb") as source:
        ftp.storbinary("STOR " + staged, source, blocksize=32768)
    remote_size = ftp.size(staged)
    if remote_size is None or int(remote_size) != local_size:
        raise IOError(f"Incomplete OTA upload: {name}")
    try:
        ftp.rename(staged, name)
        return
    except ftplib.error_perm:
        pass
    try:
        ftp.delete(previous)
    except ftplib.error_perm:
        pass
    ftp.rename(name, previous)
    try:
        ftp.rename(staged, name)
    except Exception:
        try:
            ftp.rename(previous, name)
        except ftplib.all_errors:
            print("URGENT: OTA rollback failed", name, flush=True)
        raise
    try:
        ftp.delete(previous)
    except ftplib.all_errors:
        pass

# Only advertise the new version after its entire ZIP has been published.
for path in (bundle, manifest_path):
    last_error = None
    for attempt in range(1, 5):
        ftp = None
        try:
            ftp = connect()
            publish_atomic(ftp, path)
            print("OTA_ATOMIC_UPLOAD_OK", path.name, path.stat().st_size, flush=True)
            last_error = None
            break
        except ftplib.all_errors + (OSError, ValueError) as error:
            last_error = error
            print("OTA_ATOMIC_RETRY", path.name, attempt,
                  str(error)[:180], flush=True)
            if attempt < 4:
                time.sleep(2 * attempt)
        finally:
            if ftp is not None:
                try:
                    ftp.close()
                except OSError:
                    pass
    if last_error is not None:
        raise SystemExit(f"OTA_ATOMIC_UPLOAD_FAILED: {path.name}: {last_error}")
print("OTA_ATOMIC_PUBLICATION_COMPLETE", version, commit, flush=True)
