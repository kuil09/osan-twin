"""Prepare and rehearse a Vercel source upload. Never pushes or deploys.

Run in a trusted checkout. All inputs are from one Git commit, not the working
tree. The packaged build command restores the audited files before prebuild.
"""
import argparse
import base64
import hashlib
import io
import json
import os
from pathlib import Path
import re
import subprocess
import tarfile
import tempfile

ROOT = Path(__file__).resolve().parents[1]
ARCHIVE = "map-data.tar.gz"
BUILD_COMMAND = "tar -xzf map-data.tar.gz && npm run build"
# The builder can normalize these between upload and prebuild.
RESTORE = ("next.config.ts", "vercel.json", "package.json", "scripts/migrate.mjs")
DIRECT = (*RESTORE, "eslint.config.mjs", "tsconfig.json", "package-lock.json")
NOTES = ("AGENTS.md", "README.md")
RELAY = ("relay/README.md", "relay/wrangler.jsonc", "relay/tsconfig.json",
         "relay/package.json", "relay/generate-allowlist.py", "relay/test-auth.mjs")
EXTENSIONS = {
    "src": {".ts", ".tsx", ".json", ".css", ".ico", ".webp", ".md"},
    "data": {".json", ".geojson"},
    "public": {".png", ".svg", ".webp", ".txt", ".csv", ".md"},
    "docs": {".md", ".json"},
    "scripts": {".mjs", ".py"},
    "migrations": {".sql"},
}


def git(*args):
    return subprocess.check_output(["git", *args], cwd=ROOT)


def safe_name(name):
    return (isinstance(name, str) and re.fullmatch(r"[a-zA-Z0-9_./\[\]-]+", name)
            and all(p and not p.startswith(".") for p in name.split("/")))


def allowed(name):
    if not safe_name(name):
        return False
    if re.fullmatch(r"public/fonts/gaegu-qr-[a-f0-9]{10}\.woff2", name):
        return True
    if name in DIRECT or name in NOTES or name in RELAY or name == "docs/ads.txt.example":
        return True
    if name.startswith("relay/"):
        return bool(re.fullmatch(r"relay/(?:src/[\w/-]+\.ts|check-[\w-]+\.test\.mjs)", name))
    folder = name.split("/")[0]
    if Path(name).suffix not in EXTENSIONS.get(folder, ()):
        return False
    # Do not ship local key material, temporary caches, databases or credentials.
    if re.search(r"(^|/)(node_modules|cache|tmp|backups?|logs?)(/|$)", name, re.I):
        return False
    if re.search(r"(^|/)(?:credentials?|tokens?|cookies?|secrets?|service-account|private-key)(?:[.-]|$)",
                 name, re.I):
        return False
    return True


def manifest(commit):
    names = set()
    for entry in git("ls-tree", "-rz", "--full-tree", commit).split(b"\0"):
        if not entry:
            continue
        meta, name = entry.decode().split("\t", 1)
        if name.split("/")[0] not in EXTENSIONS and name not in DIRECT + NOTES and not allowed(name):
            continue  # root .env.example, Git settings, Worker-only tooling
        if not meta.startswith("100644 blob ") or not allowed(name):
            raise ValueError("Review file type or publishing scope: " + name)
        names.add(name)
    if not set(DIRECT + NOTES + RELAY).issubset(names):
        raise ValueError("Required configuration or handoff file missing")
    return names


def unpack(raw, accepted):
    """Read regular files only. Never extract a tar path into the filesystem."""
    result = {}
    with tarfile.open(fileobj=io.BytesIO(raw), mode="r:*") as archive:
        for member in archive:
            if member.isdir() and safe_name(member.name):
                continue
            key = member.name
            if not (member.isfile() and safe_name(key) and key in accepted and key not in result):
                raise ValueError("Invalid archive path, file type or duplicate")
            result[key] = archive.extractfile(member).read()
    if result.keys() != accepted:
        raise ValueError("Some tracked paths are absent from the archive")
    return result


def encode(name, data):
    return {"file": name, "data": base64.b64encode(data).decode("ascii"), "encoding": "base64"}


def restore(files, originals, nested):
    received = {}
    for item in files:
        name = item["file"]
        if (not safe_name(name) or name in received or item["encoding"] != "base64"
                or (name != ARCHIVE and name not in originals)):
            raise ValueError("Unexpected upload entry")
        received[name] = base64.b64decode(item["data"], validate=True)
    if ARCHIVE not in received or not set(DIRECT).issubset(received):
        raise ValueError("Incomplete upload")
    inside = unpack(received.pop(ARCHIVE), nested)
    if received.keys() & inside.keys() != set(RESTORE):
        raise ValueError("Unexpected overlap")
    if any(received[key] != inside[key] for key in RESTORE):
        raise ValueError("Inconsistent bootstrap files")
    combined = {**received, **inside}
    if combined != originals:
        raise ValueError("Rehearsal does not match the selected commit")
    return combined


