#!/usr/bin/env python3
"""
Download a Chrome Web Store extension as a .crx and unpack it into a folder that
Playwright can side-load with --load-extension.

Playwright cannot drive the Web Store install flow, and branded Chrome ignores
--load-extension from 137 onwards, so the unpacked folder is the only way to use a
store extension inside an automated browser.

Usage: python scripts/unpack-crx.py <extensionId> <targetDir>
"""

import io
import json
import os
import struct
import sys
import urllib.request
import zipfile

CRX_URL = (
    "https://clients2.google.com/service/update2/crx"
    "?response=redirect&acceptformat=crx2,crx3&prodversion=131.0.0.0&x=id%3D{ext_id}%26uc"
)


def download_crx(ext_id: str) -> bytes:
    request = urllib.request.Request(
        CRX_URL.format(ext_id=ext_id),
        headers={
            "User-Agent": (
                "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 "
                "(KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36"
            )
        },
    )
    with urllib.request.urlopen(request, timeout=60) as response:
        return response.read()


def strip_crx_header(payload: bytes) -> bytes:
    if payload[:4] != b"Cr24":
        raise SystemExit("Not a CRX file (bad magic)")
    version = struct.unpack("<I", payload[4:8])[0]
    if version == 3:
        header_size = struct.unpack("<I", payload[8:12])[0]
        return payload[12 + header_size:]
    if version == 2:
        pubkey_len, sig_len = struct.unpack("<II", payload[8:16])
        return payload[16 + pubkey_len + sig_len:]
    raise SystemExit(f"Unsupported CRX version: {version}")


def main() -> None:
    if len(sys.argv) != 3:
        raise SystemExit(__doc__)
    ext_id, target_dir = sys.argv[1], sys.argv[2]

    raw = download_crx(ext_id)
    os.makedirs(target_dir, exist_ok=True)

    # Keep the original archive next to the unpacked folder: if the store listing ever
    # disappears or changes, the working version can be restored offline by unpacking it.
    archive_path = target_dir.rstrip("/\\") + ".crx"
    with open(archive_path, "wb") as handle:
        handle.write(raw)

    archive = zipfile.ZipFile(io.BytesIO(strip_crx_header(raw)))
    archive.extractall(target_dir)

    manifest_path = os.path.join(target_dir, "manifest.json")
    if not os.path.exists(manifest_path):
        raise SystemExit(f"No manifest.json extracted into {target_dir}")
    manifest = json.load(open(manifest_path, encoding="utf-8"))
    print(json.dumps({
        "id": ext_id,
        "dir": target_dir,
        "crxArchive": archive_path,
        "name": manifest.get("name"),
        "version": manifest.get("version"),
        "manifestVersion": manifest.get("manifest_version"),
        "permissions": manifest.get("permissions"),
        "hostPermissions": manifest.get("host_permissions"),
        "background": manifest.get("background"),
        "contentScripts": [c.get("matches") for c in manifest.get("content_scripts", [])],
    }, indent=2))


if __name__ == "__main__":
    main()
