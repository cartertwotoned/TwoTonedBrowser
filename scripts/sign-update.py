"""Writes the signed update feed for a release: update.json and update.json.sig.

The browser downloads both from the latest GitHub release, checks the signature
against the public key built into TwoTonedUpdater.sys.mjs, and only then trusts
the version, download links and checksums in update.json.

    python3 scripts/sign-update.py --key KEYFILE --out DIR \\
        --asset macos-arm64=dist/TwoToned.dmg [--asset windows-x64=dist/TwoToned-setup.exe] \\
        [--base-url https://github.com/OWNER/REPO/releases/download/vX.Y.Z/]

Each asset also gets a minisign signature, FILE.minisig, made with the same
key, so people can check a download came from TwoToned before opening it
(see "Check your download" in the README). The public key in minisign's
format: --minisign-pubkey.

KEYFILE holds the base64 Ed25519 private key (or set TWOTONED_UPDATE_KEY).
It must never be committed. Needs the "cryptography" package.
Also: --keygen KEYFILE makes a new key pair and prints the public key.
"""
import argparse
import base64
import datetime
import hashlib
import json
import os
import sys
from pathlib import Path

from cryptography.hazmat.primitives import serialization
from cryptography.hazmat.primitives.asymmetric.ed25519 import Ed25519PrivateKey

REPO = Path(__file__).resolve().parent.parent
REPO_URL = "https://github.com/cartertwotoned/TwoTonedBrowser"
PLATFORMS = {"macos-arm64", "windows-x64"}


def load_key(path):
    text = os.environ.get("TWOTONED_UPDATE_KEY") or (Path(path).read_text() if path else "")
    if not text.strip():
        sys.exit("No signing key: pass --key or set TWOTONED_UPDATE_KEY")
    return Ed25519PrivateKey.from_private_bytes(base64.b64decode(text.strip()))


def public_b64(key):
    raw = key.public_key().public_bytes(serialization.Encoding.Raw, serialization.PublicFormat.Raw)
    return base64.b64encode(raw).decode()


def keygen(path):
    path = Path(path)
    if path.exists():
        sys.exit(f"{path} already exists; not overwriting a signing key")
    key = Ed25519PrivateKey.generate()
    raw = key.private_bytes(serialization.Encoding.Raw, serialization.PrivateFormat.Raw,
                            serialization.NoEncryption())
    path.write_text(base64.b64encode(raw).decode() + "\n")
    path.chmod(0o600)
    print(f"Private key: {path} (keep it secret and backed up)")
    print(f"Public key for TwoTonedUpdater.sys.mjs: {public_b64(key)}")


def minisign_key_id(key):
    """minisign's 8-byte key id: any fixed value works, so it's derived from the public key."""
    raw = key.public_key().public_bytes(serialization.Encoding.Raw, serialization.PublicFormat.Raw)
    return hashlib.sha256(raw).digest()[:8]


def minisign_pubkey(key):
    raw = key.public_key().public_bytes(serialization.Encoding.Raw, serialization.PublicFormat.Raw)
    return base64.b64encode(b"Ed" + minisign_key_id(key) + raw).decode()


def minisign(key, path, out_dir):
    """Writes path's minisign signature (pre-hashed with BLAKE2b-512) to out_dir/NAME.minisig."""
    h = hashlib.blake2b(digest_size=64)
    with open(path, "rb") as f:
        for chunk in iter(lambda: f.read(1 << 20), b""):
            h.update(chunk)
    signature = key.sign(h.digest())
    trusted = f"timestamp:{int(datetime.datetime.now(datetime.timezone.utc).timestamp())}\tfile:{path.name}\thashed"
    global_signature = key.sign(signature + trusted.encode())
    text = (
        f"untrusted comment: TwoToned Browser signature\n"
        f"{base64.b64encode(b'ED' + minisign_key_id(key) + signature).decode()}\n"
        f"trusted comment: {trusted}\n"
        f"{base64.b64encode(global_signature).decode()}\n"
    )
    (out_dir / f"{path.name}.minisig").write_text(text)


def sha256(path):
    h = hashlib.sha256()
    with open(path, "rb") as f:
        for chunk in iter(lambda: f.read(1 << 20), b""):
            h.update(chunk)
    return h.hexdigest()


def main():
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--keygen", metavar="KEYFILE")
    ap.add_argument("--minisign-pubkey", action="store_true", help="print the public key in minisign's format")
    ap.add_argument("--key")
    ap.add_argument("--out", default=".")
    ap.add_argument("--asset", action="append", default=[], metavar="PLATFORM=FILE")
    ap.add_argument("--version", default=(REPO / "VERSION").read_text().strip())
    ap.add_argument("--firefox", default=(REPO / "firefox-version.txt").read_text().strip())
    ap.add_argument("--base-url", help="where the assets are downloaded from (ends with /)")
    args = ap.parse_args()

    if args.keygen:
        return keygen(args.keygen)

    key = load_key(args.key)
    if args.minisign_pubkey:
        return print(minisign_pubkey(key))
    base = args.base_url or f"{REPO_URL}/releases/download/v{args.version}/"
    if not base.endswith("/"):
        base += "/"
    assets = {}
    for item in args.asset:
        platform, _, file = item.partition("=")
        if platform not in PLATFORMS or not file:
            sys.exit(f"Bad --asset {item!r}; use one of {sorted(PLATFORMS)}=FILE")
        file = Path(file)
        assets[platform] = {"url": base + file.name, "sha256": sha256(file), "size": file.stat().st_size}
    if not assets:
        sys.exit("Give at least one --asset")

    manifest = {
        "version": args.version,
        "firefox": args.firefox,
        "published": datetime.datetime.now(datetime.timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ"),
        "notes_url": f"{REPO_URL}/releases/tag/v{args.version}",
        "assets": assets,
    }
    data = (json.dumps(manifest, indent=2) + "\n").encode()
    out = Path(args.out)
    out.mkdir(parents=True, exist_ok=True)
    (out / "update.json").write_bytes(data)
    (out / "update.json.sig").write_text(base64.b64encode(key.sign(data)).decode() + "\n")
    for item in args.asset:
        minisign(key, Path(item.partition("=")[2]), out)
    print(f"Signed TwoToned {args.version} with key {public_b64(key)}")
    print(f"Wrote {out / 'update.json'} and {out / 'update.json.sig'}")


if __name__ == "__main__":
    main()