def prepare(commit):
    names = manifest(commit)
    direct = {p for p in names if p in DIRECT or p.startswith(("public/", "migrations/"))
              or (p.startswith("src/") and not p.startswith(("src/components/", "src/lib/")))}
    nested = (names - direct) | set(RESTORE)
    originals = unpack(git("archive", "--format=tar", commit, "--", *sorted(names)), names)
    archive = git("archive", "--format=tar.gz", commit, "--", *sorted(nested))
    files = [encode(key, content) for key, content in originals.items() if key in direct]
    files.append(encode(ARCHIVE, archive))
    payload = json.dumps(files, separators=(",", ":")).encode("ascii")
    restored = restore(json.loads(payload), originals, nested)
    receipt = {
        "commit": commit, "files": len(files), "restored": len(restored), "bytes": len(payload),
        "sha256": hashlib.sha256(payload).hexdigest(), "buildCommand": BUILD_COMMAND,
    }
    return payload, receipt, restored


def rehearse(restored, build):
    with tempfile.TemporaryDirectory(prefix="osan-build-") as temp:
        work = Path(temp)
        for name, content in restored.items():
            path = work / name
            path.parent.mkdir(exist_ok=True, parents=True)
            path.write_bytes(content)
        env = {"PATH": os.environ["PATH"], "HOME": temp, "NEXT_TELEMETRY_DISABLED": "1",
               "LANG": "en_US.UTF-8", "CI": "1"}
        if build:
            deps = ROOT / "node_modules"
            if not (deps / "next").is_dir():
                raise ValueError("Install dependencies in the checkout with npm ci")
            (work / "node_modules").symlink_to(deps, target_is_directory=True)
            # Includes prebuild. No client keys or runtime database URL are passed.
            command = ["npm", "run", "build"]
        else:
            command = ["node", "scripts/check-sources.mjs"]
        subprocess.run(command, check=True, env=env, cwd=work)


def split_upload(payload):
    """Stage two Vercel requests locally. This does not contact the provider."""
    files = json.loads(payload)
    indexes = [i for i, row in enumerate(files) if row["file"] == ARCHIVE]
    if len(indexes) != 1:
        raise ValueError("Expected one verified archive")
    index = indexes[0]
    archive = files[index]
    if archive.get("encoding") != "base64" or not archive.get("data"):
        raise ValueError("Expected an inline archive")
    raw = base64.b64decode(archive["data"], validate=True)
    # Vercel uses a SHA-1 file identifier. Keep SHA-256 on the delivery receipt.
    digest = hashlib.sha1(raw, usedforsecurity=False).hexdigest()
    files[index] = {"file": ARCHIVE, "sha": digest, "size": len(raw)}
    upload = {"requestBody": archive["data"], "xVercelDigest": digest, "contentLength": len(raw)}
    requests = {"archive-upload.json": upload, "files-ref.json": files}
    parts = {name: json.dumps(body, separators=(",", ":")).encode("ascii")
             for name, body in requests.items()}
    if any(len(body) > 9_900_000 for body in parts.values()):
        raise ValueError("Split payload still too large for the 10 MB request limit")
    return parts


def save(directory, payload, receipt, *, split=False):
    target = directory.resolve()
    if ROOT == target or ROOT in target.parents or directory.is_symlink():
        raise ValueError("Output must be a new folder outside the repository")
    parts = split_upload(payload) if split else {}
    if parts:
        receipt["parts"] = {name: {"bytes": len(data), "sha256": hashlib.sha256(data).hexdigest()}
                            for name, data in parts.items()}
    target.mkdir(mode=0o700, exist_ok=False)
    for name, data in [("files.json", payload), *parts.items(),
                       ("receipt.json", (json.dumps(receipt, indent=2) + "\n").encode())]:
        with (target / name).open("xb") as stream:
            stream.write(data)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--build", action="store_true", help="Run the local production build on restored files")
    parser.add_argument("--out", type=Path, help="Write files.json and receipt.json in a new private directory")
    parser.add_argument("--split", action="store_true", help="Also prepare archive upload and its file reference")
    args = parser.parse_args()
    if args.split and not args.out:
        parser.error("--split requires --out")
    commit = git("rev-parse", "--verify", "HEAD^{commit}").decode().strip()
    payload, receipt, restored = prepare(commit)
    rehearse(restored, args.build)
    if args.out:
        save(args.out, payload, receipt, split=args.split)
    print(json.dumps(receipt, indent=2))


if __name__ == "__main__":
    try:
        main()
    except (OSError, ValueError, tarfile.TarError, subprocess.CalledProcessError) as error:
        raise SystemExit(str(error)) from None
