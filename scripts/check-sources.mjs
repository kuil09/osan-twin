// Offline repository audit. Does not read .env, send requests or change source dates.
import { districtSections } from "./check-facility-districts.mjs";
import { evidenceFile } from "./check-portal-releases.mjs";
import { facilitySections } from "./facility-provenance.mjs";
import { createHash } from "node:crypto";
import { existsSync, readFileSync, readdirSync, statSync, writeFileSync } from "node:fs";
import { dirname, join, relative, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const base = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const read = name => readFileSync(join(base, name), "utf8");
const json = name => JSON.parse(read(name));
const inventory = "docs/data-sources.md";
const manifest = "data/manifest.json";
const sha = value => createHash("sha256").update(value).digest("hex");
const link = (file, name=file) => "[" + name.replaceAll("[","\\[").replaceAll("]","\\]") + "](" +
  relative("docs", file).split("/").map(encodeURIComponent).join("/") + ")";
const code = value => "`" + value + "`";
const exists = name => existsSync(join(base,name)) && statSync(join(base,name)).isFile();
const sizeMB = bytes => Number((bytes / 1e6).toFixed(3));
function files(dir) {
  return readdirSync(join(base,dir), {withFileTypes:true}).flatMap(entry => {
    if (entry.name.startsWith(".") || entry.name === "node_modules") return [];
    const name = join(dir,entry.name);
    if (entry.isSymbolicLink()) throw Error("심볼릭 링크는 검사 범위에서 허용하지 않습니다. " + name);
    return entry.isDirectory() ? files(name) : [name];
  }).sort();
}
function matches(pattern, path) {
  if (pattern === "data/bus_shapes/*.json") return /^data\/bus_shapes\/GGB\d+\.json$/.test(path);
  if (pattern === "public/home/*") return /^public\/home\/(?:icon|marker)_[A-Za-z]+\.png$/.test(path);
  if (pattern === "public/clay/*") return /^public\/clay\/[^/]+\.(?:webp|png|svg)$/.test(path);
  return pattern === path;
}

export function owners(families, paths, field) {
  const byName = new Map();
  for(const row of families) {
    for(const pattern of row[field]) {
      const found=paths.filter(p=>matches(pattern,p));
      if(!found.length)throw Error(row.id+" · 목록에만 있는 "+field+" "+pattern);
      for(const name of found) {
        if(byName.has(name)) throw Error("중복 "+field+" "+name);
        byName.set(name,row);
      }
    }
  }
  const missing=paths.filter(name=>!byName.has(name));
  if(missing.length)throw Error("출처 등록 누락 · "+field+" "+missing.join(", "));
  return byName;
}

// The package is a historical boundary, not a list to infer from whatever
// files happen to be on disk now. Recomputing checksums cannot change it.
const initialFiles = [
  "apt_profiles.json", "buildings.geojson", "bus_routes.json", "city_stats.json", "clinics.json",
  "dong_stats.json", "events.json", "facilities.geojson", "landuse.geojson", "live.json",
  "live_bus_sample.json", "pharmacies.json", "roads.geojson", "scenario_flood.json",
  "scenario_segyo3.json", "scenario_traffic.json", "stores.json", "terrain.json", "water.geojson", "welfare.json",
];
export function checkInitialPackage(pack) {
  if (pack?.generated_at_kst !== "2026-12-30T04:31:44+09:00" || pack.city !== "오산시 (경기도, 41370)" ||
      pack.crs !== "EPSG:4326 (WGS84)") throw Error("manifest 최초 생성 시각·도시·좌표계를 확인하세요.");
  const members=new Set(Array.isArray(pack.files) ? pack.files.map(row=>row?.file) : []);
  const missing=initialFiles.filter(name=>!members.has(name));
  if (missing.length || members.size !== initialFiles.length || pack.files?.length !== initialFiles.length)
    throw Error("manifest 초기 20개 파일 목록을 확인하세요. "+missing.join(", "));
}

// This is the legacy package manifest. Keep its file list and original
// extraction timestamp, even when source bytes are updated independently.
export function rebuildManifest(old, load) {
  if (!old.files?.length || new Set(old.files.map(f=>f.file)).size !== old.files.length)
    throw Error("manifest 파일 목록을 확인하세요.");
  const list=old.files.map(row=>{
    if (!/^[a-z0-9_]+\.(geo)?json$/.test(row.file) || row.file==="manifest.json") throw Error("manifest 파일 이름 오류");
    const value=load(row.file);
    return {...row,bytes:value.length,size_mb:sizeMB(value.length),sha256:sha(value)};
  });
  const bytes=list.reduce((n,row)=>n+row.bytes,0);
  return {...old,files:list,file_count:list.length,total_bytes:bytes,total_mb:sizeMB(bytes),
    max_file_mb:Math.max(...list.map(r=>r.size_mb))};
}

export function sourceShape(file, body) {
  if (!/\.((geo)?json)$/.test(file))return "";
  const row=JSON.parse(body);
  if(Array.isArray(row))return "배열 "+row.length;
  if(!row||typeof row!=="object")throw Error(file+" · 자료 구조를 확인하세요.");
  const keys = ["features","items","rows","stores","buildings","programs","complexes","merchants",
    "routes","stops","index","lessons","events","files","buses","values_dm","schools","academies",
    "GGJOBABARECRUSTM","JobFndtnPublJob","support_programs","waste_rules","constructions_and_closures","recent_business_changes"];
  const shape=keys.filter(k=>row[k] && typeof row[k]==="object").map(k=>k+" "+Object.keys(row[k]).length);
  const stamps=["asOf","date","checkedAt","checked_at","checkedOn","collected_at","generated_at","generated_at_kst",
    "liftsAsOf","shopsAsOf","coordinatesAsOf","station_no_release","itsCheckedAt","viewerCheckedAt","started_at"]
    .filter(k=>typeof row[k]==="string" && /^\d{4}-\d\d-\d\d/.test(row[k]))
    .map(k=>k+" "+row[k].slice(0,10));
  return [...(shape.length?shape:["최상위 키 "+Object.keys(row).length]),...stamps].join(" · ");
}

function digest(paths) {
  const h=createHash("sha256");
  for(const path of [...paths].sort())h.update(path+"\0"+sha(readFileSync(join(base,path)))+"\n");
  return h.digest("hex").slice(0,16);
}

export function envNames(text) {
  // Includes the accessor in live/keys.ts, Worker bindings and Python importers.
  const names=new Set();
  const collect=(source,pattern)=>{ for (const m of source.matchAll(pattern)) names.add(m[1]); };
  collect(text,/(?:\benv(?:\??\.|\[["']|\(["'])|os\.(?:environ\.get|getenv)\(["']|os\.environ\[["'])([A-Z][A-Z0-9_]+)/g);
  // Optional bindings can be declared on a narrower Worker type and
  // accessed through an alias, e.g. const safety = env as Env & SafetyEnv.
  for (const [,decl] of text.matchAll(/\b(?:interface|type)\s+\w*Env\b[^{;\n]*\{([^}]*)\}/g))
    collect(decl,/\b([A-Z][A-Z0-9_]+)\??\s*:/g);
  for (const [,alias] of text.matchAll(/\b(?:const|let)\s+(\w+)\s*=\s*env\b/g))
    collect(text,new RegExp("\\b"+alias+"\\??\\.([A-Z][A-Z0-9_]+)\\b","g"));
  return [...names].sort();
}

function anchors(contents) {
  const raw=contents.replace(/```[^]*?```/g,"");
  const found=new Set([...raw.matchAll(/<a\s+id="([^"]+)"/g)].map(m=>m[1]));
  for (const [,heading] of raw.matchAll(/^#{1,6}\s+(.+)$/gm)) {
    const slug=heading.trim().toLowerCase().replace(/[^\p{L}\p{N}\p{M} _-]/gu,"").replace(/ /g,"-");
    found.add(slug);
  }
  return found;
}

function verifyLinks(filename, contents, generatedSections) {
  const raw=contents.replace(/```[^]*?```/g,"");
  for(const match of raw.matchAll(/\]\(([^)\s]+)\)/g)) {
    const [location,fragment]=match[1].split("#");
    const target=location.split("?")[0];
    if(target.startsWith("/")||/^(?:https?:|tel:|mailto:)/.test(target))continue;
    const path=target ? resolve(base,dirname(filename),decodeURIComponent(target)) : join(base,filename);
    const isInventory=path===join(base,inventory);
    if (!path.startsWith(base+"/") || (!isInventory && !existsSync(path)))
      throw Error(filename+" · 연결할 파일이 없습니다. "+target);
    if (fragment && path.endsWith(".md")) {
      const sections=isInventory ? generatedSections : anchors(readFileSync(path,"utf8"));
      if (!sections.has(decodeURIComponent(fragment))) throw Error(filename+" · 문서 제목이나 앵커를 확인하세요. "+match[1]);
    }
  }
}

export function sourceLink(url) {
  const u=new URL(url);
  if(u.protocol!=="https:" || u.username||u.password|| /[\s|<>]/.test(url) ||
      [...u.searchParams.keys()].some(k=>/(?:key|token|secret|password|signature|credential|auth)/i.test(k)))
    throw Error("인증정보 없는 공개 출처 주소만 등록하세요.");
  return url;
}

function requireFile(path) {
  if (!/^[A-Za-z0-9._/[\]-]+$/.test(path)||path.startsWith("/")||path.split("/").includes("..")||!exists(path))
    throw Error("검증할 파일이 없습니다. "+path);
}

export function generate() {
  const groups=json("docs/source-catalog.json");
  if (!groups.length || new Set(groups.map(g=>g.id)).size!==groups.length)throw Error("출처 ID가 빠졌거나 중복됩니다.");
  const src=files("src");
  const data=[...files("data"),...src.filter(p=>/\.(?:json|geojson|csv|tsv|jsonl|bin|sqlite|zip|gz|webp|png|ico|jpe?g|svg|avif|glb|gltf)$/.test(p)),
    ...files("public").filter(p=>!["public/llms.txt","public/webmcp.md"].includes(p))];
  const api=src.filter(p=>/^src\/app\/api\/.+\/route\.[tj]sx?$/.test(p));
  const paths=new Map(api.map(p=>[p.slice("src/app/api/".length,p.lastIndexOf("/")),p]));
  if(api.length!==paths.size)throw Error("중복 API 경로");
  const bundles=owners(groups,data,"files");
  const routes=owners(groups,[...paths.keys()],"routes");
  const moduleFiles=files("relay/src").filter(p=>p.endsWith(".ts"));
  const builders=files("scripts").filter(p=>/\.(?:py|mjs|ts|sh)$/.test(p)&&!/^scripts\/(?:check-|bench-)/.test(p));
  const tracked=new Set(groups.flatMap(g=>[...g.code,...g.views]));
  const logic=src.filter(p=>/\.[jt]sx?$/.test(p) && !p.endsWith(".d.ts") && !api.includes(p));
  for(const path of [...logic,...moduleFiles,...builders,...files("migrations").filter(p=>p.endsWith(".sql"))])
    if(!tracked.has(path))throw Error("화면·가공·중계·저장 경로 등록 누락 "+path);

  const listed = read("src/lib/data.ts").match(/export const DATA_FILES\s*=\s*\[([^]*?)\]/)?.[1];
  if (!listed)throw Error("공개 다운로드 목록을 확인하세요.");
  const published=new Set([...listed.matchAll(/["']([\w.]+)["']/g)].map(m=>"data/"+m[1]));
  if(!published.size)throw Error("공개 다운로드 목록이 비어 있습니다.");
  for(const key of published)if (!bundles.has(key))throw Error("공개 다운로드 원본 누락 "+key);

  const samples = new Map();
  for(const file of [...src.filter(p=>/\.[jt]sx?$/.test(p)),...moduleFiles,...builders]){
    for(const name of envNames(read(file))){
      if(!samples.has(name))samples.set(name,[]);
      samples.get(name).push(file);
    }
  }
  const guide=read("docs/architecture.md");
  const missing=[...samples.keys()].filter(k=>!guide.includes(code(k)));
  if (missing.length)throw Error("architecture.md에 설정의 용도와 미설정 동작을 적으세요. "+missing.join(", "));
  const guides=[...new Set(groups.map(g=>"docs/"+g.guide))];


  const out=[
    "# 데이터와 API 찾아보기","",
    "이 파일은 [출처 등록부](source-catalog.json)와 실제 파일에서 생성한다. 변경 절차는 [인수인계 안내](architecture.md)에 있다. 수치와 날짜는 현재 체크아웃한 자료의 메타데이터다. 기관의 최신 게시 여부와 실제 운영 응답은 별도로 확인한다.","",
    "정보 묶음 "+groups.length+"개 · 데이터 및 공개 자료 "+data.length+"개 · API "+api.length+"개 · 파일 다운로드 허용 목록 "+published.size+"개","","## 화면과 자료별 경로","",
    "화면에서 필요한 항목을 골라 상세 절차를 따라간다. 표의 ‘처리 이력’은 화면과 가공 코드, API 및 등록된 검사 파일의 경로와 내용에서 계산한 SHA-256 앞 16자리다. 이 값이 바뀌면 해당 묶음의 변환·캐시·표시 설명을 다시 검토한다.","",
    "| 묶음 | 제공자·근거 | 구성과 예외 | 상세 절차 | 처리 이력 |","|---|---|---|---|---|",
  ];
  for(const g of groups) {
    if(!/^[a-z][a-z0-9-]*$/.test(g.id) || !g.origin?.trim() || !g.use?.trim() || !g.title?.trim() ||
       !g.views.length || !g.code.length || !g.tests.length || !Array.isArray(g.sources)) throw Error("출처 설명·검사 누락 "+g.id);
    for(const file of ["docs/"+g.guide,...g.code,...g.views,...g.tests])requireFile(file);
    const sources=g.sources.map((url,n)=>{
      return "["+(n+1)+"]("+sourceLink(url)+")";
    }).join(" ");
    if (!g.sources.length && !["community","usage","system"].includes(g.id))
      throw Error("공식 출처 주소 누락 "+g.id);
    if (new Set(g.sources).size!==g.sources.length) throw Error("중복 출처 주소 "+g.id);
    const adapters=[...g.code,...g.views,...g.routes.map(route=>paths.get(route)),...g.tests];
    out.push("| ["+g.title+"](#"+g.id+") | "+g.origin+" "+sources+" | "+g.use+" | ["+g.guide+"]("+g.guide+") | "+code(digest(adapters))+" |");
  }
  out.push("","## API에서 역으로 찾기","","인자·상태 코드·응답 헤더는 해당 구현에서 확인한다. 인증키와 실제 주소, 사용자 요청은 이 문서에 포함하지 않는다.","",
    "| 요청 | 처리 경로 | 묶음 |","|---|---|---|");
  for (const [route,file] of paths) {
    const methods=[...read(file).matchAll(/export\s+(?:async\s+)?(?:function|const)\s+(GET|POST|PATCH|PUT|DELETE|OPTIONS|HEAD)\b/g)].map(m=>m[1]);
    if (!methods.length)throw Error("API 요청 방식 누락 "+file);
    const group=routes.get(route);
    out.push("| "+code(methods.join(" · "))+" | "+link(file,"/api/"+route)+" | ["+group.title+"](#"+group.id+") |");
  }
  out.push("","## 입력과 검증","","‘파일 API’는 "+code("/api/data/[file]")+"의 이름 허용 여부다. 지도 전용 압축, 편집, 필드 제거 및 라이선스 고지가 적용될 수 있다. ‘내부’ 자료도 선별한 값은 화면이나 API에 포함될 수 있다. 지문은 저장 자료의 경로와 SHA-256에서 계산하며 원본 추출일이나 운영 배포 시각을 뜻하지 않는다.");
  for(const g of groups) {
    out.push("",'<a id="'+g.id+'"></a>',"","### "+g.title,"",
      "- 원자료 및 처리 근거는 "+link("docs/"+g.guide,g.guide)+"에서 확인한다.",
      "- 화면 "+g.views.map(f=>link(f)).join(" · "),
      "- 구현 "+g.code.map(f=>link(f)).join(" · "),
      "- 검증 "+g.tests.map(f=>link(f)).join(" · "));
    if(!g.files.length)continue;
    out.push("","| 입력 | 공개 경로 | 자료 구조·시점 | 지문 |","|---|---|---|---|");
    for (const pattern of g.files) {
      const members=data.filter(path=>matches(pattern,path));
      const multiple=pattern.includes("*");
      const name=multiple?dirname(pattern):pattern;
      const access=published.has(pattern)?"파일 API":name.startsWith("public/")?"정적 공개":
        /\.(?:webp|png|ico|jpe?g|svg|avif|glb|gltf)$/.test(name)?"화면 에셋":"내부";
      const shape=multiple?"파일 "+members.length:/\.((geo)?json)$/.test(name)?sourceShape(name,read(name)):
        name.split(".").pop().toUpperCase()+" · "+statSync(join(base,name)).size+" B";
      out.push("| "+link(name,pattern)+" | "+access+" | "+(shape||"문서·표") + " | "+code(digest(members))+" |");
    }
  }
  if (bundles.has("src/lib/osan-catalog.json") || groups.some(g=>g.id==="poi")) {
    out.push(...facilitySections({
      features:json("data/facilities.geojson").features, catalog:json("src/lib/osan-catalog.json"),
      labels:json(manifest).ko_labels, proof:json("docs/facility-evidence.json"), releases:json(evidenceFile),
      fileAudit:json("docs/osan-file-audit.json"),
    }), ...districtSections(read));
  }
  out.push("","## 실행 설정의 참조 위치","","값과 등록 상태는 읽지 않는다. 사용처와 장애 시 동작은 [운영 설명](architecture.md)에서 확인한다.","",
    "| 이름 | 참조 파일 |","|---|---|");
  for(const name of [...samples.keys()].sort())out.push("| "+code(name)+" | "+samples.get(name).map(f=>link(f)).join(" · ")+" |");
  const generated=out.join("\n")+"\n";
  const sections=anchors(generated);
  const notes=[...files("docs"),...src,...files("public")].filter(p=>p.endsWith(".md") && p!==inventory);
  for(const page of new Set([...notes,...guides,"docs/architecture.md","docs/production.md","README.md","AGENTS.md","relay/README.md"]))
    verifyLinks(page, read(page), sections);
  verifyLinks(inventory, generated, sections);
  return generated;
}

export function audit({write=false, refreshManifest=false}={}) {
  const old=json(manifest);
  checkInitialPackage(old);
  const next=rebuildManifest(old,file=>readFileSync(join(base,"data",file)));
  if (JSON.stringify(old)!==JSON.stringify(next)) {
    const changed=next.files.filter((row,i)=>JSON.stringify(row)!==JSON.stringify(old.files[i])).map(row=>row.file);
    if(!write || !refreshManifest)throw Error("저장 자료와 manifest가 다릅니다. 변경 근거 확인 후 npm run sources:update -- --refresh-manifest · "+changed.join(", "));
    writeFileSync(join(base,manifest),JSON.stringify(next,null,2)+"\n");
  }
  const generated=generate();
  if(!exists(inventory)||read(inventory)!==generated){
    if(!write)throw Error("출처 문서가 현재 자료와 다릅니다. 변경 설명과 기준일을 대조한 후 npm run sources:update 실행");
    writeFileSync(join(base,inventory),generated);
  }
  return generated.split("\n")[4];
}

if (process.argv[1] && resolve(process.argv[1])===fileURLToPath(import.meta.url)) {
  try {
    const args=process.argv.slice(2);
    if(args.some(a=>!["--write","--refresh-manifest"].includes(a))||args.includes("--refresh-manifest")&&!args.includes("--write"))throw Error("지원 인자 --write [--refresh-manifest]");
    console.log(audit({write:args.includes("--write"),refreshManifest:args.includes("--refresh-manifest")}));
  }catch(error) {
    console.error(error instanceof Error ? error.message : "출처 검사 실패");
    process.exitCode=1;
  }
}
