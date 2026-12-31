import * as THREE from "three";
import type { MarkerRecord } from "./meshes";
import { facilityGeometry } from "./miniatures";

export const stopRadius = 12;

// Each platform owns a slot, even when both directions have the same name
// or coordinate. Compact the GPU matrices and pick table in lockstep.
export function stopView<T>(mesh: THREE.InstancedMesh) {
  const near = mesh.geometry;
  const far = facilityGeometry("stop-distant",true).scale(stopRadius,stopRadius,stopRadius);
  mesh.addEventListener("dispose", () => (mesh.geometry === near ? far : near).dispose());
  const frustum = new THREE.Frustum(), matrix = new THREE.Matrix4();
  const bounds = new THREE.Sphere();
  const hull = new THREE.Box3();
  for (const g of [near,far]) {
    g.computeBoundingBox();
    hull.union(g.boundingBox!);
  }
  const sphere = hull.getBoundingSphere(new THREE.Sphere());
  const shown: T[] = [];
  const slots: MarkerRecord[] = [];
  let previous: MarkerRecord[] | undefined;
  return (camera: THREE.Camera, distant: boolean, records: MarkerRecord[], markers: T[]) => {
    const geometry = distant ? far : near;
    if (mesh.geometry !== geometry) mesh.boundingSphere = null;
    mesh.geometry = geometry;
    frustum.setFromProjectionMatrix(matrix.multiplyMatrices(camera.projectionMatrix,camera.matrixWorldInverse));
    let count = 0, dirty = previous !== records;
    for (let i=0; i<records.length; i++) {
      const record=records[i], p=record.props;
      const x=Number(p.drawX ?? record.x), y=Number(p.drawY ?? record.y), z=Number(p.drawZ ?? record.z);
      const scale=Number(p.layoutScale ?? 1);
      bounds.center.copy(sphere.center).multiplyScalar(scale);
      bounds.center.x+=x; bounds.center.y+=y; bounds.center.z+=z;
      bounds.radius=sphere.radius*scale+0.01;
      if (!frustum.intersectsSphere(bounds)) continue;
      if (previous !== records || slots[count] !== record) {
        mesh.setMatrixAt(count,matrix.makeScale(scale,scale,scale).setPosition(x,y,z));
        dirty=true;
      }
      slots[count]=record;
      shown[count++]=markers[i];
    }
    previous=records;
    slots.length=shown.length=count;
    if (dirty || mesh.count!==count) {
      mesh.count=count;
      mesh.boundingSphere=null;
      if (count) {
        mesh.instanceMatrix.clearUpdateRanges();
        mesh.instanceMatrix.addUpdateRange(0,count*16);
        mesh.instanceMatrix.needsUpdate=true;
      }
    }
    mesh.userData.markers=shown;
    mesh.userData.visibleStops=slots;
  };
}

export function platformNumber(firstLine:string | undefined, radius:number) {
  return radius <= 1050 ? /^정류장\s+(\d{5})$/.exec(firstLine?.trim() ?? "")?.[1] : undefined;
}

export function stopLabelLimit(radius:number, area:number, mobile:boolean) {
  if (radius > 1800) return 0;
  return Math.min(mobile ? 3 : 6, Math.max(1,Math.floor(area / (radius<700 ? 125000 : 230000))));
}
