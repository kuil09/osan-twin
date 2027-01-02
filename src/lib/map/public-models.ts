import { daisoTenants } from "./daiso";
import { daisoModel, daisoSign } from "./daiso-model";
import { martModel } from "./mart-model";
import { workModel } from "./work-model";
import { isWorkSite, workAt } from "./works";
import { seoulDay } from "../service-day";
import { station } from "./station";
import { heritage } from "./heritage";
import { services } from "./services";
import { civicBuildings } from "./civic-models";
import { parkModel } from "./park-model";
import { marketStalls } from "./osaek";
import * as THREE from "three";
import { clay } from "claymation/kit";
import { facilityGeometry } from "./miniatures";
import { RoundedBoxGeometry } from "three/examples/jsm/geometries/RoundedBoxGeometry.js";
import { sampleTerrain, type TerrainGrid, type Projector } from "./project";

import type { Site } from "./sites";
import type { MarkerRecord } from "./meshes";
import { siteActivity } from "./site-status";

type Anchor = {
  site: Site;
  record: MarkerRecord;
  pin: THREE.Vector3;
  height: number;
  bottom: number;
  visible: boolean;
  x: number;
  y: number;
  z: number;
  scale: number;
  tone: string;
  moved: boolean;
  recolor: boolean;
};
type Part = [Anchor, number, number, number, number, number, number, number, number, number, number];
// Nominal model units to metres. Real facility anchors never move with zoom.
// Cap the size of each model independently of its parent brand or label length.
const scales: Record<string, number> = {
  daiso:.18, roadwork:.15, construction:.20,
  playroom:.20, miniature:.26, theatre:.23, small_library:19, welfare:.19, observatory:.17,
  market:.36, arboretum:.45, health:.28, post:.20, education:.24, museum:.22,
  memorial:.33, sports:.27, mart:.30, grocery:.16, vet:.11, station:.37,
  city_hall:.60, police:.48, fire:.30, camping:.34, park:.30, shrine:.27, fortress:.29, dolmen:.15,
};

