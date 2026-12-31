import * as THREE from "three";
import { FullScreenQuad } from "three/addons/postprocessing/Pass.js";
import type { MapWeather } from "@/lib/weather-status";

export const isPrecipitating = (kind?:MapWeather["weather"]) =>
  kind==="rain" || kind==="snow" || kind==="sleet";

type Surface = {value:THREE.Vector2};
type Shader = Parameters<THREE.MeshStandardMaterial["onBeforeCompile"]>[0];

// Apply a highlight to upward-facing clay surfaces. The mask is fixed to
// the terrain, so highlights cannot slide across façades while orbiting.
// Unlit traffic lines, water, signs and the DOM are outside this pass.
export function weatherSurface(shader:Shader, state:Surface, coverage:number) {
  shader.uniforms.weatherSurface=state;
  shader.uniforms.weatherCoverage={value:coverage};
  shader.fragmentShader = "uniform vec2 weatherSurface; uniform float weatherCoverage;\n"+shader.fragmentShader.replace(
    "#include <lights_physical_fragment>", /* glsl */ `
    if (weatherSurface.x + weatherSurface.y > .001) {
      vec3 upNormal = inverseTransformDirection(normal, viewMatrix);
      float upward = smoothstep(.42, .97, upNormal.y);
      vec3 site = cameraPosition - vViewPosition * mat3(viewMatrix);
      float patches = .5 + .23 * sin(site.x * .057 + site.z * .019) +
        .16 * sin(site.z * .18 - site.x * .042) + .10 * sin(site.x * .37 + site.z * .29);
      float wet = weatherSurface.x * (.16 + upward * (.52 + .30 * patches));
      float frost = weatherSurface.y * weatherCoverage * upward * (.65 + .35 * patches);
      diffuseColor.rgb *= mix(vec3(1.), vec3(.64, .73, .82), wet);
      diffuseColor.rgb = mix(diffuseColor.rgb, vec3(.70,.89,1.), frost);
      roughnessFactor = mix(roughnessFactor, .29, wet);
      roughnessFactor = mix(roughnessFactor, .86, frost);
    }
    #include <lights_physical_fragment>`);
}

export function surfaceAmounts({weather,weatherStrength:amount}:MapWeather, out:THREE.Vector2) {
  const strength=THREE.MathUtils.clamp(amount,0,1);
  const wet=weather==="rain" ? .48+.42*strength : weather==="sleet" ? .45+.28*strength : 0;
  const snow=weather==="snow" ? .36+.41*strength : weather==="sleet" ? .16+.16*strength : 0;
  return out.set(wet,snow);
}

