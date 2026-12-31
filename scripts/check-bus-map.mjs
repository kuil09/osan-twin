// node scripts/check-bus-map.mjs http://localhost:3363 [--direction-only]
// Only the local frontend and static map layers are loaded. All live data,
// including arrivals, vehicle positions and nearby stops, stays in this process.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { chromium } from "playwright-core";

const base = new URL(process.argv[2] || "http://localhost:3000");
// Production only loads the same-origin application and base map. All
// vehicle, location and arrival data are synthetic browser responses.
assert.ok(["localhost","127.0.0.1","[::1]"].includes(base.hostname) ||
  base.origin==="https://osan-twin.vercel.app", "Use the Osan Twin app or a local build");
const read = path => JSON.parse(readFileSync(new URL("../data/" + path, import.meta.url)));
const { stops } = read("osan_relay_stops.json");
const art = "223000029", health = "223000266", river = "223000013";
const stop = id => stops.find(s => s.station_id === id);
const busId = "GGB241318001";
const errors = [];
const browser = await chromium.launch({channel:"chrome", args:["--enable-unsafe-swiftshader"]});

function arrival(stationId, routeId) {
  const station = stop(stationId);
  const route = station.routes.find(r => r.id === routeId);
  const path = read("bus_shapes/" + routeId + ".json").stops;
  const index = path.findIndex(s => s.gbis_station_id === stationId);
  assert.ok(route && index >= 0);
  const next_stop = path[index + 1].name;
  return {route_name:route.route_no, next_stop, predict_min:"3", remain_stops:"2"};
}

async function setup(start, alternate) {
  const page = await browser.newPage({viewport:{width:390,height:844}, timezoneId:"Asia/Seoul",
    reducedMotion:"reduce", serviceWorkers:"block"});
  page.setDefaultTimeout(15_000);
  page.on("pageerror", error => errors.push(error.message));
  const platform = {...stop(start),dist_m:0};
  const choices = [platform, {...stop(alternate),dist_m:127}];
  await page.addInitScript(({lat,lon}) => localStorage.setItem("osan-home",JSON.stringify({
    name:"우리집", address:"경기도 오산시", dong:"중앙동",lat,lon,
  })), platform);
  const queries = [];
  await page.route("**/*", async route => {
    const request = route.request();
    const url = new URL(request.url());
    if (url.origin !== base.origin) return route.abort();
    const {pathname,searchParams} = url;
    if (request.method() === "GET" && (!pathname.startsWith("/api/") || pathname.startsWith("/api/data/"))) {
      return route.continue();
    }
    const json = value => route.fulfill({json:value});
    const now = new Date().toISOString();
    if (pathname === "/api/nearby") return json({
      stop:platform,stops:choices,routes:platform.routes.slice(0,3),places:[],open_places:[],
      life_places:[],events:[],local_events:[],changes:[],life:null,checked_at:now,
    });
    if (pathname === "/api/arrivals") {
      const id = searchParams.get("stationId");
      const arrivals = id === river ? [arrival(river,"GGB234001745"),arrival(river,"GGB223000099")] : [];
      return json({station_id:id,status:"ok",checked_at:now,arrivals,routes:stop(id).routes,
        schedule_at:now,schedule_day:"평일",timetable_url:"https://gbis.go.kr/"});
    }
    if (pathname === "/api/buses") {
      queries.push(searchParams);
      const ids = searchParams.get("routes")?.split(",") ?? [];
      // A grid of synthetic copies keeps a real canvas hit repeatable across
      // GPU rasterizers without accessing Three internals or real vehicles.
      const buses = ids.includes(busId) ? Array.from({length:35},(_,i)=>({
        id:"fixture-"+i, route_id:busId, route_no:"5", is_village:true,
        lat:platform.lat + (Math.floor(i/7)-2)*0.00045, lon:platform.lon + (i%7-3)*0.00058,
        collected_at:now, station_name:platform.name, next_stop:"종합운동장",
      })) : [];
      return json({mode:"live",collected_at:now,stale:false,hide_positions:false,buses,
        routes:stop(start).routes.map(r=>({...r,running:r.id===busId?buses.length:0}))});
    }
    if (pathname === "/api/places") return json({});
    return route.fulfill({status:503});
  });
  await page.goto(base.href,{waitUntil:"domcontentloaded"});
  await page.getByRole("button",{name:"아침 출발",exact:true}).click();
  const brief = page.locator(".brief-main").filter({hasText:platform.name});
  await brief.waitFor();
  return { page, brief, queries };
}

async function checkDirection() {
  const {page,brief} = await setup(river, "223000169");
  await brief.filter({hasText:"8302번"}).waitFor();
  const text = await brief.innerText();
  assert.match(text,/오산시청옆/);
  assert.doesNotMatch(text,/희망아파트앞/);
  await brief.click();
  const rows = page.locator(".bus-eta .bus-line");
  assert.match(await rows.first().innerText(),/8302[\s\S]*오산시청옆/);
  assert.match(await rows.nth(1).innerText(),/8[\s\S]*희망아파트앞/);
  assert.match(await page.locator(".bus-picker button").first().innerText(),/노선별 방향/);
  await page.close();
  console.log("#59 • 8302 → 오산시청옆, 8 → 희망아파트앞");
}

async function checkVehicle() {
  const {page,queries} = await setup(art,health);
  await page.locator(".home-clay-marker.home").waitFor();
  await page.waitForFunction(()=>!document.querySelector(".map-status"));
  const info = page.locator(".detail-sheet .vehicle-info");
  // Keep the hit on the canvas and away from overlay controls.
  const target = {x:92,y:390};
  await page.waitForFunction(({x,y})=>document.elementFromPoint(x,y)?.tagName==="CANVAS",target);
  await page.mouse.click(target.x,target.y);
  await info.waitFor();
  const text = await info.innerText();
  assert.match(text,/5번\s*마을버스/);
  assert.match(text,/다음 정류장[\s\S]*종합운동장/);
  assert.match(text,/\d{1,2}:\d{2}[^\n]*위치 기준/);
  await info.getByRole("button",{name:/집 앞 버스 보기/}).click();
  const panel=page.locator(".bus-panel");
  await panel.locator('.bus-picker button[aria-pressed="true"][data-station-id="'+art+'"]').waitFor();
  await panel.locator(".bus-picker button").first().click();
  const updated = page.waitForRequest(req => {
    const url=new URL(req.url());
    return url.pathname==="/api/buses" && url.searchParams.get("routes")?.includes("GGB241317012");
  });
  await panel.locator('.bus-picker button[data-station-id="'+health+'"]').click();
  await Promise.all([updated,panel.locator('.bus-picker button[aria-pressed="true"][data-station-id="'+health+'"]').waitFor()]);
  await page.locator(".sheet-close").first().click();
  await page.getByRole("link",{name:"집으로",exact:true}).click();
  await page.locator(".brief-main").filter({hasText:stop(health).name}).waitFor();
  assert.ok(queries[0].get("routes")?.split(",").includes(busId));
  assert.deepEqual(queries.at(-1).get("routes")?.split(",").sort(),stop(health).routes.map(r=>r.id).sort());
  assert.ok(!queries.some(q=>q.has("routeId")), "Home map locked to a city route");
  await page.close();
  console.log("#57 • 5번 → 차량 상세 → 승강장 변경 → H17·32·71");
}

try {
  await checkDirection();
  if (!process.argv.includes("--direction-only")) await checkVehicle();
  assert.deepEqual(errors,[]);
} finally {
  await browser.close();
}
