// Offline inventory and matching rules. Only the explicit import command opens local originals.
import { evidenceFile, metadataURL, terms, validateReleases } from "./check-portal-releases.mjs";
import { createHash } from "node:crypto";
import { execFileSync } from "node:child_process";
import { readFileSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { resolve } from "node:path";
import { isDeepStrictEqual } from "node:util";

const quarter = "2026-09-30";
const standard = id => "https://www.data.go.kr/data/" + id + "/standard.do";
const dataFile = id => "https://www.data.go.kr/data/" + id + "/fileData.do";
const childcare = "https://info.childcare.go.kr/info/oais/openapi/OpenApiInfoSl.jsp?flag=VIEW&svcseq=84&total=42&limit=10";
const extract = {file:"south-korea-261231.osm.pbf"};
const osm = "https://download.geofabrik.de/asia/south-korea.html";
const archive = new Set(["cctv_official","ev_charger","heat_shelter","protected_tree","public_toilet"]);
const separate = new Set(["school_official","pharmacy","hospital_clinic"]);

// The historic HIRA source code covers two types. A display name alone never identifies a row.
// "catalog" contains the address position in the details produced by scripts/osan_catalog.py.
export const rules = Object.fromEntries([
  ["apartment_complex","datago_osan_apartments","3082160"],
  ["bus_stop_molit","datago_molit_bus_stops","15067528",{file:"15067528.csv",point:true}],
  ["cctv_official","std_osan_cctv","15013094"],
  ["childcare","childcare_84","childcare_84"],
  ["ev_charger","std_osan_ev_chargers","15013115"],
  ["factory","datago_osan_factories","15033599",{file:"15033599.csv"}],
  ["goodprice_store","datago_osan_goodprice","3082153",{catalog:1}],
  ["heat_shelter","std_osan_heat_shelters","15013199"],
  ["hospital_clinic","datago_hira_pharmacies","15051059",{file:"15051059.zip",point:true,quarter}],
  ["indoor_air_facility","datago_osan_indoor_air","15152164",{catalog:1}],
  ["indoor_playground","datago_osan_indoor_playgrounds","15128240",{catalog:1}],
  ["iot_repeater","datago_osan_iot_repeaters","15178010",{file:"15178010.csv",point:true}],
  ["kindergarten","osm_osan_childcare_kindergartens","osm",extract],
  ["knowledge_center","datago_osan_knowledge_centers","15116967",{catalog:0}],
  ["library","std_osan_libraries","15013109"],
  ["parking_lot","std_osan_parking_lots","15012896",{file:"15012896.csv",point:true}],
  ["pharmacy","datago_hira_pharmacies","15051059",{file:"15051059.zip",point:true,quarter}],
  ["protected_tree","std_osan_protected_trees","15013194"],
  ["public_toilet","std_osan_public_toilets","15012892"],
  ["rail_station","osm_pois_landuse","osm",extract],
  ["realtor","datago_osan_realtors","3063140",{file:"3063140.csv"}],
  ["school_official","std_osan_schools","15021148"],
  ["school_zone","std_osan_school_zones","15012891",{file:"15012891.csv",point:true}],
  ["sports_facility","datago_osan_sports","15033610",{catalog:1}],
  ["urban_park","std_osan_parks","15012890"],
  ["welfare_facility","datago_osan_welfare_facilities","3072088",{catalog:1}],
].map(([type,ds,id,params])=>[type,{ds,id,...params,
  url:ds.startsWith("std_") ? standard(id) : id==="childcare_84" ? childcare : id==="osm" ? osm : dataFile(id),
}]));

function ensure(ok, message) {
  if (!ok) throw Error(message);
}

function date(value, label) {
  ensure(typeof value==="string" && /^\d{4}-\d{2}-\d{2}$/.test(value) &&
    Number.isFinite(Date.parse(value)) && new Date(value).toISOString().slice(0,10)===value,
  label+" 날짜 확인");
  return value;
}

const normalize = value => String(value??"").normalize("NFC").replace(/\s+/gu,"");
const address = value => normalize(value).replace(/^(?:경기도|경기)?오산시/,"");
const pair = (name, addr) => normalize(name)&&address(addr) ? JSON.stringify([normalize(name),address(addr)]) : "";
const sha = value => createHash("sha256").update(value).digest("hex");
const signature = rows => sha(JSON.stringify(rows.map(row=>JSON.stringify(row)).sort()));
const coords = xy => Array.isArray(xy) && xy.length===2 && xy.every(Number.isFinite)
    && xy[0]>126.98 && xy[0]<127.12 && xy[1]>37.11 && xy[1]<37.22;
const near = (a,b) => coords(a)&&coords(b)&&Math.hypot((a[0]-b[0])*89000,(a[1]-b[1])*111200)<=1;

function indexBy(rows, keys) {
  const values = new Map();
  for (const row of rows) for (const key of new Set(keys(row))) {
    if (!key) continue;
    if (!values.has(key)) values.set(key,[]);
    values.get(key).push(row);
  }
  return values;
}

function fromCatalog(type, catalog) {
  const {id, catalog:pos}=rules[type];
  const entry=catalog.items.find(item=>item.id===id);
  ensure(entry?.rows.length && entry.rows.length===entry.count, id+" 카탈로그 원본 누락");
  return entry.rows.map(([name,detail,day])=>({
    name, addresses:[detail.split(" · ")[pos]], date:day,
  }));
}

// The PBF snapshot verifies coordinates only. Its timestamp says nothing about opening or operation.
function matchExtract(type, features, table) {
  const time=table.timestamp;
  ensure(/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\dZ$/.test(time) &&
    Number.isFinite(Date.parse(time)), type+" OSM 시점 확인");
  const day=date(time.slice(0,10),type);
  const matched=new Map(), seen=new Set();
  for (const f of features) {
    const p=f.properties;
    const candidates=table.rows.filter(r=>near(r.point,f.geometry.coordinates) &&
      normalize(r.name || (type==="kindergarten" ? type : ""))===normalize(p.n));
    ensure(candidates.length===1, type+" OSM 명칭·위치 단일 대조 실패");
    const id=candidates[0].element;
    ensure(/^(?:node|way)\/[1-9]\d*$/.test(id) && !seen.has(id),type+" OSM 식별자 확인");
    seen.add(id);
    const next={point_source:"https://www.openstreetmap.org/"+id,point_reference:day};
    ensure(!p.reference_date && !p.source_id && p.cs==="source",type+" OSM 좌표와 기관 기준일 구분");
    for (const k of Object.keys(next)) ensure(p[k]==null || p[k]===next[k],type+" 기존 위치 근거 확인");
    matched.set(f,next);
  }
  return {matched,ambiguous:0};
}

/** Return only pairs unique on both sides, rejecting conflicting identifiers or dated rows. */
export function matchRows(type, features, rows) {
  const spec=rules[type];
  const bus=type==="bus_stop_molit";
  const key=p=>bus ? p.sid : pair(p.n,p.addr);
  const left=indexBy(features,f=>[key(f.properties)]);
  const right=indexBy(rows,r=>bus ? [r.sid] : r.addresses.map(a=>pair(r.name,a)));
  // A source with both a lot and a street address may otherwise match two different points.
  const uses=new Map();
  for (const [k,group] of left) {
    for (const row of right.get(k)??[]) uses.set(row,(uses.get(row)??0)+group.length);
  }
  const matched=new Map();
  let ambiguous=0;
  for (const f of features) {
    const p=f.properties;
    ensure(p.ds===spec.ds && p.t===type,type+" 분류 오류");
    const k=key(p);
    const candidates=right.get(k)??[];
    if (candidates.length!==1 || uses.get(candidates[0])!==1) {
      if (candidates.length) ambiguous++;
      continue;
    }
    const row=candidates[0];
    if (bus) ensure(row.name===p.n && row.city===p.city && row.mno===(p.mno||"0"),
      type+" 정류장 번호와 세부 정보 불일치");
    const day=date(spec.quarter??row.date,type);
    if (spec.point) ensure(p.cs==="source" && near(f.geometry.coordinates,row.point),type+" 원본 좌표 불일치");
    if (p.source_id!=null) ensure(p.source_id===spec.id,type+" 기존 출처 불일치");
    if (p.reference_date!=null) ensure(p.reference_date===day,type+" 기존 기준일 불일치");
    matched.set(f,{source_id:spec.id,reference_date:day});
  }
  return {matched,ambiguous};
}

function groupsOf(features) {
  const byType=new Map(Object.keys(rules).map(t=>[t,[]]));
  for (const f of features) {
    const p=f.properties;
    const t=p.t;
    ensure(byType.has(t) && rules[t].ds===p.ds,"시설의 원본·유형 등록 확인 "+t);
    ensure(f.type==="Feature" && f.geometry?.type==="Point" && coords(f.geometry.coordinates),t+" 시설 좌표 확인");
    if (p.source_release) date(p.source_release,t);
    if (p.point_reference) date(p.point_reference,t);
    if (p.point_checked) date(p.point_checked,t);
    if (p.reference_date!=null) date(p.reference_date,t);
    byType.get(t).push(f);
  }
  for (const [t,fs] of byType) ensure(fs.length,t+" 시설 원본 누락");
  return byType;
}

// Binding also detects a date reassigned to the wrong feature without duplicating any address in Git.
function identities(features) {
  return signature(features.map(({geometry:g,properties:p})=>[
    p.ds,p.t,p.n,p.addr,p.cs,p.prec,g.coordinates,p.sid,p.city,p.mno,p.source_release,
    p.source_id,p.reference_date,p.point_source,p.point_reference,
  ]));
}

function validateTable(t, spec, table, catalog) {
  ensure(table && table.rows?.length>0 && Number.isInteger(table.total) && table.total>=table.rows.length,t+" 원본 누락");
  if (spec.ds.startsWith("datago_osan_"))
    ensure(table.total===catalog.items.find(c=>c.id===spec.id)?.count, t+" 카탈로그와 원본 행 수 불일치");
}

export function reconcile(features, catalog, raw, checkedOn) {
  const proof={checkedOn:date(checkedOn,"대조일"),files:raw.files,results:{}};
  const revised=structuredClone(features);
  for (const [t,fs] of groupsOf(revised)) {
    const spec=rules[t];
    if (spec.catalog==null && !spec.file) continue;
    const table=spec.file ? raw.datasets[t] : {rows:fromCatalog(t,catalog)};
    if (spec.file) validateTable(t,spec,table,catalog);
    const {matched,ambiguous}=spec.id==="osm" ? matchExtract(t,fs,table) : matchRows(t,fs,table.rows);
    ensure(matched.size+ambiguous===fs.length && (!spec.file || !ambiguous), t+" 원본 대조 보류 · 이름과 주소, 번호를 검토하세요.");
    for (const f of fs) {
      const next=matched.get(f);
      if (next) Object.assign(f.properties,next);
      else ensure(!f.properties.reference_date && !f.properties.source_id, t+" 복수 후보에 기준일이 있습니다.");
    }
    if (spec.file) proof.results[t]={
      file:spec.file, ...(table.member ? {member:table.member} : {}),
      ...(table.timestamp ? {timestamp:table.timestamp} : {}),
      total:table.total, selected:table.rows.length, matched:matched.size, identities:identities(fs),
    };
  }
  return {features:revised,proof};
}

function range(values) {
  const sorted=[...new Set(values.filter(Boolean))].sort();
  return !sorted.length ? "—" : sorted.length===1 ? sorted[0] : sorted[0]+" ~ "+sorted.at(-1)+" ("+sorted.length+"일)";
}

function counts(rows) {
  const nums=new Map();
  for (const label of rows) nums.set(label,(nums.get(label)??0)+1);
  return [...nums].sort(([a],[b])=>a<b ? -1 : a>b ? 1 : 0)
    .map(([k,n])=>"`"+k+"` "+n).join(" · ");
}

function validateProof(proof, byType) {
  const day=date(proof.checkedOn,"원본 대조");
  const files=[...new Set(Object.values(rules).filter(s=>s.file).map(s=>s.file))];
  ensure(isDeepStrictEqual(Object.keys(proof.files).sort(),files.sort()),"시설 원본 증빙 파일 목록");
  for (const name of files) {
    const f=proof.files[name];
    ensure(Number.isSafeInteger(f.bytes) && f.bytes>0 && /^[a-f0-9]{64}$/.test(f.sha256), "시설 원본 해시 "+name);
  }
  const expected=Object.keys(rules).filter(t=>rules[t].file);
  ensure(isDeepStrictEqual(Object.keys(proof.results).sort(),expected.sort()),"시설 원본 증빙 유형");
  for (const type of expected) {
    const spec=rules[type];
    const fs=byType.get(type);
    const r=proof.results[type];
    ensure(r.file===spec.file && Number.isSafeInteger(r.total) && Number.isSafeInteger(r.selected)
      && r.total>=r.selected && r.selected>=r.matched && r.matched===fs.length
      && r.identities===identities(fs), type+" 시설 대조 근거 변경 · 원본을 다시 비교하세요.");
    for (const {properties:p} of fs) {
      if (spec.id==="osm") ensure(p.point_reference===r.timestamp?.slice(0,10)
        && p.point_reference<=day && !p.reference_date && !p.source_id
        && /^https:\/\/www\.openstreetmap\.org\/(?:node|way)\/\d+$/.test(p.point_source),
      type+" OSM 좌표 근거 확인");
      else ensure(p.source_id===spec.id && p.reference_date && p.reference_date<=day
        && (!spec.quarter || p.reference_date===spec.quarter), type+" 시설 원본 기준일");
    }
  }
}

function catalogRows(catalog, releases, fileAudit) {
  date(fileAudit.checkedOn,"공식 CSV 대조일");
  ensure(Object.keys(fileAudit.items).length===catalog.items.filter(i => i.rows.length).length,
    "CSV 대조 목록의 자료 수가 달라졌습니다.");
  validateReleases(catalog, releases);
  const rows=[];
  const ids=new Set();
  date(catalog.asOf,"카탈로그");
  for (const entry of catalog.items) {
    const {id, name, provider, url, updated, api, count, rows:local}=entry;
    ensure(/^\d{7,8}$/.test(id) && !ids.has(id) && url===dataFile(id), "오산시 카탈로그 출처 "+id);
    ids.add(id);
    date(updated,id);
    ensure([provider,name].every(x=>typeof x==="string" && x && !/[|\r\n<>\[\]]/.test(x))
      && updated<=catalog.asOf && Number.isSafeInteger(count) && count>=local.length,id+" 공개본 설명 확인");
    if (api!=null) ensure(api.startsWith("https://api.odcloud.kr/api/"+id+"/v1/uddi:") &&
      /\/uddi:[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/i.test(api),id+" 공개 API 경로 확인");
    for (const row of local) {
      ensure(Array.isArray(row) && row.length===3 && row.every(x=>typeof x==="string") && row[0],id+" 카탈로그 열 확인");
      if (row[2]) date(row[2],id);
    }
    if (local.length) {
      const check=fileAudit.items[id];
      ensure(check?.rows===local.length && check.updated===updated && updated<=fileAudit.checkedOn &&
        Number.isSafeInteger(check.bytes) && check.bytes>0 && /^[a-f0-9]{64}$/.test(check.sha256) &&
        ["utf-8-sig","cp949"].includes(check.encoding) &&
        check.publicSha256===createHash("sha256").update(JSON.stringify(local)).digest("hex"),
        id+" 공식 CSV와 가공 행 재대조 필요 · scripts/osan_catalog.py --verify-files");
    }
    const days=local.map(row=>row[2]).filter(Boolean);
    const release=releases.items[id];
    const license=release.license==="type1" ? "제1유형" : "제한 없음";
    rows.push("| ["+name+"]("+url+") | "+provider+" | ["+id+"]("+metadataURL(id)+") | "+updated+" | "+count+" | "+
      local.length+" | "+range(days)+(days.length && days.length<local.length ? " · "+days.length+"행" : "")+
      " | "+(api ? "[경로]("+api+")" : "—")+" | ["+license+"]("+terms[release.license].url+") |");
  }
  return rows;
}

export function facilitySections({features, catalog, labels, proof, releases, fileAudit}) {
  const official=catalogRows(catalog, releases, fileAudit);
  const byType=groupsOf(features);
  validateProof(proof,byType);
  const body=[];
  for (const [t,fs] of byType) {
    const spec=rules[t];
    const label=labels.facility_types[t];
    ensure(label && fs.every(f=>Object.hasOwn(labels.coord_precisions,f.properties.prec)),t+" 정밀도·유형 확인");
    const properties=fs.map(f=>f.properties);
    const days=properties.map(p=>p.reference_date).filter(Boolean);
    const pointDays=properties.map(p=>p.point_reference).filter(Boolean);
    let note="기존 원장";
    if (spec.catalog!=null) {
      const {matched,ambiguous}=matchRows(t,fs,fromCatalog(t,catalog));
      ensure(matched.size+ambiguous===fs.length,t+" 오산시 원문 대조 실패");
      for (const f of fs) {
        const next=matched.get(f);
        const p=f.properties;
        ensure(next ? p.reference_date===next.reference_date && p.source_id===next.source_id :
          !p.reference_date && !p.source_id,t+" 카탈로그 대조 기준일 확인");
      }
      note="시 자료 대조"+(ambiguous ? " · 복수 후보 "+ambiguous : "");
    } else if (spec.file) {
      const entry=proof.results[t];
      note=spec.id==="osm" ? "추출본 위치" : spec.quarter ? "심평원 분기본" :
        t==="bus_stop_molit" ? "정보수집일" : "원본 행";
      note+=" · "+entry.matched+"/"+entry.selected;
    } else {
      ensure(fs.every(f=>f.properties.reference_date && f.properties.source_id===spec.id),t+" 시설 기준일·출처 확인");
    }
    if (archive.has(t)) note+=" · 보관";
    if (separate.has(t)) note+=" · 전용 표시";
    if (spec.point) note+=" · 좌표 대조";
    if (pointDays.length) note+=" · 위치 "+range(pointDays);
    const releases=properties.map(p=>p.source_release).filter(Boolean);
    if (releases.length) note+=" · 공개 "+range(releases);
    body.push("| "+label+" (`"+t+"`) | `"+spec.ds+"` | ["+spec.id+"]("+spec.url+") | "+days.length+"/"+fs.length+
      " | "+range(days)+" | "+counts(properties.map(p=>p.cs))+" | "+note+" |");
  }

  const total=features.length;
  const dated=features.filter(f=>f.properties.reference_date).length;
  const positions=features.filter(f=>!f.properties.reference_date && f.properties.point_reference).length;
  return ["",'<a id="facility-origins"></a>',"","## 기본 지도 시설 원장","",
    "원장 "+total+"개 지점 · 원천 코드 "+new Set(features.map(f=>f.properties.ds)).size+"개 · 유형 "+body.length+"개. "+
    "시설 자료 기준일 "+dated+"곳, 위치 시점만 있는 곳 "+positions+"곳, 두 시점 모두 보류 "+(total-dated-positions)+"곳.","",
    "좌표 정밀도별 건수는 "+counts(features.map(f=>f.properties.prec))+"이다. [시설 대조 절차](map-data.md#facility-validation)에서 "+
    "각 열의 의미와 노출 예외를 확인한다. [외부 파일 대조 기록](facility-evidence.json)은 "+proof.checkedOn+
    "에 확인한 공개본의 크기·해시와 대조 집계를 담는다. 원본 행과 심평원·정류장·OSM의 분수는 원장에 연결된 건수와 대조 대상 건수다. "+
    "OSM은 지역 범위 안의 태그별 후보 수다. ‘기존 원장’은 저장 필드를 검사한 자료다.","",
    "| 시설과 유형 | 원천 코드 | 근거 | 기준일 있음/원장 | 시설 자료 기준일 | 좌표 근거별 건수 | 대조 범위 |",
    "|---|---|---|---:|---|---|---|",...body,
    "",'<a id="osan-files"></a>',"","## 오산시와 도시공사 공개 자료","",
    "[카탈로그](../src/lib/osan-catalog.json)의 "+catalog.asOf+" 저장본. "+
    "원본 "+official.length+"종 중 "+catalog.items.filter(i=>i.rows.length).length+"종이 표시용 행을 담고 있다. "+
    "가공 행 수는 [열 변환](../scripts/osan_catalog.py)을 거친 저장 행 수다. 화면의 필터와 별도로 센다. "+
    fileAudit.checkedOn+"에 [공식 CSV와 표시 결과](osan-file-audit.json) "+
    Object.values(fileAudit.items).reduce((n,r)=>n+r.rows,0)+"행을 대조했다. "+
    "수정일은 포털 메타데이터, 행 기준일은 변환 결과의 세 번째 열이다. ‘—’는 비어 있는 값이다. "+
    "API는 포털의 공개 경로이며 발급·승인이나 운영 호출을 뜻하지 않는다.","",
    "자료 ID는 포털의 공식 JSON 배포 정보로 연결된다. "+releases.checkedOn+"에 대조한 "+
    "[배포본명·게시일·열·이용 조건](osan-releases.json)을 따로 보관한다. "+
    "이용 조건은 자료별 표시이며 API 신청·호출 한도와는 별개다. [다시 확인하는 방법](architecture.md#verify-external).","",
    "| 자료 | 제공기관 | 자료 ID | 수정일 | 원본 행 | 가공 행 | 행 기준일 | API | 이용 조건 |",
    "|---|---|---|---|---:|---:|---|---|---|",...official];
}

// Keep existing geometry literals and key order, including the source's decimal precision.
export function appendProvenance(text, revised) {
  const target=JSON.parse(text);
  ensure(target.features.length===revised.length,"대조 결과 행 수");
  let i=0;
  const changed=text.replace(/"properties":\{(?:[^{}"\\]|\\.|"(?:[^"\\]|\\.)*")*\}/g, part=>{
    const old=target.features[i].properties;
    const p=revised[i++].properties;
    const extra=Object.keys(p).filter(k=>!Object.hasOwn(old,k));
    ensure(extra.every(k=>["source_id","reference_date","point_source","point_reference"].includes(k)),"미등록 추가 필드");
    return extra.length ? part.slice(0,-1)+extra.map(k=>","+JSON.stringify(k)+":"+JSON.stringify(p[k])).join("")+"}" : part;
  });
  ensure(i===revised.length && isDeepStrictEqual(JSON.parse(changed),{...target,features:revised}),"기존 시설 행을 바꿀 수 없습니다.");
  return changed;
}

function run() {
  const [action,dir,day,...extra]=process.argv.slice(2);
  const write=action==="--apply";
  ensure(!extra.length && dir && (write ? !!day : action==="--verify" && !day),
    "원본 디렉터리와 함께 --verify DIR 또는 --apply DIR YYYY-MM-DD 사용");
  const path=name=>new URL("../"+name,import.meta.url);
  const read=name=>readFileSync(path(name),"utf8");
  const file="data/facilities.geojson";
  const evidence="docs/facility-evidence.json";
  const text=read(file);
  const old=JSON.parse(text).features;
  const catalog=JSON.parse(read("src/lib/osan-catalog.json"));
  const recorded=write ? undefined : JSON.parse(read(evidence));
  const stopIds=old.filter(f=>f.properties.t==="bus_stop_molit").map(f=>f.properties.sid);
  const raw=JSON.parse(execFileSync("python3",[fileURLToPath(path("scripts/read-facility-files.py")),resolve(dir)],
    {input:JSON.stringify(stopIds),maxBuffer:8*1024*1024,encoding:"utf8"}));
  const {features,proof}=reconcile(old,catalog,raw,day??recorded.checkedOn);
  const changed=appendProvenance(text,features);
  facilitySections({features,catalog,proof,releases:JSON.parse(read(evidenceFile)),
    fileAudit:JSON.parse(read("docs/osan-file-audit.json")),labels:JSON.parse(read("data/manifest.json")).ko_labels});
  if (write) {
    writeFileSync(path(file),changed);
    writeFileSync(path(evidence),JSON.stringify(proof,null,2)+"\n");
  } else ensure(changed===text && isDeepStrictEqual(proof,recorded),"원본 또는 시설 대조 결과가 기록과 다릅니다.");
  console.log(write ? "시설 근거 기록" : "공식 파일 대조 통과",features.length,"시설 기준일",features.filter(f=>f.properties.reference_date).length,
    "추가 또는 교정된 행",features.filter((f,i)=>!isDeepStrictEqual(f,old[i])).length);
}

if (process.argv[1] && resolve(process.argv[1])===fileURLToPath(import.meta.url)) run();
