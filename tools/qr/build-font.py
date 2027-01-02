"""Make a local, no-hinting WOFF2 from the reviewed Gaegu Bold 1.00.

uv run --no-project --with fonttools==4.59.2 --with brotli==1.1.0 python tools/qr/build-font.py /path/to/Gaegu-Bold.ttf
Keep the source OFL.txt next to the input. This tool does not access the network.
"""
import hashlib
import io
from pathlib import Path
import sys

from fontTools import subset
from fontTools.ttLib import TTFont


def reviewed(path, expected):
    data = path.read_bytes()
    if hashlib.sha256(data).hexdigest() != expected:
        raise ValueError(f"Review the upstream file before updating {path.name}")
    return data


source = Path(sys.argv[1])
raw = reviewed(source, "cc38a4af9506a45254d1ce07c589ec473d9e5f0be319e5a77b17c214903f8c1c")
license_text = reviewed(source.with_name("OFL.txt"), "53a9ce47085d9fef613c7ecb3730dc80d25962510bbea231b89564f58240f251")
font = TTFont(io.BytesIO(raw), recalcTimestamp=False)
options = subset.Options()
options.hinting = False
options.name_IDs = ["*"]
glyphs = subset.Subsetter(options=options)
glyphs.populate(unicodes=font.getBestCmap())
glyphs.subset(font)
font.flavor = "woff2"
output = io.BytesIO()
font.save(output)
data = output.getvalue()
fingerprint = hashlib.sha256(data).hexdigest()[:10]
assets = Path(__file__).resolve().parents[2] / "public"
target = assets / "fonts" / f"gaegu-qr-{fingerprint}.woff2"
target.parent.mkdir(exist_ok=True)
target.write_bytes(data)
(assets / "licenses" / "gaegu.txt").write_bytes(b"\n".join(line.rstrip() for line in license_text.split(b"\n")))
print(target.name, len(data))
