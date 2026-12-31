type Video = {
  id:string;
  site?:string;
  alsoAt?:string;
  caption?:string;
  category:"guide"|"report"|"archive";
  libraryAddress?:string;
  checkPlayer:boolean;
};

export type MapPost = {
  id:string; name:string; lat:number; lon:number; title:string;
  date:string; time?:string; through?:string; source:string; url:string; video?:Video;
};
export type PlaceVideo = MapPost & {video:Video};
type Point = {x:number;z:number};
type Box = {left:number;right:number;top:number;bottom:number};

export const postDelay = 450;
export const postRadius = 950;

// Live bus frames may redraw a settled camera many times. Only a new
// viewpoint or an explicit reset should restart this delay.
export function postIdle(draw:()=>void) {
  let view="", ready=false;
  let timer:ReturnType<typeof setTimeout>|undefined;
  const reset=()=>{
    clearTimeout(timer);
    view="";
    ready=false;
  };
  return {reset, settled(key:string) {
    if(view===key)return ready;
    reset();
    view=key;
    timer=setTimeout(()=>{
      if(view!==key)return;
      ready=true;
      draw();
    },postDelay);
    return false;
  }};
}

// Prefer local announcements to videos. Measure distance from the camera
// target, never from the saved home or a previously selected neighbourhood.
export function focusedPost(posts:MapPost[], target:Point, radius:number,
  xz:(lon:number,lat:number)=>Point, today:string) {
  if (!(radius>0 && radius<=postRadius)) return;
  let best:MapPost|undefined;
  const range=radius*.155;
  let nearest=range;
  for(const post of posts) {
    if(!post.title.trim() || !post.name.trim() || !/^\d{4}-\d\d-\d\d$/.test(post.date) ||
       post.date>today || (post.through && post.through<today) || !Number.isFinite(post.lat) || !Number.isFinite(post.lon))continue;
    const {x,z}=xz(post.lon,post.lat);
    const distance=Math.hypot(x-target.x,z-target.z);
    if(distance>range || !Number.isFinite(distance))continue;
    if(best) {
      if(!best.video && post.video)continue;
      if(Boolean(best.video)===Boolean(post.video)) {
        if(distance>nearest)continue;
        if(distance===nearest && post.date+(post.time??"")<=best.date+(best.time??""))continue;
      }
    }
    best=post;
    nearest=distance;
  }
  return best;
}

// In a narrow gap the venue already appears above the one-line headline.
// Keep the full original in the accessible name and the opened article.
export function compactHeadline(post:Pick<MapPost,"title"|"name">) {
  const {name,title}=post;
  const index=title.indexOf(name+" ");
  if(index<0 || !/^(?:오산시,\s*)?(?:20\d\d년\s*)?$/.test(title.slice(0,index))) return title;
  const topic=title.slice(index+name.length).trim().replace(/\s+안내$/,"");
  return topic.length>=5 ? topic : title;
}

// Screen coordinates in CSS px, measured on a settled view. Try the nearest
// gap first. A row can start immediately after the bottom of a real label
// instead of jumping between a few predetermined offsets.
export function postSlot(x:number,y:number,w:number,h:number,blocked:Box[],video?:{sign?:Box}) {
  if (w<183 || x<w*.16 || x>w*.84 || y<h*.18 || y>h*.82) return;
  const sizes=[[218,76],[182,76],[218,44]];
  if(video)sizes.push([158,44]);
  for (const [naturalWidth,height] of sizes) {
    const aboveTip=naturalWidth===158 ? 12 : 13;
    const width=Math.min(naturalWidth,w-28);
    const clearance=height===44 ? 29 : 33;
    const lefts=new Set([0,-48,48,-86,86].map(offset=>
      Math.round(Math.max(12,Math.min(w-width-12,x-width/2+offset)))));
    for (const below of [false,true]) {
      const tops=new Set([below ? Math.ceil(y+clearance) : Math.floor(y-clearance-height)]);
      for (const box of blocked) {
        const top=below ? Math.ceil(box.bottom+aboveTip) : Math.floor(box.top-height-14);
        const gap=below ? top-y : y-top-height;
        if (gap>=clearance && gap<=126) tops.add(top);
      }
      for (const top of [...tops].sort((a,b)=>below ? a-b : b-a)) {
        if (top<16 || top+height>h-16) continue;
        for (const left of lefts) {
          const tail=Math.round(x-left);
          if (tail<19 || tail>width-19) continue;
          const occupied=blocked.some(b=>left-6<b.right && left+width+6>b.left &&
            top-(below?aboveTip:6)<b.bottom && top+height+(below?7:14)>b.top);
          if (!occupied) return {left,top,width,tail,below,compact:height<76};
        }
      }
    }
  }

  // A short label needs the actual venue sign for context. Reserve the
  // horizontal connector too, so neither part can cover another target.
  const sign=video?.sign;
  if(!sign || sign.right<=sign.left || sign.bottom<=sign.top)return;
  const width=78,height=44,gap=12,pad=5;
  const center=(sign.top+sign.bottom)/2;
  for(const side of ["left","right"] as const) {
    const left=side==="left" ? Math.floor(sign.left-gap-width) : Math.ceil(sign.right+gap);
    if(left<12 || left+width>w-12)continue;
    for(const offset of [0,-10,10,-20,20]) {
      const top=Math.round(center-height/2+offset);
      if(top<16 || top+height>h-16)continue;
      const tail=Math.max(13,Math.min(height-13,Math.round(center-top)));
      if(top+tail<sign.top+4 || top+tail>sign.bottom-4)continue;
      const start=side==="left" ? left-pad : sign.right;
      const end=side==="left" ? sign.left : left+width+pad;
      if(blocked.some(b=>start<b.right && end>b.left && top-pad<b.bottom && top+height+pad>b.top))continue;
      return {left,top,width,tail,below:false,compact:true,side};
    }
  }
}