// One instanced batch in world space. Wrap each particle in a box moving
// with the frustum, while keeping its world position continuous across pans.
// Direction is artistic. Only speed, precipitation type and density use data.
const vertex=/* glsl */ `
  attribute vec4 seed;
  uniform float seconds, span, slope, gust, snowfall;
  uniform vec2 dimensions;
  uniform sampler2D cityDepth;
  varying vec2 local;
  varying vec3 particle;
  void main() {
    float flake = 1. - step(snowfall,seed.w);
    float phase = seed.x * 48. + seed.y * 77.;
    float size = fract(seed.z * 319. + seed.w * 12.);
    vec3 back = vec3(viewMatrix[0].z,viewMatrix[1].z,viewMatrix[2].z);
    // A few short-lived ripples on surfaces near street level. Sample the
    // depth at each projected landing and skip the skyline and tall roofs.
    if (seed.w > .966 && flake<.5) {
      vec3 point = cameraPosition/span-back;
      vec2 ground = fract(seed.xy-point.xz/1.4+.5)-.5;
      point.xz+=ground*1.4;
      vec4 landing = projectionMatrix*viewMatrix*vec4(point*span,1.);
      vec2 uv=landing.xy/landing.w*.5+.5;
      float depth=texture2D(cityDepth,uv).r;
      float distanceToGround=projectionMatrix[3][2]/(depth*2.-1.+projectionMatrix[2][2]);
      if (depth>=1. || abs(distanceToGround-landing.w)>span*.07) {
        gl_Position=vec4(2.,2.,2.,1.);return;
      }
      float age=fract(phase+seconds*(1.+seed.z));
      local=position.xy;
      landing.xy+=local*vec2(1.,clamp(back.y,.24,.8))*(2.+age*6.)*2./dimensions*landing.w;
      landing.z=(depth*2.-1.-.00001)*landing.w;
      gl_Position=landing;
      particle=vec3(2.,(1.-age)*.54,age);
      return;
    }
    float velocity = mix(.53 + .29*size,.049 + .052*size,flake);
    vec3 drift = vec3(.065+.29*gust,-1.,-.096*gust);
    vec3 travel = seconds * velocity * drift;
    travel.xz += flake * vec2(sin(seconds * 1.68 + phase), cos(seconds * 1.27 + phase))
                * (.009+.014*gust);
    float width = max(1.55, dimensions.x/dimensions.y*1.04);
    vec3 box = vec3(width,1.32,width);
    vec3 middle = cameraPosition/span - back*.79;
    vec3 delta = fract(seed.xyz + (travel-middle)/box + .5)-.5;
    vec3 world = (middle+box*delta)*span;
    vec4 eye = viewMatrix*vec4(world,1.);
    float range = -eye.z/span;
    float edge = max(abs(delta.x),max(abs(delta.y),abs(delta.z)));
    float fade = smoothstep(.19,.40,range)*(1.-smoothstep(1.16,1.54,range))*
                 (1.-smoothstep(.43,.5,edge));
    if (fade <= .001) { gl_Position=vec4(2.,2.,2.,1.); return; }
    vec4 clip = projectionMatrix*eye;
    vec3 velocityView = mat3(viewMatrix)*drift;
    vec2 axis = normalize(velocityView.xy + eye.xy/(-eye.z)*velocityView.z + vec2(.00001));
    float scale=clamp(.74/range,.56,2.45);
    float radius = (1.56 + size*1.96)*scale;
    float halfWidth = mix(clamp(1.03*scale,.83,1.72),radius,flake);
    float halfHeight = mix((4.2 + 4.6*size + slope*2.4)*scale,radius,flake);
    local = position.xy;
    vec2 pixels = vec2(axis.y,-axis.x)*local.x*halfWidth + axis*local.y*halfHeight;
    clip.xy += pixels*(2./dimensions)*clip.w;
    particle=vec3(flake,fade * (.68+.32*size),clamp((scale-1.15)*.75,0.,.76));
    gl_Position = clip;
  }
`;
const fragment=/* glsl */ `
  uniform sampler2D cityDepth;
  uniform vec2 inverseBuffer;
  varying vec2 local;
  varying vec3 particle;
  void main(){
    // Compare at the same projection as the cached city. Roofs occlude
    // distant drops; the largest, closest flakes are softly out of focus.
    float depth = texture2D(cityDepth, gl_FragCoord.xy*inverseBuffer).r;
    if (gl_FragCoord.z > depth) discard;
    float soft=particle.z;
    float alpha;
    vec3 color;
    if (particle.x>1.5) {
      float band=abs(length(local)-.72);
      alpha=1.-smoothstep(.035,.27,band);
      color=vec3(.85,.96,1.);
    } else if (particle.x>.5) {
      float d=length(local);
      // A softly lobed edge and a cool shadow keep even the nearest flakes
      // legible in front of a snow-dusted roof.
      d*=1.+.10*soft*cos(atan(local.y,local.x+.0001)*6.);
      alpha=(1.-smoothstep(.58-.31*soft,1.,d))*mix(1.,.79,soft);
      color=mix(vec3(1.),vec3(.51,.71,.85),smoothstep(.39,.99,d+.21*local.y));
    } else {
      float width=.63+.21*local.y;
      float edge=abs(local.x)/width;
      float head=smoothstep(-1.,.65,local.y)*(1.-smoothstep(.8,1.,local.y));
      alpha=(1.-smoothstep(.1,1.42,edge))*(.22+.69*head)*(1.-smoothstep(.84,1.,abs(local.y)));
      color=mix(vec3(.67,.84,.98),vec3(.97,.995,1.),head);
    }
    gl_FragColor=vec4(color,alpha*particle.y);
  }
`;

