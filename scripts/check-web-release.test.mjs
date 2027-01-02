// No git or deployment access required. These fixtures also run inside a Git archive.
import { execFileSync } from "node:child_process";
import test from "node:test";

const check = source => execFileSync("python3", ["-B", "-c", `
import io, os, pathlib, runpy, tarfile, tempfile
from unittest.mock import patch
module = runpy.run_path("scripts/prepare-web-release.py")
def reject(fn, *args):
    try:
        fn(*args)
    except (ValueError, FileExistsError):
        return
    raise AssertionError("unexpected acceptance")
def tar(entries):
    stream = io.BytesIO()
    with tarfile.open(fileobj=stream, mode="w:gz") as t:
        for path, data in entries:
            entry = tarfile.TarInfo(path)
            if data is None:
                entry.type = tarfile.SYMTYPE
                entry.linkname = "other"
                t.addfile(entry)
            else:
                entry.size = len(data)
                t.addfile(entry, io.BytesIO(data))
    return stream.getvalue()
${source}
`]);

test("웹 배포 파일에는 검증 자료와 앱 설정만 허용하고 비밀·DB·로컬 산출물은 거절한다",()=>check(`
allowed = module["allowed"]
for path in (".env", ".env.example", "public/.env.prod.json", "public/fonts/unlisted.woff2", "src/../token.json", "/docs/guide.md",
             "data/debug.log", "src/.vercel/project.json", "src/private-key.json", "data/a.sqlite",
             "src/cache/temp.ts", "public/cookies.json", "data/credentials.json", "relay/.dev.vars",
             "relay/package-lock.json", "relay/unlisted.mjs", "src/node_modules/a.ts"):
    assert not allowed(path), path
for path in ("src/app/dong/[name]/page.tsx", "public/llms.txt", "public/fonts/gaegu-qr-a44771825a.woff2", "docs/osan-file-audit.json",
             "scripts/check-source-site.test.mjs", "relay/src/tago.ts", "relay/test-auth.mjs", "package-lock.json"):
    assert allowed(path), path
unpack = module["unpack"]
assert unpack(tar([("x", b"ok")]), {"x"}) == {"x": b"ok"}
for entries in [[("x", None)], [("x",b"a"),("x",b"a")], [("../x",b"a")], [("/x", b"a")], []]:
    reject(unpack, tar(entries), {"x"})
`));

test("복원 시 구성 파일 중복·누락·덮어쓰기와 내용 변경을 감지한다",()=>check(`
encode, restore = module["encode"], module["restore"]
outer, inner = set(module["DIRECT"]), set(module["RESTORE"]) | {"src/lib/data.ts"}
original = {p:p.encode() for p in outer|inner}
files = [encode(p,original[p]) for p in sorted(outer)]
def bundle(pairs):
    return encode(module["ARCHIVE"], tar(pairs))
files.append(bundle([(p,original[p]) for p in sorted(inner)]))
assert restore(files, original, inner)==original
reject(restore, files[:-1], original, inner)
reject(restore, files[1:], original, inner)
reject(restore, files + files[:1], original, inner)
reject(restore, files + [encode("other.json",b"")], original, inner)
for path in ("package.json","src/lib/data.ts"):
    modified = [(p, b"x" if p==path else original[p]) for p in inner]
    reject(restore, files[:-1]+[bundle(modified)], original, inner)
`));

test("검증 전용 빌드는 운영 연결과 인증 값을 상속하지 않고 결과 파일을 덮어쓰지 않는다",()=>check(`
with tempfile.TemporaryDirectory() as tmp:
    path = pathlib.Path(tmp)/"out"
    save = module["save"]
    reject(save, module["ROOT"]/"test-release-out", b"[]", {})
    save(path, b"[]", {})
    assert (path/"files.json").read_bytes() == b"[]"
    reject(save, path, b"changed", {})
    assert (path/"files.json").read_bytes() == b"[]"
with patch.dict(os.environ, {"DATABASE_URL":"example", "NEIS_API_KEY":"mock"}):
    with patch("subprocess.run") as call:
        module["rehearse"]({"example":b"test"}, False)
        passed = call.call_args.kwargs["env"]
        assert not any(k in passed for k in ("DATABASE_URL","NEIS_API_KEY"))
        assert passed["NEXT_TELEMETRY_DISABLED"]=="1"
`));

test("분할 업로드와 파일 참조로 원래 묶음을 복원하고 요청별 용량과 지문을 검증한다",()=>check(`
import base64, hashlib, json
encode, split = module["encode"], module["split_upload"]
raw = tar([("data/terrain.json", b"a")])
archive = encode(module["ARCHIVE"], raw)
direct = encode("vercel.json", b"{}")
def pack(rows):
    return json.dumps(rows, separators=(",", ":")).encode()
payload = pack([archive, direct])
reject(split, pack([direct]))
reject(split, pack([archive, direct, archive]))
reject(split, pack([{**archive, "encoding":"utf8"}]))
reject(split, pack([{**archive, "data":"bad!"}]))
reject(split, pack([archive, {"file":"large", "data":"x"*9_900_000}]))
with tempfile.TemporaryDirectory() as tmp:
    out = pathlib.Path(tmp)/"out"
    module["save"](out, payload, {}, split=True)
    assert (out/"files.json").read_bytes()==payload
    receipt = json.loads((out/"receipt.json").read_bytes())
    assert set(receipt["parts"])=={"archive-upload.json","files-ref.json"}
    for name, meta in receipt["parts"].items():
        data = (out/name).read_bytes()
        assert len(data)==meta["bytes"]
        assert hashlib.sha256(data).hexdigest()==meta["sha256"]
    upload = json.loads((out/"archive-upload.json").read_bytes())
    refs = json.loads((out/"files-ref.json").read_bytes())
    content = base64.b64decode(upload["requestBody"], validate=True)
    assert content==raw
    assert refs[0]=={"file":module["ARCHIVE"],"size":len(content),
                     "sha":hashlib.sha1(content,usedforsecurity=False).hexdigest()}
    assert upload["contentLength"]==refs[0]["size"]
    assert upload["xVercelDigest"]==refs[0]["sha"]
    refs[0] = encode(refs[0]["file"], content)
    assert pack(refs)==payload
`));
