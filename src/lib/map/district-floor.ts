import * as THREE from "three";
import type { FeatureCollection } from "geojson";
import type { Projector, TerrainGrid } from "./project";

// Four clay colours suffice for the eight polygons. Repeat a colour only
// across non-neighbours, keeping a stable palette if the data is re-sorted.
const colours = new Map([
  ["세마동", "#9cc8ad"], ["중앙동", "#9cc8ad"],
  ["신장1동", "#d3e693"], ["대원1동", "#d3e693"],
  ["남촌동", "#f6dfa8"],
  ["초평동", "#deb590"], ["신장2동", "#deb590"], ["대원2동", "#deb590"],
]);

export function createDistrictFloor(
  dongs: FeatureCollection,
  terrain: TerrainGrid,
  projector: Projector,
  terrainMesh: THREE.Mesh,
  landuseMesh: THREE.Mesh,
) {
  const { west, north, east, south } = terrain.bounds;
  const origin = projector.xz(west, north);
  const end = projector.xz(east, south);
  const size = 1536;
  const canvas = document.createElement("canvas");
  canvas.width = canvas.height = size;
  const ctx = canvas.getContext("2d");
  if (!ctx) return { setVisible: () => {}, dispose: () => {} };

  // Rasterize in the same north-up projection as the DEM. A single stroke
  // across all rings avoids double-darkening shared edges or drawing over roads.
  const seams = new Path2D();
  for (const { properties, geometry } of dongs.features) {
    const colour = colours.get(properties?.name);
    if (!colour) continue;
    const polygons = geometry.type === "Polygon" ? [geometry.coordinates]
      : geometry.type === "MultiPolygon" ? geometry.coordinates : [];
    ctx.fillStyle = colour;
    for (const polygon of polygons) {
      const path = new Path2D();
      for (const ring of polygon) {
        for (const [i, [lon, lat]] of ring.entries()) {
          const x = size * (lon - west) / (east - west);
          const y = size * (north - lat) / (north - south);
          if (i === 0) path.moveTo(x, y);
          else path.lineTo(x, y);
        }
        path.closePath();
      }
      ctx.fill(path, "evenodd");
      seams.addPath(path);
    }
  }
  ctx.lineJoin = "round";
  ctx.lineWidth = 1;
  ctx.strokeStyle = "#88795b";
  ctx.stroke(seams);

  const texture = new THREE.CanvasTexture(canvas);
  texture.flipY = false;
  texture.colorSpace = THREE.SRGBColorSpace;
  const strength = { value: 0.54 };
  const bounds = new THREE.Vector4(origin.x, origin.z, 1 / (end.x - origin.x), 1 / (end.z - origin.z));
  const materials = new Set([terrainMesh, landuseMesh].flatMap(mesh => mesh.material));
  const restore = Array.from(materials, material => {
    const compile = material.onBeforeCompile;
    const programKey = material.customProgramCacheKey;
    const key = material.customProgramCacheKey();
    material.customProgramCacheKey = () => key + "-district";
    material.onBeforeCompile = function (shader, renderer) {
      compile.call(this, shader, renderer);
      shader.uniforms.districtMap = { value: texture };
      shader.uniforms.districtBounds = { value: bounds };
      shader.uniforms.districtStrength = strength;
      shader.vertexShader = "uniform vec4 districtBounds; varying vec2 districtUV;\n" +
        shader.vertexShader.replace("#include <begin_vertex>", `#include <begin_vertex>
          districtUV = (position.xz - districtBounds.xy) * districtBounds.zw;`);
      shader.fragmentShader = "uniform sampler2D districtMap; uniform float districtStrength; varying vec2 districtUV;\n" +
        shader.fragmentShader.replace("#include <color_fragment>", `#include <color_fragment>
          vec4 district = texture2D(districtMap, districtUV);
          float groundLight = dot(diffuseColor.rgb, vec3(0.25, 0.65, 0.10));
          diffuseColor.rgb = mix(diffuseColor.rgb, district.rgb * (0.45 + 0.8 * groundLight), district.a * districtStrength);`);
    };
    material.needsUpdate = true;
    return () => {
      material.onBeforeCompile = compile;
      material.customProgramCacheKey = programKey;
      material.needsUpdate = true;
    };
  });

  return {
    setVisible(enabled: boolean) { strength.value = enabled ? 0.54 : 0; },
    dispose() {
      restore.forEach(reset => reset());
      texture.dispose();
    },
  };
}
