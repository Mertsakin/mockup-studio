import * as THREE from 'three';

/* The studio around the devices, as metal reflects it: linear radiance by direction, shared by the raster's reflection
   environment (environment.js) and the path tracer's (pathtrace.js).
   - SWEEP: the even light-grey backdrop, top to bottom;
   - FILL: what a product photographer adds so dark metal shows its shape: a soft box overhead, a tall strip on each side
     behind the product (they draw the edges), a wide soft gradient from the front left, and the lit table below.
     Each has soft edges: surfaces shade gradually, only edges and chamfers get a line.
   A screen's cover glass reflects the plain sweep only (roomTexture(false), materials.js M.glare): the fill lights must
   not wash over a screenshot. Directions: az 0 = the camera's side, 90 = right; el = height above the horizon. */
const SWEEP=[[0,'#d6d8dc'],[.45,'#bcc0c5'],[.52,'#9fa3a9'],[1,'#8a8e94']];
const FILL=[
  {az:0,el:78,w:50,h:26,soft:16,v:1.5},
  {az:-122,el:22,w:12,h:46,soft:9,v:2.8},
  {az:142,el:22,w:12,h:46,soft:9,v:2.2},
  {az:-48,el:26,w:26,h:26,soft:26,v:.75}
];
const TABLE=[.34,.95];  // the lit table's radiance: near the horizon, right under the devices (a pool of light: a lid leaning away shades from top to bottom)
const stops=SWEEP.map(([t,c])=>[t,new THREE.Color(c)]);
const step=t=>{t=Math.min(1,Math.max(0,t));return t*t*(3-2*t);};
// adds the room's radiance in direction (azimuth, elevation; degrees) to out (THREE.Color)
function roomAt(az,el,out,fill){
  const t=(90-el)/180;let j=1;while(j<stops.length-1&&stops[j][0]<t)j++;
  const [t0,c0]=stops[j-1],[t1,c1]=stops[j];out.lerpColors(c0,c1,(t-t0)/(t1-t0));
  if(!fill)return out;
  let add=0;
  for(const f of FILL){
    // across: degrees along the parallel (a panel near the zenith keeps its width), up: degrees of elevation
    let da=Math.abs(az-f.az)%360;if(da>180)da=360-da;
    const dx=da*Math.cos(el*Math.PI/180),dy=Math.abs(el-f.el);
    add+=f.v*step((f.w+f.soft-dx)/(2*f.soft))*step((f.h+f.soft-dy)/(2*f.soft));
  }
  if(el<0){const k=step(-el/12),t=TABLE[0]+(TABLE[1]-TABLE[0])*step((-el-10)/70);out.r+=(t-out.r)*k;out.g+=(t-out.g)*k;out.b+=(t*1.02-out.b)*k;}
  out.r+=add;out.g+=add;out.b+=add;return out;
}
// equirectangular, row 0 = zenith; column u: the direction three's equirectUv gives it (u = atan2(z, x) / 2π + .5)
const colAz=(x,W)=>{const a=((x+.5)/W-.5)*2*Math.PI;return Math.atan2(Math.cos(a),Math.sin(a))*180/Math.PI;};
function roomTexture(fill,W=256,H=128){
  const d=new Float32Array(W*H*4),c=new THREE.Color();
  for(let y=0;y<H;y++)for(let x=0;x<W;x++){const i=(y*W+x)*4;roomAt(colAz(x,W),90-180*(y+.5)/H,c,fill);d[i]=c.r;d[i+1]=c.g;d[i+2]=c.b;d[i+3]=1;}
  const t=new THREE.DataTexture(d,W,H,THREE.RGBAFormat,THREE.FloatType);
  t.mapping=THREE.EquirectangularReflectionMapping;t.minFilter=t.magFilter=THREE.LinearFilter;t.wrapS=THREE.RepeatWrapping;t.flipY=true;t.needsUpdate=true;return t;
}

export {colAz,roomAt,roomTexture};
