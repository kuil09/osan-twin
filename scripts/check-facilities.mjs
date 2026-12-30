import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createHash } from "node:crypto";

const read = name => readFileSync(new URL("../data/" + name, import.meta.url));
const manifest = JSON.parse(read("manifest.json"));
const data = {};
for (const name of ["facilities.geojson", "dong_stats.json"]) {
  const bytes = read(name);
  const entry = manifest.files.find(file => file.file === name);
  assert.equal(bytes.length, entry.bytes, name);
  assert.equal(createHash("sha256").update(bytes).digest("hex"), entry.sha256, name);
  data[name] = JSON.parse(bytes).features;
}
const sources = new Map([
  ["ev_charger", "15013115"], ["heat_shelter", "15013199"], ["protected_tree", "15013194"],
  ["public_toilet", "15012892"], ["cctv_official", "15013094"], ["childcare", "childcare_84"],
]);
const counts = new Map();
const children = new Map();
for (const { properties: p, geometry } of data["facilities.geojson"]) {
  if (!sources.has(p.t)) continue;
  assert.equal(p.source_id, sources.get(p.t), p.n);
  assert.match(p.reference_date, /^\d{4}-\d{2}-\d{2}$/);
  assert.equal(new Date(p.reference_date).toISOString().slice(0, 10), p.reference_date);
  const [lon, lat] = geometry.coordinates;
  assert(lon >= 126.99 && lon <= 127.11 && lat >= 37.12 && lat <= 37.21, p.n);
  counts.set(p.t, (counts.get(p.t) ?? 0) + 1);
  if (p.t === "childcare") {
    assert(["exact", "complex_center"].includes(p.prec), p.n);
    children.set(p.hd, (children.get(p.hd) ?? 0) + 1);
  }
}
assert.equal(counts.size, sources.size);
for (const { properties: dong } of data["dong_stats.json"]) {
  assert.equal(children.get(dong.name) ?? 0, dong.facilities.childcare ?? 0, dong.name);
  children.delete(dong.name);
}
assert.equal(children.size, 0);
console.table(Object.fromEntries(counts));
