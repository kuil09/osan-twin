import * as THREE from "three";
import type { MapWeather } from "@/lib/weather-status";
import { createPrecipitation, isPrecipitating } from "./precipitation";
import { FullScreenQuad } from "three/addons/postprocessing/Pass.js";

type LensFrame = {
  radius: number;
  moving?: boolean;
  /** Only cache the final frame of a camera or bus transition. */
  settled?: boolean;
  sky?: MapWeather;
  /** Screen-space height of the selected point, measured from the top (0–1). */
  focusY?: number | null;
};

const fragmentShader = /* glsl */ `
  varying vec2 vUv;
  uniform sampler2D sceneColor;
  uniform vec2 texel, sharp;
  uniform float spread, grain;
  uniform bool moving;

  vec3 lens(float radius) {
    // A single mip lookup during navigation. At rest, soften the square
    // footprint of the mip filter with a hexagonal aperture in linear light.
    float lod = log2(1.0 + radius);
    if (moving || radius < 0.2) return textureLod(sceneColor, vUv, lod).rgb;
    vec2 stepUV = texel * radius * 0.58;
    lod *= 0.83;
    vec2 a = stepUV * vec2(1.0, 0.0);
    vec2 b = stepUV * vec2(0.5, 0.8660254);
    vec2 c = stepUV * vec2(-0.5, 0.8660254);
    vec3 sum = textureLod(sceneColor, vUv, lod).rgb * 2.0;
    sum += textureLod(sceneColor, vUv + a, lod).rgb + textureLod(sceneColor, vUv - a, lod).rgb;
    sum += textureLod(sceneColor, vUv + b, lod).rgb + textureLod(sceneColor, vUv - b, lod).rgb;
    sum += textureLod(sceneColor, vUv + c, lod).rgb + textureLod(sceneColor, vUv - c, lod).rgb;
    return sum * 0.125;
  }

  void main() {
    float y = 1.0 - vUv.y;
    float farBlur = smoothstep(0.0, 0.32, sharp.x - y);
    float nearBlur = smoothstep(0.0, 0.33, y - sharp.y);
    float radius = spread * (0.91 * farBlur + nearBlur);
    vec3 color;
    if (moving || radius >= 1.0) {
      color = lens(radius);
    } else {
      vec4 base = textureLod(sceneColor, vUv, 0.);
      color = radius < .06 ? base.rgb : lens(radius);
      float sharpWeight = 1. - smoothstep(.0, 1., radius);
      #ifdef SINGLE_SAMPLE
        // Only soften high-contrast one-pixel steps. The full-resolution
        // scene is already multisampled on larger desktop displays.
        vec3 dx = dFdx(base.rgb), dy = dFdy(base.rgb);
        float jump = max(dot(dx,dx),dot(dy,dy));
        if (jump > .004) {
          vec2 u = vec2(texel.x * .56, 0.);
          vec2 v = vec2(0., texel.y * .56);
          vec3 local = (textureLod(sceneColor, vUv-u, 0.).rgb + textureLod(sceneColor, vUv+u, 0.).rgb
            + textureLod(sceneColor, vUv-v, 0.).rgb + textureLod(sceneColor, vUv+v, 0.).rgb) * .25;
          color = mix(color, local, .5 * sharpWeight * smoothstep(.004,.03,jump));
        }
      #endif
      // Opaque city walls mark their lower floors in scene alpha. Reuse
      // the lens mip chain to feather their contact with nearby ground.
      float mask = 1. - textureLod(sceneColor, vUv + vec2(-1.3, 1.65) * texel, 2.55).a;
      color *= 1. - min(.29, mask * .75) * base.a * sharpWeight;
    }
    gl_FragColor = vec4(color, 1.0);
    #include <tonemapping_fragment>
    #include <colorspace_fragment>
    vec2 p = (vUv - 0.5) * 2.0;
    gl_FragColor.rgb *= 1.0 - 0.105 * smoothstep(0.45, 1.95, dot(p,p));
    // Fixed to the canvas, so intermittent repaints never animate the grain.
    float noise = fract(52.982 * fract(dot(gl_FragCoord.xy, vec2(0.06711, 0.005837))));
    gl_FragColor.rgb += (noise - 0.5) * grain;
  }
`;

