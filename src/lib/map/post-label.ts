export type MapPost = {
  id:string; name:string; lat:number; lon:number; title:string;
  date:string; time?:string; through?:string; source:string; url:string;
};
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

// The caller supplies reviewed recent posts. Distance is to the camera
// target, never the saved home or a previously selected neighbourhood.
export function focusedPost(posts:MapPost[], target:Point, radius:number,
  xz:(lon:number,lat:number)=>Point, today:string) {
  if (!(radius>0 && radius<=postRadius)) return;
  let best:MapPost|undefined;
  let nearest=radius*.155;
  for(const post of posts) {
    if(!post.title.trim() || !post.name.trim() || !/^\d{4}-\d\d-\d\d$/.test(post.date) ||
       post.date>today || (post.through && post.through<today) || !Number.isFinite(post.lat) || !Number.isFinite(post.lon))continue;
    const {x,z}=xz(post.lon,post.lat);
    const distance=Math.hypot(x-target.x,z-target.z);
    if(distance>nearest || !Number.isFinite(distance))continue;
    if(best && distance===nearest && post.date+(post.time??"")<=best.date+(best.time??""))continue;
    best=post;
    nearest=distance;
  }
  return best;
}

// Screen coordinates in CSS px. Reserve space for the tail and drop shadow.
// The card yields to all current labels, even when none of the slots fits.
export function postSlot(x:number,y:number,w:number,h:number,blocked:Box[]) {
  const width=Math.min(218,w-28),height=76;
  if(width<155 || x<w*.16 || x>w*.84 || y<h*.18 || y>h*.82)return;
  for(const below of [false,true]) {
    for(const gap of [33,64,94,116]) {
      const top=below ? y+gap : y-gap-height;
      if(top<16 || top+height>h-16)continue;
      for(const offset of [0, -56, 56]) {
        const left=Math.round(Math.max(12,Math.min(w-width-12,x-width/2+offset)));
        const tail=Math.round(x-left);
        if(tail<19 || tail>width-19)continue;
        const occupied=blocked.some(b=>left-6<b.right && left+width+6>b.left &&
          top-(below?13:6)<b.bottom && top+height+(below?7:14)>b.top);
        if(!occupied)return {left,top:Math.round(top),width,tail,below};
      }
    }
  }
}
