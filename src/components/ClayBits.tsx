"use client";

import { useEffect, useRef } from "react";
import * as THREE from "three";
import { clay } from "claymation/kit";

function mountClay(
  host: HTMLDivElement,
  build: (scene: THREE.Scene) => void,
  reduced: boolean,
) {
  const renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 1.6));
  renderer.setSize(host.clientWidth || 72, host.clientHeight || 72);
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  host.appendChild(renderer.domElement);

  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(32, 1, 0.1, 20);
  camera.position.set(1.5, 1.15, 2.3);
  camera.lookAt(0, 0.35, 0);
  const key = new THREE.DirectionalLight(0xffe2c4, 2.2);
  key.position.set(-1.4, 2.2, 1.6);
  scene.add(key, new THREE.HemisphereLight(0xfff4e8, 0xc9a488, 0.8));
  build(scene);

  let frame = 0;
  let t = 0;
  const draw = () => {
    renderer.render(scene, camera);
  };
  const loop = () => {
    t += 0.01;
    scene.rotation.y = Math.sin(t) * 0.18;
    draw();
    frame = requestAnimationFrame(loop);
  };
  draw();
  if (!reduced) frame = requestAnimationFrame(loop);

  return () => {
    cancelAnimationFrame(frame);
    renderer.dispose();
    renderer.domElement.remove();
  };
}

function lump(color: number, radius: number, y: number, x = 0, z = 0) {
  const mesh = new THREE.Mesh(
    new THREE.SphereGeometry(radius, 18, 14),
    clay(color, { detail: 0.8, prints: 0.35, scale: 3.2, boil: 0, shine: 0.35 }),
  );
  mesh.position.set(x, y, z);
  return mesh;
}

export function ClayLogo() {
  const ref = useRef<HTMLDivElement | null>(null);
  useEffect(() => {
    const host = ref.current;
    if (!host) return;
    const reduced = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    return mountClay(host, (scene) => {
      const hill = lump(0xc9845a, 0.55, 0.18);
      hill.scale.set(1.35, 0.55, 1.1);
      const house = new THREE.Mesh(
        new THREE.BoxGeometry(0.62, 0.42, 0.5),
        clay(0xf0d2b0, { detail: 0.7, prints: 0.2, scale: 4, boil: 0, shine: 0.3 }),
      );
      house.position.set(0, 0.42, 0.05);
      const roof = new THREE.Mesh(
        new THREE.ConeGeometry(0.5, 0.32, 4),
        clay(0xc45c45, { detail: 0.6, prints: 0.15, scale: 4, boil: 0, shine: 0.28 }),
      );
      roof.position.set(0, 0.78, 0.05);
      roof.rotation.y = Math.PI / 4;
      scene.add(hill, house, roof);
    }, reduced);
  }, []);
  return <div ref={ref} className="clay-logo" aria-hidden />;
}

export function ClayWeather({ code }: { code: number }) {
  const ref = useRef<HTMLDivElement | null>(null);
  useEffect(() => {
    const host = ref.current;
    if (!host) return;
    const reduced = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    return mountClay(host, (scene) => {
      const rainy = (code >= 51 && code <= 67) || (code >= 80 && code <= 82) || code >= 95;
      const snow = (code >= 71 && code <= 77) || code === 85 || code === 86;
      const cloudy = code >= 2 || rainy || snow || code === 45 || code === 48;
      if (!cloudy || code <= 2) {
        const sun = lump(0xf0b24a, 0.38, 0.55, cloudy ? -0.28 : 0, 0);
        scene.add(sun);
      }
      if (cloudy) {
        scene.add(lump(0xf4efe6, 0.34, 0.48, 0.05, 0.05));
        scene.add(lump(0xe7e0d4, 0.26, 0.42, 0.38, -0.05));
        scene.add(lump(0xf7f3ea, 0.22, 0.62, 0.18, 0.08));
      }
      if (rainy || snow) {
        const dropColor = snow ? 0xf7fbff : 0x6aa7c4;
        for (let i = 0; i < 3; i += 1) {
          const drop = lump(dropColor, 0.07, 0.12, -0.2 + i * 0.22, 0.2);
          drop.scale.set(0.7, 1.3, 0.7);
          scene.add(drop);
        }
      }
    }, reduced);
  }, [code]);
  return <div ref={ref} className="clay-weather" aria-hidden />;
}