// Symbolic landmarks. All sites share one instanced draw per primitive.
export function publicModels(terrain: TerrainGrid, project: Projector, sites: ReadonlyArray<Site>, mobile = false) {
  const pins: { name: string; point: THREE.Vector3; kind: "civic" | "station" }[] = [];
  const blocks: Part[] = [], beads: Part[] = [], rings: Part[] = [], cones: Part[] = [];
  const libraries: Part[] = [];
  const cream = 0xfff1cb, navy = 0x203a56, sky = 0x83dbea, blue = 0x2673bf;
  const red = 0xe94435, gold = 0xffba2e, teal = 0x0a958c, pine = 0x237750, grass = 0x83c957;
  const anchors: Anchor[] = [];
  const marts = new Map<string, { anchor: Anchor; parts: THREE.Box3[] }>();
  const siteRecords: MarkerRecord[] = [];
  const today=seoulDay(new Date()).date;
  for (const site of sites) {
    if (site.daiso?.hostId) continue;
    const { id, name, lon, lat, model } = site;
    if (!scales[model] || !Number.isFinite(lon) || !Number.isFinite(lat)) continue;
    const work=isWorkSite(site) && workAt(name,today);
    if (isWorkSite(site) && !work) continue;
    const ground = sampleTerrain(terrain, lon, lat);
    if (ground == null) continue;
    const y = ground + (model === "small_library" ? 1 : 0);
    const { x, z } = project.xz(lon, lat);
    const garden = model === "arboretum" || model === "memorial";
    const scale = scales[model];
    const primary = ["market","mart","station","city_hall","shrine","fortress","camping","park","police","fire"].includes(model);
    const record = { x, y, z, props: { id, kind: model, name, addr: site.address, radius: 0, halfDepth: 0, primary: Number(primary) } };
    siteRecords.push(record);
    const pin = new THREE.Vector3();
    pins.push({ name, point: pin, kind: model === "station" ? "station" : "civic" });
    const anchor: Anchor = {
      site, record, pin, height: 0, bottom: 0, visible: true,
      x, y, z, scale: 0, tone: "", moved: false, recolor: false,
    };
    anchors.push(anchor);
    const add = (parts: Part[]) =>
      (dx: number, dy: number, dz: number, w: number, h: number, d: number, paint: number,
        roll = 0, yaw = 0, pitch = 0) => {
        parts.push([anchor, dx*scale, dy*scale, dz*scale, w*scale, h*scale, d*scale, paint, roll, yaw, pitch]);
      };
    const box = add(blocks), bead = add(beads), ring = add(rings);
    const tree = (dx: number, dz: number, h: number, tone: number) => {
      box(dx, 31 + h * .23, dz, 8, h * .6, 8, 0x865238);
      bead(dx, 31 + h * .67, dz, h * .58, h * .76, h * .6, tone);
      bead(dx - h * .15, 31 + h * .8, dz + 2, h * .31, h * .4, h * .34, 0x96d54a);
    };
    const sides = [-1, 1];
    if (model === "small_library") {
      // Match the public library layer's nominal radius and ground lift.
      record.props.radius = record.props.halfDepth = scale;
      add(libraries)(0, 0, 0, 1, 1, 1, 0xffffff);
      continue;
    }
    if (work) { workModel(model==="roadwork",work.planned,box,bead,add(cones)); continue; }
    if (site.daiso) { daisoModel(site.daiso.floors,box,bead); continue; }
    if (model === "mart") {
      marts.set(name, { anchor, parts: [] });
      const tenant = daisoTenants.has(id);
      martModel(id, box, bead, tenant);
      if (tenant) daisoSign(54, 100, 6, 43, box, bead);
      continue;
    }
    if (model === "station") { station(box, bead); continue; }
    if (model === "shrine" || model === "fortress" || model === "dolmen") { heritage(model, box, bead); continue; }
    if (model === "park") { parkModel(site, box, bead, add(cones)); continue; }
    if (model === "city_hall" || model === "police") { civicBuildings(model === "city_hall", box, bead); continue; }
    if (model === "fire" || model === "camping") { services(model, box, bead, add(cones)); continue; }
    if (model === "market") { marketStalls(box, bead); continue; }
    if (garden) {
      bead(0, 7, 0, 258, 41, 207, pine);
      bead(0, 17, 0, 251, 36, 201, grass);
      for (const s of sides) {
        tree(s * 91, -28, 61, pine);
        tree(s * 64, -51, 83, 0x26995f);
        tree(s * 95, 8, 45, 0x49a652);
      }
      if (model === "arboretum") {
        // Ribbed glass rotunda, paired growing houses, flower beds and a winding walk.
        for (const dx of [-48, 48, 0]) {
          const size = dx === 0 ? 103 : 64;
          const dz = dx === 0 ? -9 : 0;
          bead(dx, 42, dz, size, size * 1.28, size, dx === 0 ? 0x48caca : sky);
          for (let i = 0; i < 4; i++) ring(dx, 42, dz, size, size * 1.28, size, cream, 0, i * Math.PI / 4);
          ring(dx, 43, dz, size, size, size, teal, 0, 0, Math.PI / 2);
        }
        box(0, 48, 42, 32, 36, 15, cream);
        box(0, 48, 50, 22, 28, 7, navy);
        bead(0, 108, -9, 17, 12, 17, gold);
        for (let i = 0; i < 5; i++) {
          bead(Math.sin(i) * 6, 32 - i * 1.6, 56 + i * 9, 23, 6, 11, cream);
          for (const s of sides) {
            const dx = s * (33 + i * 10), dz = 66 - i * 6;
            bead(dx, 32, dz, 16, 12, 16, pine);
            bead(dx, 38, dz, 12, 10, 12, [gold, 0xff76ae, red][i % 3]);
          }
        }
      } else {
        // Stepped stone base, paired tapered pylons and a gilded flame.
        for (let i = 0; i < 4; i++) box(0, 35 + i * 7, 0, 130 - i * 17, 10, 104 - i * 13, i % 2 ? cream : 0x879aae);
        for (const s of sides) {
          box(s * 12, 104, -5, 21, 92, 30, 0xece2cc, s * .085);
          box(s * 32, 77, 0, 16, 41, 23, navy, -s * .34);
        }
        box(0, 86, 12, 29, 29, 5, navy);
        ring(0, 86, 16, 20, 20, 31, gold);
        bead(0, 154, -5, 17, 27, 16, gold, -.27);
        bead(0, 150, 3, 10, 16, 8, red);
      }
      continue;
    }

    if (model === "observatory") {
      bead(0,10,0,142,36,116,grass);
      box(0,87,0,35,144,36,cream);
      for (const dy of [135,149,163]) bead(0, dy,0,107,31,105,dy===149?blue:cream);
      bead(0,178,0,71,25,69,sky);
      box(0,198,0,5,35,5,navy);
      box(0,56,17,13,67,7,sky);
      continue;
    }
    const paint = model === "playroom" ? 0xd86265 : model === "miniature" ? 0x2886a8 :
      model === "grocery" ? 0x499c3b :
      model === "vet" ? 0x0a9d99 : model === "health" ? teal : model === "post" ? red :
      model === "education" ? blue : model === "sports" ? 0x514bb8 :
      model==="welfare" ? 0x358b80 : 0xb95b37;
    box(0, 10, 0, 186, 30, 144, navy);
    box(0, 26, 0, 180, 11, 139, 0xe5ccb0);
    box(0, 65, -11, 148, 72, 89, cream);
    box(0, 102, -11, 161, 15, 102, paint);
    box(0, 109, -11, 138, 8, 86, paint);
    box(0, 52, 34, 45, 47, 14, navy);
    box(0, 77, 38, 58, 10, 29, paint);
    for (const s of sides) {
      box(s * 10, 51, 42, 16, 35, 5, sky);
      for (const dx of [37, 59]) {
        if (model === "museum") {
          box(s * dx, 62, 39, 13, 61, 17, 0xffdfa2);
          box(s * dx, 90, 39, 18, 10, 21, cream);
        } else {
          for (const dy of [52, 79]) {
            box(s * dx, dy, 34, 17, 21, 8, navy);
            box(s * dx, dy + 2, 38, 13, 13, 4, sky);
          }
        }
      }
      tree(s * 73, 48, 33, pine);
    }
    if (daisoTenants.has(id)) daisoSign(52, 130, -12, 43, box, bead);
    if (model === "grocery") {
      for (const s of sides) {
        box(s*74, 64, -11, 6, 29, 41, sky);
        box(s*76, 48, -11, 9, 7, 48, paint);
        box(s*31, 65, -56, 32, 29, 6, sky);
      }
    }
    if (model === "playroom") {
      // A toy bear with inset ears, a cream muzzle and a bow.
      for (const s of sides) {
        bead(27*s,155,1,29,30,18,0xb5682c);
        bead(27*s,155,9,16,17,8,0xffbeb2);
        bead(s*12,109,36,29,19,17,red,s*.32);
      }
      bead(0,135,5,75,60,55,0xf1ac52);
      bead(0,125,28,37,23,17,cream);
      bead(0,130,37,12,9,7,navy);
      for (const s of sides) {
        bead(s*14,141,31,8,10,7,navy);
        bead(s*14-1,143,34,3,3,2,cream);
      }
      bead(0,110,43,15,15,10,gold);
    } else if (model === "miniature") {
      // Toy steam engine on a short rail, inspired by the Eurasian gallery.
      box(0,114,0,139,8,42,navy);
      box(-31,142,0,47,45,33,red);
      box(-31,167,0,57,9,45,gold);
      box(-31,148,17,23,21,4,sky);
      bead(20,138,0,78,37,38,teal);
      box(40,158,0,15,29,16,navy);
      box(40,173,0,22,8,21,red);
      box(0,122,0,120,9,44,red);
      for (const dx of [-40,-12,16,44]) {
        bead(dx,122,22,21,22,8,navy);
        bead(dx,122,26,10,10,5,gold);
      }
      bead(60,139,0,12,16,14,gold);
    } else if (model === "welfare") {
      for (const s of sides) bead(s*14,115,28,42,59,27,red,-s*.65);
      for(const s of sides) bead(s*29,106,37,46,17,19,cream,s*.37);
    } else if (model === "theatre") {
      box(0,90,37,95,76,16,navy);
      for(const s of sides) {
        box(34*s,87,46,26,69,17,red,s*.12);
        bead(19*s,119,48,60,33,14,red);
        box(34*s,82,53,26,6,8,gold);
      }
      for(const dx of [-27,0,27]) bead(dx,135,39,13,14,12,gold);
    } else if (model === "grocery") {
      // Striped shop awning, slatted fruit crates and a rooftop apple.
      for (let i = -4; i <= 4; i++) {
        const dye = i % 2 ? cream : paint;
        box(i * 14, 75, 46, 15, 9, 30, dye, 0, 0, .24);
        bead(i * 14, 69, 60, 16, 14, 9, dye);
      }
      for (const s of sides) {
        box(s * 42, 37, 54, 34, 14, 22, 0xa9552b);
        box(s * 42, 39, 65, 35, 5, 4, 0xeeac56);
        for (const dx of [-10, 0, 10]) {
          bead(s * 42 + dx, 46, 55, 11, 12, 12, s < 0 ? gold : red);
        }
        bead(s * 9, 122, 17, 34, 39, 33, red, s * -.23);
      }
      box(0, 142, 17, 6, 17, 6, 0x764221, -.28);
      bead(12, 145, 17, 25, 12, 15, grass, .45);
    } else if (model === "vet") {
      // A raised paw faces the overhead camera. A spaniel and first-aid badge
      // identify the clinic from street level, even in its muted closing colours.
      const white = 0xfff9e7, caramel = 0xf4ac5b, cocoa = 0x803f29;
      bead(0, 115, -1, 65, 19, 41, white);
      for (const s of sides) {
        bead(s * 13, 116, -38, 22, 18, 28, white, 0, s * .16);
        bead(s * 39, 116, -22, 20, 17, 26, white, 0, s * .5);
      }
      bead(0, 111, 39, 64, 55, 35, caramel);
      for (const s of sides) {
        bead(s * 31, 108, 40, 22, 44, 25, cocoa, s * .27);
        bead(s * 12, 115, 55, 7, 9, 6, navy);
        bead(s * 12 - 1, 117, 58, 2.5, 3, 2, white);
        bead(s * 6, 103, 55, 18, 14, 11, white);
      }
      bead(0, 97, 55, 9, 13, 7, 0xf56c78);
      bead(0, 108, 61, 10, 7, 6, navy);
      box(-48, 57, 46, 34, 34, 8, white);
      box(-48, 57, 51, 24, 8, 5, red);
      box(-48, 57, 51, 8, 24, 5, red);
    } else if (model === "health") {
      bead(0, 112, 34, 63, 63, 21, cream);
      box(0, 112, 46, 43, 14, 9, red);
      box(0, 112, 46, 14, 43, 9, red);
    } else if (model === "post") {
      box(0, 119, 27, 78, 47, 15, cream);
      for (const s of sides) box(s * 17, 127, 36, 43, 6, 5, red, s * .55);
      box(-46, 48, 57, 21, 35, 16, red);
      box(-46, 57, 66, 15, 4, 4, navy);
    } else if (model === "education") {
      for (const s of sides) {
        box(s * 22, 116, 5, 49, 9, 53, navy, s * .24);
        box(s * 21, 124, 5, 43, 12, 49, cream, s * .24);
        for (const dz of [-7, 3, 13]) box(s * 21, 130, dz, 28, 2, 4, 0xc48b56, s * .24);
      }
      box(0, 119, 30, 7, 23, 5, red);
    } else if (model === "museum") {
      for (const s of sides) box(s * 37, 118, -11, 90, 13, 108, paint, -s * .28);
      bead(0, 109, 44, 38, 38, 11, gold);
      bead(0, 109, 50, 23, 23, 6, cream);
    } else {
      bead(0, 112, -10, 145, 46, 92, sky);
      bead(0, 114, 36, 52, 52, 52, 0xff842a);
      for (const yaw of [0, Math.PI / 2]) ring(0, 114, 36, 52, 52, 45, navy, 0, yaw);
      ring(0, 114, 36, 52, 52, 45, navy, 0, 0, Math.PI / 2);
    }
  }

  const meshes: THREE.Mesh[] = [];
  const updates: (() => void)[] = [];
  // Source parts exist even when the camera culls their rendered instances.
  // Test only the footprint under an indoor place when its guide opens.
  const surfaces: ((a:Anchor, ray:THREE.Raycaster, hits:THREE.Intersection[])=>void)[]=[];
  function siteRoof(x:number,z:number,buildings:boolean,library:boolean) {
    const hits:THREE.Intersection[]=[];
    for(const a of anchors){
      const p=a.record.props;
      if (a.scale<=0 || !(p.kind==="small_library" ? library : buildings) ||
          Math.abs(a.x-x)>Number(p.radius)*a.scale || Math.abs(a.z-z)>Number(p.halfDepth)*a.scale) continue;
      const ray=new THREE.Raycaster(new THREE.Vector3(x,a.y+a.height*a.scale+1,z),new THREE.Vector3(0,-1,0));
      for(const sample of surfaces) sample(a,ray,hits);
    }
    return hits.reduce((top,h)=>Math.max(top,h.point.y),-Infinity);
  }
  const later = new THREE.Color(0x829bae), closed = new THREE.Color(0x474f5b);
  function batch(parts: Part[], geometry: () => THREE.BufferGeometry, vertexColors = false) {
    if (!parts.length) return;
    const material = vertexColors
      ? clay(0xffffff, { vertexColors: true, detail: .4, prints: 0, scale: .4, boil: 0, shine: .4 })
      : new THREE.MeshStandardMaterial({ roughness: .8 });
    const mesh = new THREE.InstancedMesh(geometry(), material, parts.length);
    if (vertexColors) mesh.castShadow = true;
    // Picking reads the same compact indices as the draw call.
    const ids: string[] = [];
    mesh.userData.siteIds = ids;
    const sources = new Int32Array(parts.length).fill(-1);
    mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    const matrix = new THREE.Matrix4(), size = new THREE.Vector3(), color = new THREE.Color(), rotation = new THREE.Euler();
    // Bounds of the actual rotated parts include overhanging awnings and steps.
    mesh.geometry.computeBoundingBox();
    const local = new THREE.Box3();
    for (const [a, dx, dy, dz, w, h, d, , roll, yaw, pitch] of parts) {
      matrix.makeRotationFromEuler(rotation.set(pitch, yaw, roll)).scale(size.set(w,h,d)).setPosition(dx,dy,dz);
      local.copy(mesh.geometry.boundingBox!).applyMatrix4(matrix);
      const p = a.record.props;
      if (p.kind === "mart") marts.get(a.site.name)!.parts.push(local.clone());
      p.radius = Math.max(Number(p.radius), -local.min.x, local.max.x);
      p.halfDepth = Math.max(Number(p.halfDepth), -local.min.z, local.max.z);
      a.height = Math.max(a.height, local.max.y + 3);
      a.bottom = Math.min(a.bottom,local.min.y);
      if (p.kind === "mart" || p.kind === "grocery" || p.kind === "daiso") {
        p.modelBottom = a.bottom;
        p.modelTop = a.height - 3;
      }
    }
    let probe:THREE.Mesh|undefined;
    surfaces.push((anchor,ray,hits)=>{
      probe??=new THREE.Mesh(mesh.geometry,mesh.material);
      for(const [a,dx,dy,dz,w,h,d,,roll,yaw,pitch] of parts) {
        if(a!==anchor)continue;
        const s=a.scale;
        probe.matrixWorld.makeRotationFromEuler(rotation.set(pitch,yaw,roll))
          .scale(size.set(w*s,h*s,d*s)).setPosition(a.x+dx*s,a.y+dy*s,a.z+dz*s);
        probe.raycast(ray,hits);
      }
    });
    updates.push(() => {
      let moved = false, recolor = false;
      let count = 0;
      parts.forEach(([a, dx, dy, dz, w, h, d, paint, roll, yaw, pitch], source) => {
        if (!a.visible || !a.scale) return;
        const i = count++;
        const replaced = sources[i] !== source || i >= mesh.count;
        if (replaced) {
          sources[i] = source;
          ids[i] = a.site.id;
        }
        // Always transform pristine local offsets, even after multiple relayouts.
        if (replaced || a.moved) {
          const s = a.scale;
          matrix.makeRotationFromEuler(rotation.set(pitch, yaw, roll))
            .scale(size.set(w * s, h * s, d * s))
            .setPosition(a.x + dx * s, a.y + dy * s, a.z + dz * s);
          mesh.setMatrixAt(i, matrix);
          moved = true;
        }
        if (replaced || a.recolor) {
          color.setHex(paint);
          if (a.tone === "closed") color.lerp(closed, .89);
          else if (a.tone === "later") color.lerp(later, .73);
          mesh.setColorAt(i, color);
          recolor = true;
        }
      });
      ids.length = mesh.count = count;
      if (moved) {
        mesh.instanceMatrix.clearUpdateRanges();
        mesh.instanceMatrix.addUpdateRange(0,count*16);
        mesh.instanceMatrix.needsUpdate = true;
        mesh.boundingBox = mesh.boundingSphere = null;
      }
      if (recolor && mesh.instanceColor) {
        mesh.instanceColor.clearUpdateRanges();
        mesh.instanceColor.addUpdateRange(0,count*3);
        mesh.instanceColor.needsUpdate = true;
      }
    });
    meshes.push(mesh);
    return mesh;
  }
  batch(blocks, () => new RoundedBoxGeometry(1, 1, 1, 1, .16));
  batch(beads, () => new THREE.SphereGeometry(.5, 14, 10));
  batch(cones, () => new THREE.ConeGeometry(.5,1,12));
  batch(rings, () => new THREE.TorusGeometry(.5, .023, 6, 24));
  const libraryMesh = batch(libraries, () => facilityGeometry("library", mobile), true);
  const projection = new THREE.Matrix4(), previous = new THREE.Matrix4();
  const frustum = new THREE.Frustum(), box = new THREE.Box3();
  let boundsDirty = true;

  // Reserve one world-space box per whole diorama, including awnings,
  // signs and trees. Never remove individual parts on a viewport edge.
  function syncSiteView(camera: THREE.Camera) {
    projection.multiplyMatrices(camera.projectionMatrix,camera.matrixWorldInverse);
    if (!boundsDirty && previous.equals(projection)) return;
    previous.copy(projection);
    boundsDirty = false;
    frustum.setFromProjectionMatrix(projection);
    let changed = false;
    for (const a of anchors) {
      const w = Number(a.record.props.radius)*a.scale + 1;
      const d = Number(a.record.props.halfDepth)*a.scale + 1;
      box.min.set(a.x-w,a.y+a.bottom*a.scale-1,a.z-d);
      box.max.set(a.x+w,a.y+a.height*a.scale+1,a.z+d);
      const visible = a.scale > 0 && frustum.intersectsBox(box);
      if (a.visible === visible) continue;
      a.visible = visible;
      changed = true;
    }
    if (changed) for (const update of updates) update();
  }

  // The high point of the cart is off-centre. Project the same part bounds
  // used for layout, not the empty space above the four corners of the lot.
  const localToClip = new THREE.Matrix4(), pose = new THREE.Matrix4();
  const projected = new THREE.Box3(), part = new THREE.Box3();
  function martBounds(name: string, camera: THREE.Camera, width: number, height: number) {
    const shop = marts.get(name);
    if (!shop || !shop.anchor.scale) return;
    const { x,y,z,scale } = shop.anchor;
    pose.makeScale(scale,scale,scale).setPosition(x,y,z);
    localToClip.multiplyMatrices(camera.projectionMatrix,camera.matrixWorldInverse).multiply(pose);
    projected.makeEmpty();
    for (const bounds of shop.parts) projected.union(part.copy(bounds).applyMatrix4(localToClip));
    const { min, max } = projected;
    if (max.z > 1 || min.z < -1) return;
    return {
      left:(1+min.x)*width/2, right:(1+max.x)*width/2,
      top:(1-max.y)*height/2, bottom:(1-min.y)*height/2,
    };
  }

  function syncSites(at: Date) {
    const day=seoulDay(at).date;
    let dirty = false;
    for (const a of anchors) {
      const { props, x, y, z } = a.record;
      const drawX = Number(props.drawX ?? x), drawZ = Number(props.drawZ ?? z);
      const drawY = Number(props.drawY ?? y);
      if (isWorkSite(a.site)) props.retired = Number(!workAt(a.site.name,day));
      const scale = props.retired ? 0 : Number(props.layoutScale ?? 1);
      const { model } = a.site;
      const tone = model === "market" || model === "mart" || model === "grocery" || model === "daiso" || model === "vet" || model === "small_library"
        ? siteActivity(a.site, at).tone : "unknown";
      a.moved = a.x !== drawX || a.y !== drawY || a.z !== drawZ || a.scale !== scale;
      a.recolor = a.tone !== tone;
      if (a.moved) {
        boundsDirty = true;
        a.x = drawX;
        a.y = drawY;
        a.z = drawZ;
        a.scale = scale;
        a.pin.set(drawX, drawY + a.height * scale, drawZ);
      }
      a.tone = tone;
      if (a.moved || a.recolor) dirty = true;
    }
    if (dirty) {
      for (const update of updates) update();
      for (const a of anchors) a.moved = a.recolor = false;
    }
  }
  syncSites(new Date());
  return { meshes, libraryMesh, pins, siteRecords, syncSites, syncSiteView, siteRoof, martBounds };
}
