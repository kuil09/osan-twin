#!/usr/bin/env node
// Local scanner QA. Usage: node tools/qr/assess.mjs /absolute/path/to/manifest.json
// [{ id, label, style: "standard" | "pen", url, file: "/.../1080-square.png" }]
import { execFileSync } from "node:child_process";
import { copyFile, mkdir, mkdtemp, readFile, writeFile } from "node:fs/promises";
import sharp from "sharp";
import jsQR from "jsqr";
import { dirname, isAbsolute, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import process from "node:process";

const here = dirname(fileURLToPath(import.meta.url));
sharp.cache(false);
const readers = ["vision", "ci", "jsQR"];
const modes = [
  ["original", "png", "1080 px PNG, unmodified bytes"],
  ["small360", "png", "360 px PNG"],
  ["small180", "png", "180 px PNG"],
  ["jpeg180", "jpg", "180 px JPEG Q65"],
  ["rotate180", "png", "180 px tile rotated 8 degrees on white, no cropping"],
  ["perspective180", "png", "216 px frame, 150 px top edge, 180 px base, 166 px height"],
  ["card540", "jpg", "540 px synthetic messenger card, 180 px QR, JPEG Q72"],
  ["stress120", "png", "120 px PNG stress case"],
  ["stress120jpeg", "jpg", "120 px JPEG Q55 stress case"],
];
const white = "#ffffff";
const jpeg = quality => ({ quality, chromaSubsampling: "4:2:0" });
const resize = (source, size) => sharp(source).flatten({ background: white })
  .toColourspace("srgb").resize(size, size, { kernel: sharp.kernel.lanczos3 });

// Invert a plane homography, not a linear row warp. Vertex order in the
// destination (clockwise) is [34,25], [184,25], [196,191], [16,191].
// Sample at 2x with bilinear interpolation, then antialias to the final size.
async function perspective(tile) {
  const { data, info } = await sharp(tile).removeAlpha().toColourspace("srgb")
    .raw().toBuffer({ resolveWithObject: true });
  const n = info.width, edge = 432;
  if (n !== 360 || info.channels !== 3 || info.height !== n) throw Error("Unexpected RGB input");
  const out = Buffer.alloc(edge * edge * 3, 255);
  for (let y = 0; y < edge; y++) {
    const t = ((y + .5) / 2 - 25) / 166;
    if (t < 0 || t >= 1) continue;
    const width = 150 + 30 * t, left = 34 - 18 * t;
    const sy = Math.min(n - 1, Math.max(0, n * t * 180 / width - .5));
    const iy = Math.min(n - 2, Math.floor(sy)), v = sy - iy;
    for (let x = 0; x < edge; x++) {
      const s = ((x + .5) / 2 - left) / width;
      if (s < 0 || s >= 1) continue;
      const sx = Math.min(n - 1, Math.max(0, n * s - .5));
      const ix = Math.min(n - 2, Math.floor(sx)), u = sx - ix;
      const p = (iy * n + ix) * 3, q = p + 3 * n;
      for (let k = 0; k < 3; k++) {
        const top = (1-u) * data[p+k] + u * data[p+k+3];
        const bottom = (1-u) * data[q+k] + u * data[q+k+3];
        out[(y*edge+x)*3+k] = Math.round((1-v)*top + v*bottom);
      }
    }
  }
  return sharp(out, { raw: { width: edge, height: edge, channels: 3 } }).resize(216,216).png();
}

// Synthetic context solely for occupancy/recognition testing. There is no
// second QR code, external resource, product photography or real contact data.
async function card(tile) {
  const bg = Buffer.from([
    '<svg width="1080" height="1080" xmlns="http://www.w3.org/2000/svg">',
    '<rect width="1080" height="1080" fill="#eef6f7"/>',
    '<rect x="40" y="40" rx="44" width="1000" height="1000" fill="#fff"/>',
    '<path fill="#086679" d="M86 94h284v40H86zm0 120h826v77H86z"/>',
    '<path fill="#d9eaee" d="M86 345h756v39H86zm0 76h864v39H86zm0 76h526v39H86z"/>',
    '<path fill="#254b5b" d="M86 717h422v40H86zm0 84h390v38H86z"/>',
    '<rect x="86" y="903" width="357" height="82" rx="40" fill="#0a7080"/>',
    '</svg>',
  ].join(""));
  const composed = await sharp(bg).composite([{ input: tile, left: 660, top: 660 }]).png().toBuffer();
  return resize(composed, 540).jpeg(jpeg(72));
}

async function* views(file) {
  yield null;
  const tile = await resize(file, 360).png().toBuffer();
  yield sharp(tile);
  const small = await resize(file, 180).png().toBuffer();
  yield sharp(small);
  yield sharp(small).jpeg(jpeg(65));
  yield sharp(small).rotate(8, { background: white }).png();
  yield await perspective(tile);
  yield await card(tile);
  const stress = await resize(file, 120).png().toBuffer();
  yield sharp(stress);
  yield sharp(stress).jpeg(jpeg(55));
}

async function readJS(path) {
  const { data, info } = await sharp(path).flatten({ background: white })
    .toColourspace("srgb").ensureAlpha().raw().toBuffer({ resolveWithObject: true });
  const pixels = new Uint8ClampedArray(data.buffer, data.byteOffset, data.byteLength);
  const qr = jsQR(pixels, info.width, info.height, { inversionAttempts: "attemptBoth" });
  return qr ? [qr.data] : [];
}

function readApple(folder) {
  const lines = execFileSync("swift", [join(here, "qrapple.swift"),folder], {
    stdio: ["ignore", "pipe", "inherit"], encoding: "utf8", maxBuffer: 32 * 1024 * 1024,
  }).trim().split("\n");
  const results = new Map();
  for (const line of lines) {
    const { file, vision, ci } = JSON.parse(line);
    if (results.has(file) || typeof file !== "string" || !Array.isArray(vision) || !Array.isArray(ci)) {
      throw Error("Unexpected qrapple output");
    }
    results.set(file, { vision, ci });
  }
  return results;
}

function judge(values, url) {
  // A conflicting second code is not a successful result, even if one was right.
  if (values.some(value => typeof value !== "string")) throw Error("Invalid payload type");
  const status = !values.length ? "miss" : values.every(s => s === url) ? "ok" : "wrong";
  return { status, values };
}

function score(cases) {
  return Object.fromEntries(readers.map(reader => {
    const tally = { ok: 0, wrong: 0, miss: 0, total: cases.length };
    for (const c of cases) tally[c[reader].status]++;
    return [reader, { ...tally, percent: +(100 * tally.ok / tally.total).toFixed(1) }];
  }));
}

function summarize(rows) {
  const all = rows.flatMap(row => row.cases);
  return {
    scores: score(all),
    byVariant: Object.fromEntries(modes.map(([key]) => [key, score(all.filter(c => c.variant === key))])),
  };
}

async function run(manifestFile) {
  const rows = JSON.parse(await readFile(manifestFile, "utf8"));
  if (!Array.isArray(rows) || !rows.length) throw Error("Expected a non-empty manifest array");
  const seen = new Set();
  for (const [i, row] of rows.entries()) {
    if (![row?.file, row?.id, row?.url, row?.label].every(s => typeof s === "string" && s.trim())
        || !isAbsolute(row.file) || !["pen","standard"].includes(row.style)
        || !/^https?:\/\//.test(row.url) || !URL.canParse(row.url)) {
      throw Error("Invalid manifest record at index " + i);
    }
    const key = JSON.stringify([row.style, row.id]);
    if (seen.has(key)) throw Error("Duplicate style and id: " + key);
    seen.add(key);
    const meta = await sharp(row.file).metadata();
    if (meta.format !== "png" || meta.width !== 1080 || meta.height !== 1080) {
      throw Error("Expected a 1080×1080 PNG: " + row.file);
    }
  }

  const dir = await mkdtemp(join(dirname(manifestFile), "assessment-"));
  const folder = join(dir, "images");
  await mkdir(folder);
  const entries = [];
  for (const [index, { id, label, style, file, url }] of rows.entries()) {
    const prefix = String(index + 1).padStart(3, "0") + "-" + style;
    const cases = [];
    for await (const image of views(file)) {
      const [variant, ext] = modes[cases.length];
      const name = prefix + "-" + variant + "." + ext;
      const path = join(folder, name);
      if (image) await image.toFile(path);
      else await copyFile(file, path);
      cases.push({ variant, file: name, jsQR: judge(await readJS(path), url) });
    }
    if (cases.length !== modes.length) throw Error("Incomplete transforms for " + id);
    entries.push({ id, label, style, file, url, cases });
  }

  const apple = readApple(folder);
  for (const entry of entries) {
    for (const c of entry.cases) {
      const found = apple.get(c.file);
      if (!found) throw Error("Missing qrapple output: " + c.file);
      c.vision = judge(found.vision, entry.url);
      c.ci = judge(found.ci, entry.url);
      apple.delete(c.file);
    }
    entry.scores = score(entry.cases);
  }
  if (apple.size) throw Error("Unexpected files in scanner output");
  const byStyle = Object.fromEntries([...new Set(rows.map(r => r.style))].map(style =>
    [style, summarize(entries.filter(row => row.style === style))]));
  const report = {
    manifest: manifestFile,
    images: folder,
    variants: Object.fromEntries(modes.map(([key, , hint]) => [key, hint])),
    rule: "Exact URL string only. Empty detections are misses. Mixed or unequal payloads are wrong.",
    ...summarize(entries), byStyle, entries,
  };
  const path = join(dir, "results.json");
  await writeFile(path, JSON.stringify(report, null, 2) + "\n", "utf8");
  console.log("style / id   " + readers.join(" · ") + "   (일치/전체, 오독, 미검출)");
  for (const row of entries) {
    const stats = readers.map(key => {
      const s = row.scores[key];
      return s.ok + "/" + s.total + " " + s.percent + "% (" + s.wrong + ", " + s.miss + ")";
    });
    console.log(row.style + "/" + row.id + " " + row.label + "  " + stats.join(" · "));
  }
  console.log(path);
  if (Object.values(report.scores).some(s=>s.wrong || s.miss)) process.exitCode=1;
}

if (process.argv.length !== 3) {
  console.error("Usage: node assess.mjs <manifest.json>");
  process.exitCode = 64;
} else {
  await run(resolve(process.argv[2]));
}