/** One scene target and one display pass. Labels are rendered separately. */
export function createTiltShift(
  renderer: THREE.WebGLRenderer,
  scene: THREE.Scene,
  camera: THREE.Camera,
  { mobile, reduced }: { mobile: boolean; reduced: boolean },
) {
  const hdr = renderer.extensions.has("EXT_color_buffer_float") || renderer.extensions.has("EXT_color_buffer_half_float");
  const compact = mobile || !hdr || (typeof navigator !== "undefined" && navigator.hardwareConcurrency <= 4);
  const target = new THREE.WebGLRenderTarget(1, 1, {
    type: hdr ? THREE.HalfFloatType : THREE.UnsignedByteType,
    samples: compact ? 0 : Math.min(2, renderer.capabilities.maxSamples),
    resolveDepthBuffer: false,
    generateMipmaps: true,
    minFilter: THREE.LinearMipmapLinearFilter,
  });
  const size = new THREE.Vector2();
  const uniforms = {
    sceneColor: { value: target.texture },
    sharp: { value: new THREE.Vector2() },
    texel: { value: new THREE.Vector2() },
    spread: { value: 0 },
    grain: { value: reduced ? 0 : 0.012 },
    moving: { value: false },
  };
  const material = new THREE.ShaderMaterial({
    uniforms,
    defines: target.samples > 0 ? {} : { SINGLE_SAMPLE: 1 },
    depthTest: false,
    depthWrite: false,
    vertexShader: "varying vec2 vUv; void main(){ vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }",
    fragmentShader,
  });
  const quad = new FullScreenQuad(material);

  function setSize() {
    renderer.getDrawingBufferSize(size);
    // Keep the aspect ratio and bound allocation on high-DPI displays.
    const limit = renderer.capabilities.maxTextureSize / Math.max(1, size.x, size.y);
    const scale = Math.min(1, limit, Math.sqrt((compact ? 1_600_000 : 4_000_000) / Math.max(1, size.x * size.y)));
    target.setSize(Math.max(1, Math.round(size.x * scale)), Math.max(1, Math.round(size.y * scale)));
    uniforms.texel.value.set(1 / target.width, 1 / target.height);
  }
  setSize();

  let particles:ReturnType<typeof createPrecipitation>|undefined;
  function render({ radius, moving = false, settled = true, focusY, sky }: LensFrame) {
    const wet=isPrecipitating(sky?.weather);
    if (wet!==Boolean(target.depthTexture)) {
      // Dry weather incurs no depth resolve, depth sampler or particle pass.
      target.dispose();
      target.resolveDepthBuffer=wet;
      target.depthTexture=wet ? new THREE.DepthTexture(target.width,target.height) : null;
      particles?.dispose();
      particles=wet ? createPrecipitation(renderer,camera,compact) : undefined;
    }
    // Give a close-up building a wider sharp band. At city scale let the
    // street grid recede, without blurring the center when the selection moves.
    const zoomOut = THREE.MathUtils.smoothstep(Math.log(Math.max(radius, 1)), Math.log(300), Math.log(9000));
    const band = (mobile ? 0.216 : 0.205) - 0.064 * zoomOut;
    const y = focusY != null && focusY >= 0 && focusY <= 1 ? focusY : 0.5;
    uniforms.sharp.value.set(Math.min(0.5 - band, y - 0.07), Math.max(0.5 + band, y + 0.07));
    uniforms.spread.value = Math.min(compact ? 7 : 13, target.height * (mobile ? 0.0064 : 0.008) * (0.8 + 0.2 * zoomOut));
    uniforms.moving.value = moving;
    const previous = renderer.getRenderTarget();
    renderer.setRenderTarget(target);
    try {
      renderer.render(scene, camera);
    } finally {
      renderer.setRenderTarget(previous);
    }
    quad.render(renderer);
    if (particles && sky && target.depthTexture) particles.render(sky,radius,target.depthTexture,settled && !moving);
  }

  return {
    setSize,
    render,
    pause() { particles?.stop(); },
    dispose() {
      particles?.dispose();
      quad.dispose();
      material.dispose();
      target.dispose();
    },
  };
}
