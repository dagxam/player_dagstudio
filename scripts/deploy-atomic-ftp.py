#!/usr/bin/env python3
"""Atomic, restartable FTP publication for shared hosting.

The normal bulk FTP action must exclude these files. In particular it must
not STOR directly onto the live index.php: that creates a transient 200/0-byte
response and a white screen in mobile browsers.

Only replace an existing file after the entire new file has been uploaded,
and commit the deployment markers last. Never delete user data, sessions,
playlists, uploads, or other server-owned state.
"""
import ftplib
import os
from pathlib import Path
import ssl
import time

HOST = os.environ["FTP_SERVER"]
USER = os.environ["FTP_USERNAME"]
PASSWORD = os.environ["FTP_PASSWORD"]
DIRECTORY = os.environ["FTP_SERVER_DIR"]
PROTOCOL = os.getenv("FTP_PROTOCOL", "ftp").lower()
PORT = int(os.getenv("FTP_PORT", "21"))
COMMIT = os.environ["GITHUB_SHA"]
ROOT = Path(".").resolve()

if PROTOCOL not in ("ftp", "ftps"):
    raise SystemExit("Unsupported FTP protocol")
if len(COMMIT) != 40 or not all(c in "0123456789abcdef" for c in COMMIT):
    raise SystemExit("Invalid deployment commit")
if not DIRECTORY.startswith("/www/") or not DIRECTORY.endswith("/"):
    raise SystemExit("Unsafe web root")

# Upload controllers before the entrypoint. This includes all PHP endpoints
# and local CSS/JS loaded by the website. FTP bulk sync handles fonts/images.
files = sorted(
    [p for p in ROOT.iterdir() if p.is_file() and
     (p.suffix in (".php", ".js", ".css") or p.name in (".htaccess", "manifest.json", "web-assets-manifest.json"))
     and p.name != "index.php"],
    key=lambda p: (p.suffix not in (".php",), p.name),
)
files.append(ROOT / "index.php")
files.append(ROOT / "deploy-version.txt")
files.append(ROOT / ("deploy-" + COMMIT + ".txt"))
for f in files:
    if not f.is_file():
        raise SystemExit("Release file missing: " + f.name)

def connect():
    ftp = (ftplib.FTP_TLS(context=ssl.create_default_context())
           if PROTOCOL == "ftps" else ftplib.FTP())
    ftp.connect(HOST, PORT, timeout=22)
    ftp.login(USER, PASSWORD)
    if PROTOCOL == "ftps":
        ftp.prot_p()
    ftp.set_pasv(True)
    ftp.cwd(DIRECTORY)
    ftp.voidcmd("TYPE I")
    return ftp

def atomic_upload(ftp, path):
    name = path.name
    staged = name + ".staged-" + COMMIT[:12]
    backup = name + ".rollback-" + COMMIT[:12]
    size = path.stat().st_size
    if size <= 0:
        raise ValueError("Empty release file: " + name)

    # Never write directly onto the live URL.
    with path.open("rb") as source:
        ftp.storbinary("STOR " + staged, source, blocksize=32768)

    remote_size = ftp.size(staged)
    if remote_size is None or int(remote_size) != size:
        raise IOError("Incomplete staged upload " + name)

    try:
        # Some FTP servers can atomically replace an existing file directly.
        ftp.rename(staged, name)
        return
    except ftplib.error_perm:
        pass

    # On servers that prohibit replace-over-existing, move the old file aside,
    # promote the complete staging file, restore the old file if promotion fails.
    try:
        ftp.delete(backup)
    except ftplib.error_perm:
        pass
    try:
        ftp.rename(name, backup)
    except ftplib.error_perm as error:
        # If there was no old file, a normal rename should have worked.
        raise IOError("Could not make rollback copy for " + name) from error
    try:
        ftp.rename(staged, name)
    except Exception:
        try:
            ftp.rename(backup, name)
        except Exception:
            print("URGENT: rollback failed for", name, flush=True)
        raise
    try:
        ftp.delete(backup)
    except ftplib.all_errors:
        pass

for index, path in enumerate(files, 1):
    last_error = None
    for attempt in range(1, 5):
        ftp = None
        try:
            # A new FTP control connection per file avoids the hosting server's
            # repeated 3-4-operations control-socket timeout.
            ftp = connect()
            atomic_upload(ftp, path)
            print("ATOMIC_DEPLOY_OK", index, len(files), path.name,
                  path.stat().st_size, flush=True)
            last_error = None
            break
        except (ftplib.all_errors, OSError, IOError, ValueError) as error:
            last_error = error
            print("ATOMIC_DEPLOY_RETRY", path.name, attempt,
                  str(error)[:160], flush=True)
            if attempt < 4:
                time.sleep(2 * attempt)
        finally:
            if ftp:
                try:
                    ftp.close()
                except OSError:
                    pass
    if last_error is not None:
        raise SystemExit("ATOMIC_DEPLOY_FAILED: " + path.name + ": " + str(last_error))

print("ATOMIC_WEB_DEPLOY_COMPLETE", COMMIT, "files", len(files), flush=True)
