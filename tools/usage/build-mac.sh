#!/bin/sh
# Assemble an ad-hoc signed local launcher on the current Mac. No key inside.
set -eu
umask 077
cd "$(dirname "$0")/../.."
out=${1:?Specify a new absolute output directory ending in .app}
case "$out" in /*.app) ;; *) exit 2 ;; esac
[ ! -e "$out" ] || { echo "Output already exists" >&2; exit 1; }
work=$(mktemp -d)
trap 'rm -rf "$work"' EXIT
app="$work/Report.app"
contents="$app/Contents"
resources="$contents/Resources"
mkdir -p "$contents/MacOS" "$resources" "$work/AppIcon.iconset"
cp tools/usage/dashboard.html public/clay/osan-twin.png "$resources/"
for width in 16 32 128 256 512; do
  for scale in 1 2; do
    size=$((width*scale))
    suffix=''
    if [ "$scale" = 2 ]; then suffix='@2x'; fi
    sips -z "$size" "$size" "$resources/osan-twin.png" --out "$work/AppIcon.iconset/icon_${width}x${width}${suffix}.png" >/dev/null
  done
done
iconutil -c icns "$work/AppIcon.iconset" -o "$resources/AppIcon.icns"
cat >"$contents/Info.plist" <<'PLIST'
<?xml version="1.0" encoding="UTF-8"?>
<plist version="1.0"><dict>
<key>CFBundleExecutable</key><string>OsanReport</string>
<key>CFBundleIdentifier</key><string>app.vercel.osan-twin.usage-report</string>
<key>CFBundleName</key><string>오산 트윈 이용 분석</string>
<key>CFBundlePackageType</key><string>APPL</string>
<key>CFBundleVersion</key><string>2</string>
<key>CFBundleShortVersionString</key><string>1.1</string>
<key>CFBundleIconFile</key><string>AppIcon</string>
<key>LSUIElement</key><true/>
</dict></plist>
PLIST
plutil -lint "$contents/Info.plist"
swiftc -parse-as-library -O tools/usage/Report.swift -o "$contents/MacOS/OsanReport"
codesign -s - --options runtime --timestamp=none "$app"
codesign --verify --strict "$app"
"$contents/MacOS/OsanReport" --check
mv "$app" "$out"
