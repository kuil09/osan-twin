import { useCallback, useLayoutEffect, useRef, useState, type KeyboardEvent, type MouseEvent, type PointerEvent } from "react";
import type { Point } from "./guide";

type Camera = Point & { zoom: number };
type Size = { width: number; height: number };
const overview: Camera = { x: 200, y: 240, zoom: 1 };
const clamp = (n: number, high: number) => Math.max(0, Math.min(n, high));
export const maxZoom = 7;

function dimensions(size: Size) {
  // Keep the diorama's scale stable and reveal the surrounding streets
  // on wider surfaces. Compact phones still need room for the five signs.
  return {w:Math.min(size.width,Math.max(282,size.height*.91)),h:Math.min(size.height,size.width*1.26)};
}

function frame(size: Size, camera: Camera) {
  const { w,h } = dimensions(size);
  const width = w * camera.zoom, height = h * camera.zoom;
  const offset = (view: number, content: number, fraction: number) =>
    content <= view ? (view-content)/2 : Math.max(view-content,Math.min(0,view/2 - fraction*content));
  return {
    width, height,
    left:offset(size.width,width,camera.x/400),
    top:offset(size.height,height,camera.y/480),
  };
}

// Keep the same street under the pointer(s) during a drag, pinch or wheel zoom.
function move(size: Size, camera: Camera, from: Point, to: Point, factor: number): Camera {
  const zoom = Math.max(1, Math.min(maxZoom, camera.zoom*factor));
  if (zoom === 1) return overview;
  const start = frame(size,camera);
  const x = from.x - start.left + (size.width/2-to.x) * camera.zoom/zoom;
  const y = from.y - start.top + (size.height/2-to.y) * camera.zoom/zoom;
  return {zoom,x:clamp(x*400/start.width,400),y:clamp(y*480/start.height,480)};
}

function center(points: Map<number,Point>) {
  const [a,b] = [...points.values()];
  return b ? { x:(a.x+b.x)/2, y:(a.y+b.y)/2, distance:Math.hypot(a.x-b.x,a.y-b.y) } :
    { ...a, distance:0 };
}

export function useMapCamera(expanded: boolean, focus?: Point, lane?:string) {
  const ref = useRef<HTMLDivElement>(null);
  const [size,setSize] = useState({width:360,height:390});
  const [camera,setCamera] = useState<Camera>(overview);
  const pointers = useRef(new Map<number,Point>());
  const dragging = useRef(false);
  const reset = useCallback(() => setCamera(overview), []);
  const recenter = useCallback(() => {
    setCamera(focus ? {x:focus.x,y:focus.y,zoom:lane ? 2.9 : 1.95} : overview);
  }, [focus,lane]);
  // Picking a shop, returning to an alley, or revealing the map can resize
  // the surface in the same commit. Update the drawing and its tap targets
  // before the first paint, without reading layout on every drag frame.
  const resize = useCallback(() => {
    const {clientWidth:width, clientHeight:height} = ref.current!;
    if (width && height) {
      setSize(prev=>prev.width===width && prev.height===height ? prev : {width,height});
    }
  }, []);
  useLayoutEffect(recenter,[recenter]);
  useLayoutEffect(resize,[resize,recenter,expanded]);

  useLayoutEffect(() => {
    const element = ref.current!;
    const observer = new ResizeObserver(resize);
    observer.observe(element);
    const wheel = (event: WheelEvent) => {
      if (event.ctrlKey || event.metaKey || !event.deltaY) return;
      event.preventDefault();
      const rect = element.getBoundingClientRect();
      const at = { x:event.clientX - rect.left, y:event.clientY - rect.top };
      const factor = event.deltaMode === 0 ? .003 : .06;
      const step = Math.exp(Math.max(-.42,Math.min(.42,-event.deltaY*factor)));
      setCamera(c => move(rect,c,at,at,step));
    };
    const release = (event: globalThis.PointerEvent) => { pointers.current.delete(event.pointerId); };
    const releaseAll = () => { pointers.current.clear(); };
    window.addEventListener("blur",releaseAll);
    window.addEventListener("pointercancel",release);
    window.addEventListener("pointerup",release);
    element.addEventListener("wheel",wheel,{passive:false});
    return () => {
      observer.disconnect();
      element.removeEventListener("wheel",wheel);
      window.removeEventListener("blur",releaseAll);
      window.removeEventListener("pointercancel",release);
      window.removeEventListener("pointerup",release);
    };
  }, [resize]);

  const local = (e: PointerEvent) => {
    const bounds = ref.current!.getBoundingClientRect();
    return { x: e.clientX-bounds.left, y: e.clientY-bounds.top };
  };
  const down = (e: PointerEvent) => {
    if (e.button !== 0 || pointers.current.size >= 2) return;
    // Capture on the original target so a tap on a sign still activates it.
    (e.target as Element).setPointerCapture(e.pointerId);
    pointers.current.set(e.pointerId,local(e));
    dragging.current = pointers.current.size > 1;
    // Number plates can unmount during pinch. Transfer both pointers first.
    if (dragging.current) for (const id of pointers.current.keys()) {
      e.currentTarget.setPointerCapture(id);
    }
  };
  const drag = (e: PointerEvent) => {
    const points = pointers.current;
    if (!points.has(e.pointerId)) return;
    const from = center(points), p = local(e);
    if (!dragging.current && Math.hypot(p.x-from.x,p.y-from.y)<5) return;
    if (!ref.current?.hasPointerCapture(e.pointerId)) ref.current?.setPointerCapture(e.pointerId);
    dragging.current = true;
    points.set(e.pointerId,p);
    const to = center(points);
    setCamera(c => move(size,c,from,to,from.distance > 2 ? to.distance / from.distance : 1));
  };
  const up = (e: PointerEvent) => { pointers.current.delete(e.pointerId); };
  const click = (e: MouseEvent) => {
    if (dragging.current && e.detail) { e.preventDefault(); e.stopPropagation(); }
  };
  const mid = {x:size.width/2,y:size.height/2};
  const zoomBy = (factor:number) => setCamera(c=>move(size,c,mid,mid,factor));
  const key = (e: KeyboardEvent) => {
    if (e.metaKey || e.ctrlKey || e.altKey) return;
    const dx = e.key === "ArrowLeft" ? 48 : e.key === "ArrowRight" ? -48 : 0;
    const dy = e.key === "ArrowUp" ? 48 : e.key === "ArrowDown" ? -48 : 0;
    if (dx || dy) setCamera(c => move(size,c,mid,{x:mid.x+dx,y:mid.y+dy},1));
    else if (e.key === "+" || e.key === "=") zoomBy(1.6);
    else if (e.key === "-") zoomBy(1/1.6);
    else if (e.key === "0") reset();
    else return;
    e.preventDefault();
  };

  return { size, zoom:camera.zoom, frame:frame(size,camera), zoomBy, reset, recenter,
    handlers: { ref, onPointerDown:down, onPointerMove:drag, onPointerUp:up, onPointerCancel:up,
      onClickCapture:click, onKeyDown:key } };
}