export function createPrecipitation(renderer:THREE.WebGLRenderer,camera:THREE.Camera,compact:boolean) {
  const max=compact?9500:18000;
  const plane=new THREE.PlaneGeometry(2,2);
  const geometry=new THREE.InstancedBufferGeometry();
  geometry.index=plane.index;
  geometry.setAttribute("position",plane.getAttribute("position"));
  const seeds=new Float32Array(max*4);
  let rand=7429;
  for (let i=0;i<seeds.length;i++) {
    rand=(Math.imul(1664525,rand)+1013904223)>>>0;
    seeds[i]=rand/4294967296;
  }
  geometry.setAttribute("seed",new THREE.InstancedBufferAttribute(seeds,4));
  const dims=new THREE.Vector2(), pixels=new THREE.Vector2();
  const uniforms={
    seconds:{value:0},span:{value:1},gust:{value:0},slope:{value:1},snowfall:{value:0},
    dimensions:{value:dims},inverseBuffer:{value:new THREE.Vector2()},
    cityDepth:{value:null as THREE.DepthTexture|null},
  };
  const material=new THREE.ShaderMaterial({
    uniforms,vertexShader:vertex,fragmentShader:fragment,
    transparent:true,depthTest:false,depthWrite:false,toneMapped:false,
  });
  const field=new THREE.Mesh(geometry,material);
  field.name="precipitation";
  field.frustumCulled=false;
  const precipitation=new THREE.Scene();
  precipitation.add(field);
  // Cache the tone-mapped, tilt-shifted frame on the GPU. No readback to
  // JavaScript, city geometry submission, label layout or extra DOM canvas.
  let image:THREE.FramebufferTexture|undefined;
  const background=new THREE.ShaderMaterial({
    uniforms:{still:{value:null as THREE.Texture|null}},depthTest:false,depthWrite:false,toneMapped:false,
    vertexShader:"varying vec2 coord; void main(){coord=uv;gl_Position=vec4(position.xy,0.,1.);}",
    fragmentShader:"varying vec2 coord; uniform sampler2D still; void main(){gl_FragColor=texture2D(still,coord);}",
  });
  const copy=new FullScreenQuad(background);
  const reduce=window.matchMedia("(prefers-reduced-motion: reduce)");
  let timer=0,frame=0,previous=0;
  const stop=()=>{
    window.clearTimeout(timer);
    window.cancelAnimationFrame(frame);
    frame=timer=0;
  };
  function draw(replay:boolean) {
    const auto=renderer.autoClear;
    renderer.autoClear=false;
    try {
      if (replay) copy.render(renderer);
      renderer.render(precipitation,camera);
    } finally { renderer.autoClear=auto; }
  }
  function schedule() {
    if (!image || reduce.matches || document.hidden || frame || timer) return;
    const interval=1000/(compact ? 22 : pixels.x*pixels.y>2_400_000 ? 24 : 30);
    timer=window.setTimeout(()=>{
      timer=0;
      frame=requestAnimationFrame(animate);
    },Math.max(0,interval-(performance.now()-previous)-5));
  }
  function animate(time:number) {
    frame=0;
    if (!image || reduce.matches || document.hidden || renderer.getContext().isContextLost()) return;
    uniforms.seconds.value+=Math.max(0,Math.min(.11,(time-previous)/1000));
    previous=time;
    draw(true);
    schedule();
  }
  function render(state:MapWeather,radius:number,depth:THREE.DepthTexture,settled:boolean) {
    stop();
    renderer.getSize(dims);
    renderer.getDrawingBufferSize(pixels);
    const {weather,weatherStrength,windMs}=state;
    const fraction=THREE.MathUtils.clamp(weatherStrength,0,1);
    uniforms.inverseBuffer.value.set(1/pixels.x,1/pixels.y);
    uniforms.cityDepth.value=depth;
    uniforms.span.value=Math.max(1,radius);
    uniforms.gust.value=Math.min(1,windMs/9);
    uniforms.slope.value=fraction;
    uniforms.snowfall.value=weather==="snow" ? 1 : weather==="sleet" ? .48 : 0;
    const budget=Math.min(max,Math.max(4500,dims.x*dims.y/(compact ? 41 : 61)));
    geometry.instanceCount=Math.floor(budget*(.43+.57*fraction)*(reduce.matches ? .70 : 1));
    const now=performance.now();
    if (!reduce.matches && previous) uniforms.seconds.value+=Math.max(0,Math.min(.11,(now-previous)/1000));
    previous=now;
    if (settled && !reduce.matches) {
      if (!image || image.image.width!==pixels.x || image.image.height!==pixels.y) {
        image?.dispose();
        image=new THREE.FramebufferTexture(pixels.x,pixels.y);
        background.uniforms.still.value=image;
      }
      renderer.copyFramebufferToTexture(image);
      schedule();
    }
    draw(false);
  }
  function dispose(){
    stop();
    geometry.dispose();
    material.dispose();
    plane.dispose();
    copy.dispose();
    background.dispose();
    image?.dispose();
  }
  return {render,stop,dispose};
}
