// Offline authoring only. Regenerate with node scripts/render-station-icons.mjs.
// No WebGL context, model downloads or render loop are needed in the timetable.
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { chromium } from "playwright-core";

// Use --services to bake the public-service models with exactly the same lighting.
const services=process.argv.includes("--services");

const browser=await chromium.launch({channel:"chrome",args:["--enable-unsafe-swiftshader"]});
try {
  const page=await browser.newPage();
  const library={
    "three.js":"build/three.module.js",
    "three.core.js":"build/three.core.js",
    "rounded.js":"examples/jsm/geometries/RoundedBoxGeometry.js",
  };
  await page.route("**/*",async route=>{
    const name=new URL(route.request().url()).pathname.slice(1);
    if(!name)return route.fulfill({contentType:"text/html",body:'<script type="importmap">{"imports":{"three":"/three.js"}}</script>'});
    if(services && name==="service-icons.js")return route.fulfill({contentType:"application/javascript",body:await readFile("scripts/service-icons.mjs")});
    if(!library[name])return route.abort();
    await route.fulfill({contentType:"application/javascript",body:await readFile("node_modules/three/"+library[name])});
  });
  await page.goto("http://localhost/");
  const icons=await page.evaluate(async services=>{
    const T=await import("three"),{RoundedBoxGeometry}=await import("/rounded.js");
    const renderer=new T.WebGLRenderer({antialias:true,alpha:true,preserveDrawingBuffer:true});
    const aspect=services ? 1 : 1.4;
    renderer.setSize(services ? 160 : 224,160);
    renderer.shadowMap.enabled=true;
    renderer.shadowMap.type=T.PCFSoftShadowMap;
    const scene=new T.Scene();
    const key=new T.DirectionalLight(0xfff1d7,2.3);
    key.position.set(-4,8,5);
    key.castShadow=true;
    key.shadow.mapSize.set(1024,1024);
    key.shadow.normalBias=.016;
    key.shadow.bias=-.00012;
    const fill=new T.DirectionalLight(0xffffff,.95);
    fill.position.set(5,4,-4);
    scene.add(new T.HemisphereLight(0xfffaff,0xf1cebf,1.62),key,fill);
    const navy=0x182a41,glass=0x163956,ivory=0xffebc0,metal=0x728394,cream=0xfff4da;
    const red=0xdf3820,blue=0x135bc3,amber=0xffb129,tyre=0x242439;
    let model;
    function mesh(geometry,x,y,z,color) {
      const piece=new T.Mesh(geometry,new T.MeshStandardMaterial({color,roughness:.8}));
      piece.position.set(x,y,z);
      piece.castShadow=piece.receiveShadow=true;
      model.add(piece);
      return piece;
    }
    const box=(x,y,z,w,h,d,r,color)=>mesh(new RoundedBoxGeometry(w,h,d,4,r),x,y,z,color);
    function disk(x,y,z,r,d,color,side=false) {
      const piece=mesh(new T.CylinderGeometry(r,r,d,40),x,y,z,color);
      if(side)piece.rotation.z=Math.PI/2;
      else piece.rotation.x=Math.PI/2;
      return piece;
    }
    const bar=(x,y,z,w,h,d,c,angle=0)=>{
      const piece=box(x,y,z,w,h,d,.42*Math.min(w,h,d),c);
      piece.rotation.z=angle;
      return piece;
    };
    function rails(end,length,width){
      for(const side of [-1,1]){
        box(side*width/2,-.085,end-length/2,.14,.13,length,.06,metal);
        box(side*width/2,-.16,end-length/2,.23,.08,length,.035,navy);
      }
      for(let z=end-.3;z>end-length;z-=.57)box(0,-.21,z,width+.55,.12,.18,.06,0x784c39);
    }
    function metro(){
      // Flat front, overhead current collector, route medallion, rails.
      rails(1.96,3.55,1.35);
      box(0,.23,0,1.85,.38,1.85,.18,navy);
      box(0,1.45,0,2.54,2.4,2.14,.36,blue);
      box(0,1.95,0,2.57,1.65,2.16,.32,cream);
      box(0,1.88,1.021,2.23,1.29,.34,.16,navy);
      for(const side of [-1,1]){
        box(side*.51,1.91,1.14,.91,.84,.18,.085,glass);
        bar(side*.49,2.15,1.24,.6,.08,.035,0x5888a7);
        disk(side*.84,.85,1.06,.205,.09,0x123c8d);
        disk(side*.84,.85,1.12,.159,.092,0xffed9a);
        bar(side*.25,2.96,.03,.14,.74,.14,navy,side*.82);
      }
      bar(0,3.2,.03,1.62,.16,.17,navy);
      box(0,.4,1.01,1.23,.25,.24,.11,navy);
      disk(0,1.04,1.23,.52,.12,cream);
      disk(0,1.04,1.31,.442,.095,0x123fa6);
      bar(.027,1.04,1.38,.155,.605,.069,cream);
      bar(-.069,1.235,1.38,.29,.148,.068,cream,.61);
    }
    function rail(){
      // A locomotive with a raised cab, short nose and a separate coach.
      rails(2.71,5.69,1.33);
      for(const z of [1.54,.05,-1.06,-2.21]){
        box(0,.27,z,1.54,.41,.58,.14,navy);
        disk(.84,.25,z,.265,.14,tyre,true);
        disk(.922,.25,z,.13,.04,metal,true);
      }
      box(0,1.22,-1.7,1.9,1.57,2.15,.24,ivory);
      box(0,2,-1.7,1.94,.3,2.2,.145,0xb6c6cc);
      box(0,.77,-1.7,1.96,.25,2.15,.1,red);
      for(const z of [-1.02,-1.71,-2.38])box(.938,1.4,z,.16,.58,.53,.078,glass);
      box(0,.57,1,2.04,.45,3.06,.17,navy);
      box(0,1.1,.99,1.98,.95,3,.23,red);
      box(0,1.87,.67,1.97,1.58,2.26,.29,ivory);
      box(0,2.59,.66,2.07,.4,2.39,.177,red);
      box(0,1.46,2.07,1.92,.48,.88,.22,red);
      for(const side of [-1,1]){
        box(.45*side,2.027,1.767,.776,.64,.19,.094,glass);
        disk(.63*side,1.21,2.487,.174,.097,cream);
      }
      box(0,.88,2.43,1.64,.172,.187,.084,ivory);
      box(.973,2.01,1.21,.217,.64,.62,.106,glass);
      for(const z of [-.16,.12,.4])box(.99,1.99,z,.11,.56,.136,.044,metal);
      box(0,2.83,1.28,.7,.16,.47,.079,navy);
      box(0,.5,2.5,1.76,.22,.28,.107,metal);
    }
    function bus(){
      // High coach windows, luggage bays, mirrors and two large road wheels.
      box(0,.43,0,1.65,.58,3.84,.23,navy);
      box(0,1.39,0,1.96,2.05,4.45,.41,amber);
      box(0,1.5,0,1.985,.17,4.47,.08,cream);
      box(0,1.96,0,2,1.19,4.52,.33,amber);
      box(0,1.75,2.145,1.68,1.16,.33,.159,glass);
      box(0,2.52,-.24,1.2,.24,1.72,.12,cream);
      box(0,.51,2.12,1.56,.22,.32,.095,ivory);
      box(0,.8,2.215,.66,.11,.08,.048,navy);
      for(const side of [-1,1]){
        box(side*.63,.827,2.16,.36,.282,.21,.101,cream);
        box(side*1.065,1.89,2.08,.35,.096,.1,.047,tyre);
        box(side*1.211,1.735,2.077,.18,.4,.26,.087,navy);
      }
      for(const z of [1.606,.548,-.527,-1.61])box(.966,1.87,z,.218,.916,.9,.108,glass);
      for(const z of [1.34,-1.34]){
        disk(.975,.466,z,.47,.341,tyre,true);
        disk(1.155,.466,z,.243,.062,ivory,true);
        disk(1.195,.466,z,.117,.046,metal,true);
      }
      box(1.004,.926,0,.102,.123,1.34,.05,ivory);
    }
    const icons={};
    const models = services ? (await import("/service-icons.js")).serviceIcons({T,mesh,box,disk,bar}) : [["metro",metro,0,.25],["rail",rail,.87,.33],["coach",bus,1.14,.24]];
    for(const [name,make,angle,tilt] of models){
      if(name==="logo" || name==="village")renderer.setSize(640,640);
      else if(services)renderer.setSize(160,160);
      model=new T.Group();
      make();
      scene.add(model);
      const camera=new T.OrthographicCamera(-1,1,1,-1,.1,70);
      camera.position.set(20*Math.sin(angle),20*tilt,20*Math.cos(angle));
      camera.lookAt(0,0,0);
      camera.updateMatrixWorld();
      model.updateMatrixWorld();
      const bounds=new T.Box3();
      const point=new T.Vector3();
      for(const part of model.children){
        const vertices=part.geometry.attributes.position;
        for(let i=0;i<vertices.count;i++){
          point.fromBufferAttribute(vertices,i).applyMatrix4(part.matrixWorld).applyMatrix4(camera.matrixWorldInverse);
          bounds.expandByPoint(point);
        }
      }
      const {x,y}=bounds.getCenter(new T.Vector3()),size=bounds.getSize(new T.Vector3());
      const half=Math.max(size.x/aspect,size.y)*.526;
      Object.assign(camera,{left:x-aspect*half,right:x+aspect*half,top:y+half,bottom:y-half});
      camera.updateProjectionMatrix();
      renderer.render(scene,camera);
      icons[name]=renderer.domElement.toDataURL(name==="logo" || name==="village" ? "image/png" : "image/webp",.96).split(",")[1];
      scene.remove(model);
      for(const child of model.children){child.material.dispose();child.geometry.dispose()}
    }
    renderer.dispose();
    return icons;
  },services);
  await mkdir("public/clay",{recursive:true});
  if(services){
    const {renderBrand}=await import("./render-brand.mjs");
    await renderBrand(page,icons.logo,icons.village);
    delete icons.logo;
    delete icons.village;
  }
  for(const [name,bytes] of Object.entries(icons)){
    if(name==="logo") { await writeFile("public/clay/osan-twin.png",Buffer.from(bytes,"base64"));continue; }
    await writeFile("public/clay/"+(services ? "service-" : "station-")+name+".webp",Buffer.from(bytes,"base64"));
  }
}finally{
  await browser.close();
}
