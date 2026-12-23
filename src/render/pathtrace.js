import * as THREE from 'three';
import {HDRLoader} from 'three/addons/loaders/HDRLoader.js';
import {DenoiseMaterial,GradientEquirectTexture,PhysicalCamera,ShapedAreaLight,WebGLPathTracer} from 'three-gpu-pathtracer';
import {RT} from '../devices/rt.js';
import {M} from '../devices/materials.js';
import {lightTan} from '../lights/mods.js';
import {DOF_SAMPLES,renderNow} from './accumulation.js';
import {LIGHT_SCALE,camera,overlays,renderer,req,scene} from './renderer.js';
import {ground,hemi,lightRoot,pivot,wall} from './stage.js';
import {floorOn as floorShown,state,view} from '../state/state.js';
import {D2R,V3,mkCanvas} from '../util.js';
import {paintGradient} from './backgrounds.js';
import {colAz,roomAt} from './room.js';
import {KNEE,toneOf as neutral} from './tone.js';
import {apertureCm,dof,dofOn,focusDistance} from './lens.js';
import {reflectionLayer,reflectionPlane} from './reflection.js';

/* Photo quality (three-gpu-pathtracer): the export (renderPathTraced) and the idle preview (previewTick) share one
   studio set-up (setupStudio), applied to the live scene and undone right after; nothing else ever sees it, because
   any change (req) stops the preview first. During the set-up:
   - the studio lights become area lights of the same size / position (sun: directional), calibrated to the raster
     irradiance (E = intensity * LIGHT_SCALE); the environment is the raster view's grey studio sweep (the room of
     environment.js, so metal reflects the same bright, even surroundings) with a photographed studio HDRI (Poly Haven,
     CC0) laid over it (max), which adds real softbox highlights; it stands in for hemisphere + reflection environment;
   - screens become emissive (MeshBasic does not emit here), glare / contact-shadow decals and overlays hide. They light
     the scene; their own pixels come from the rasteriser afterwards (screenLayer), so a screenshot's colours are exact;
   - clearcoat materials are swapped for coat-less copies: this path tracer renders clearcoat black;
   - with the floor on and a solid / gradient background, an opaque floor disc replaces the shadow catcher (real
     contact shadows). It is calibrated like one (calibrateFloor): an albedo map plus a self-glow map that fills in
     what the lights and the environment put on an unoccluded floor, so the floor shows the background (solid or
     gradient, sampled where each floor point lands on screen; after tone mapping) and darkens only where the devices
     block light, by shadowOpacity at most. Away from the devices the albedo fades to zero and the glow to the plain
     background, and the outer rim fades out (alpha) between two equal colours, so the disc's edge is invisible;
     outside it the export paints the background behind the transparent render. The fade is not what hides the floor
     (stochastic transparency between different colours left a grainy band where perspective squeezes the far floor).
     There is no wall: a backdrop wall in a dark colour used to be what the metal surfaces reflected (silver bodies
     came out black). The background itself is always composited outside, as chosen (solid / gradient exact, no tone
     mapping). */
const SHAPES={softbox:[1.25,.85],strip:[.3,1.5],window:[1,1.3],octa:[1,1,true],umbrella:[1,1,true],dish:[1,1,true],
  flash:[1,1,true],reflector:[1,1,true],bulb:[1,1,true],overcast:[1,1,true]};
const ENV_SCALE=1,SCREEN_GLOW=1,PT_TEX_BUDGET=512*1024*1024,HDRI='hdri/photo_studio_01_1k.hdr',ENV_MEAN=.45;  // ENV_MEAN: the HDRI's average radiance before it is laid over the sweep
const PREVIEW_SAMPLES=64,PREVIEW_SCALE=.5,FLOOR_SOLID=1.6,FLOOR_FADE=6,FLOOR_RIM=.8,TRACE_TILE_PX=1e6,TRACE_QUEUE=2;  // floor: full shadows to FLOOR_SOLID x fit radius, none (plain background) at FLOOR_FADE x, the disc's radius; alpha fades over the outer 1 - FLOOR_RIM of it
let pt=null,denoise=null,hdri=null,floorCal=null;  // floorCal: the current set-up's floor, for calibrateFloor
const envUpCache=new Map();

// radial weight of the floor's shadow catching: 1 inside FLOOR_SOLID / FLOOR_FADE of the disc radius, smoothstep to
// 0 at the rim (floorWeightMap: the same as a texture, for the calibration mask)
const floorWeight=t=>{const a=FLOOR_SOLID/FLOOR_FADE,u=Math.min(1,Math.max(0,(t-a)/(1-a)));return 1-u*u*(3-2*u);};
const radialTex=new Map();
function radialMap(name,f){
  if(radialTex.has(name))return radialTex.get(name);
  const N=512,c=mkCanvas(N,N),g=c.getContext('2d'),gr=g.createRadialGradient(N/2,N/2,0,N/2,N/2,N/2);
  for(let i=0;i<=32;i++){const v=Math.round(255*f(i/32));gr.addColorStop(i/32,`rgb(${v},${v},${v})`);}
  g.fillStyle=gr;g.fillRect(0,0,N,N);const t=new THREE.CanvasTexture(c);radialTex.set(name,t);return t;
}
const floorWeightMap=()=>radialMap('weight',floorWeight);
// the rim's alpha: 1 up to FLOOR_RIM of the radius, smoothstep to 0 at the edge
const floorRimMap=()=>radialMap('rim',t=>{const u=Math.min(1,Math.max(0,(t-FLOOR_RIM)/(1-FLOOR_RIM)));return 1-u*u*(3-2*u);});
function studioLights(){
  const R=view.fitRadius,c=new V3(pivot.position.x,pivot.position.y,0),out=[];
  state.lights.forEach(L=>{
    if(L.intensity<=0)return;
    const az=L.az*D2R,el=L.el*D2R,d=R*L.dist,E=L.intensity*LIGHT_SCALE;
    const pos=new V3(c.x+d*Math.cos(el)*Math.sin(az),c.y+d*Math.sin(el),c.z+d*Math.cos(el)*Math.cos(az));
    let l;
    if(L.mod==='sun'){l=new THREE.DirectionalLight(L.color,E);l.target.position.copy(c);out.push(l.target);}
    else{
      const [sw,sh,round]=SHAPES[L.mod]||[1,1],S=Math.max(lightTan(L)*d,R*.02),w=S*sw,h=S*sh;
      const area=w*h*(round?Math.PI/4:1);
      l=new ShapedAreaLight(L.color,E*d*d/area,w,h);l.isCircular=!!round;
    }
    l.position.copy(pos);l.lookAt(c);out.push(l);
  });
  return out;
}
const texelReader=tex=>tex.type===THREE.HalfFloatType?THREE.DataUtils.fromHalfFloat:v=>v;
// Builds the environment: the raster's room (room.js, fill lights included) with the HDRI (scaled to ENV_MEAN on average) laid over it.
// The loader hands out half floats (Uint16): decode before summing (summed raw they once made the scale ~1e-5,
// an environment that was effectively off, so the old backdrop wall was all that metal reflected).
async function loadHdri(){
  if(hdri)return hdri;
  const src=await new HDRLoader().loadAsync(HDRI),{width:W,height:H}=src.image,d=src.image.data,f=texelReader(src),n=W*H;
  let sum=0;for(let i=0;i<d.length;i+=4)sum+=.2126*f(d[i])+.7152*f(d[i+1])+.0722*f(d[i+2]);
  const k=ENV_MEAN/Math.max(1e-4,sum/n),out=new Float32Array(n*4),room=new THREE.Color();
  for(let y=0;y<H;y++){
    const el=90-180*(y+.5)/H;
    for(let x=0;x<W;x++){const i=(y*W+x)*4;roomAt(colAz(x,W),el,room,true);
      out[i]=Math.max(room.r,f(d[i])*k);out[i+1]=Math.max(room.g,f(d[i+1])*k);out[i+2]=Math.max(room.b,f(d[i+2])*k);out[i+3]=1;}
  }
  src.dispose();
  // same row order as the source (row 0 = zenith), so flipY stays true like the loader's texture
  hdri=new THREE.DataTexture(out,W,H,THREE.RGBAFormat,THREE.FloatType);hdri.mapping=THREE.EquirectangularReflectionMapping;hdri.flipY=true;hdri.needsUpdate=true;
  return hdri;
}
// Irradiance an up-facing surface receives from the environment at intensity 1, over pi: the radiance a white
// Lambertian floor shows. Cached per texture.
function envUp(tex){
  if(envUpCache.has(tex))return envUpCache.get(tex);
  const {width:W,height:H}=tex.image,d=tex.image.data,f=texelReader(tex);let e=0;
  for(let y=0;y<H;y++){const th=tex.flipY?Math.PI*(y+.5)/H:Math.PI*(1-(y+.5)/H);if(th>=Math.PI/2)continue;  // angle from the zenith
    const w=Math.cos(th)*Math.sin(th)*(Math.PI/H)*(2*Math.PI/W);
    for(let x=0;x<W;x++){const i=(y*W+x)*4;e+=w*(.2126*f(d[i])+.7152*f(d[i+1])+.0722*f(d[i+2]));}}
  envUpCache.set(tex,e/Math.PI);return e/Math.PI;
}
/* Depth of field (render/lens.js): the path tracer reads a lens only from a PhysicalCamera, so the scene camera
   becomes one (a PerspectiveCamera subclass: nothing else changes). Its shader assumes metres (bokehSize · 1e-3 is the
   aperture); the scene is in cm, so the aperture in cm goes in × 1000. Set before every setScene (it reads the camera). */
function applyLens(){
  if(!(camera instanceof PhysicalCamera))Object.setPrototypeOf(camera,PhysicalCamera.prototype);
  const on=dofOn();
  Object.defineProperty(camera,'bokehSize',{value:on?apertureCm()*1000:0,writable:true,configurable:true});
  camera.focusDistance=on?Math.max(.01,focusDistance()-camera.near):10;  // its rays start on the near plane
  camera.apertureBlades=on?dof().blades:0;camera.apertureRotation=0;camera.anamorphicRatio=1;
}
function ensurePT(){
  if(pt)return pt;
  pt=new WebGLPathTracer(renderer);
  Object.assign(pt,{renderToCanvas:false,dynamicLowRes:false,minSamples:0,renderDelay:0,fadeDuration:0,bounces:4,filterGlossyFactor:.4});
  pt.tiles.set(1,1);  // one whole sample per call (the default 3x3 tiles need nine calls per sample)
  denoise=new DenoiseMaterial({blending:THREE.NoBlending,premultipliedAlpha:renderer.getContextAttributes().premultipliedAlpha});
  // the package's filter premultiplies the colour by alpha before tone mapping and sRGB encoding, and the browser then
  // divides the encoded result by alpha: every half-covered pixel (edges on a transparent background, the floor's rim)
  // came out dark and discoloured. Filter straight colour instead; three's premultiplied_alpha_fragment multiplies the
  // encoded colour by alpha at the end, which is what the canvas expects
  const fs=denoise.fragmentShader,patched=fs.replace('centrPx.rgb *= centrPx.a;','').replace('walkPx.rgb *= walkPx.a;','');
  if(patched===fs)console.warn('DenoiseMaterial: premultiply lines not found, half-covered pixels will come out dark');
  denoise.fragmentShader=patched;denoise.needsUpdate=true;
  // the package jitters camera rays with a tent filter one pixel in radius (two pixels wide): visibly softer than the
  // raster's one-pixel box, worst at small export sizes where screen text is only a few pixels tall. Use the same box.
  const ptm=pt._pathTracer.material,pfs=ptm.fragmentShader,
    // The point inside the pixel: sample n takes the same one in every pixel (the R2 sequence), as the raster's passes
    // do. A random one per pixel left the edges dotted at the ~20 samples of a 3840 px export (each edge pixel had
    // counted a different share of the device); shared, 20 samples are 20 even steps.
    sharp=pfs.replace('tentFilter( ruv.x ) * ssd.x, tentFilter( ruv.y ) * ssd.y','( ruv.x - 0.5 ) * ssd.x, ( ruv.y - 0.5 ) * ssd.y')
      .replace('vec2 ruv = rand2( 0 );','vec2 ruv = fract( vec2( 0.5 ) + float( seed ) * vec2( 0.7548776662, 0.5698402910 ) );');
  if(sharp===pfs)console.warn('PhysicalPathTracingMaterial: pixel filter line not found, photo exports stay softer');
  // depth of field: the package focuses on a sphere around the camera (the distance along each ray), so a device off the
  // image centre fell out of focus. A real lens (and the raster preview, accumulation.js) focuses on a plane.
  const plane=sharp.replace('vec3 focalPoint = ray.origin + normalize( ray.direction ) * physicalCamera.focusDistance;',
    'vec3 camFwd = normalize( ( cameraWorldMatrix * vec4( 0.0, 0.0, - 1.0, 0.0 ) ).xyz );\n'+
    'vec3 focalPoint = ray.origin + normalize( ray.direction ) * ( physicalCamera.focusDistance / max( 1e-4, dot( normalize( ray.direction ), camFwd ) ) );');
  if(plane===sharp)console.warn('PhysicalPathTracingMaterial: focus line not found, the depth of field focuses on a sphere');
  ptm.fragmentShader=plane;ptm.needsUpdate=true;
  // stableNoise (a fixed seed) was not fixed, and broke the stratification:
  // - the per-pixel blue-noise offsets come from Math.random once per page load: regenerate them from a seeded LCG
  // - the sampler's reset puts the strata in identity order without shuffling: of every four dimensions, two stayed in
  //   their first eighth for 64 samples (the calibration measured the floor with them, and the export that followed
  //   carried on from that order). Rebuild the sampler instead: a new one shuffles first, with the seeded random.
  const blue=ptm.stratifiedOffsetTexture,st=ptm.stratifiedTexture,rnd=Math.random;
  if(blue&&blue.update&&st&&st.generator)try{
    let seed=1;Math.random=()=>(seed=(Math.imul(seed,1103515245)+12345)>>>0)/4294967296;
    blue.update();
  }finally{Math.random=rnd;}
  // - the low-res tracer shares the material and is reset right after the main one, with its own stableNoise (false):
  //   the jitter inside the strata went back to Math.random. It follows the main one now.
  if(st&&st.generator){
    st.reset=function(){this.generator.seed=0;this.sampler=null;this.init();};
    const main=pt._pathTracer,low=pt._lowResPathTracer;
    if(low)Object.defineProperty(low,'stableNoise',{get:()=>main.stableNoise,set(){},configurable:true});
  }else console.warn('PhysicalPathTracingMaterial: sampler not found, photo exports are not repeatable');
  // - the package sorts meshes, materials, textures and lights by uuid, which is random per page load: with three
  //   lights the light list came out in a different order every run, so the same seed sampled other lights (the
  //   laptop's calibration scale landed on one of ~4 values). Its calls see uuids prefixed by the scene order.
  ['setScene','updateMaterials','updateLights'].forEach(k=>{const f=pt[k];pt[k]=function(...a){return orderedIds(k==='setScene'?a[0]:this.scene,()=>f.apply(this,a));};});
  return pt;
}
// Runs fn with every object, geometry, material, texture and texture source in the scene carrying a uuid that sorts
// in traversal order (index prefix) and stays unique (the original after it: the package's caches key on uuids, a
// rebuilt mesh must not look unchanged), then puts the originals back. Nested calls reuse the outer ones.
let idDepth=0;
function orderedIds(scene,fn){
  if(idDepth||!scene)return fn();
  const old=new Map(),tag=o=>{if(o&&!old.has(o)&&typeof o.uuid==='string'){old.set(o,o.uuid);o.uuid=String(old.size).padStart(6,'0')+'-'+o.uuid;}};
  scene.traverse(o=>{tag(o);if(!o.isMesh)return;tag(o.geometry);
    (Array.isArray(o.material)?o.material:[o.material]).forEach(m=>{if(!m)return;tag(m);
      for(const k in m){const t=m[k];if(t&&t.isTexture){tag(t);tag(t.source);}}});});
  idDepth++;
  try{return fn();}
  finally{idDepth--;old.forEach((u,o)=>{o.uuid=u;});}
}
/* Prepares the live scene for path tracing; returns the function that undoes it. The function also carries refresh():
   a video in photo quality keeps one set-up for all its frames (startSession) and refreshes it per frame, since a
   frame's applyTransform shows the floor, wall and contact shadows again and moves things: refresh hides them again,
   swaps the materials of any mesh that came up since (cached per source material, so the path tracer sees the same
   materials), moves the floor disc and rebuilds the lights. With the meshes and their materials unchanged the package
   refits its BVH instead of building it again (a laptop: ≈ 1,5 s a frame less). Every change is recorded once. */
function setupStudio(env){
  const undo=[],added=new Set(),done=new Map();
  const set=(o,k,v)=>{let ks=done.get(o);if(!ks){ks=new Set();done.set(o,ks);}if(!ks.has(k)){ks.add(k);undo.push([o,k,o[k]]);}o[k]=v;};
  const glows=new Map(),coatless=new Map();
  const extra=new THREE.Group();scene.add(extra);
  let lights=[],floor=null,fmat=null,falbedo=null,fglow=null,R0=0;
  function refresh(){
    extra.visible=true;
    const R=view.fitRadius;
    set(lightRoot,'visible',false);set(hemi,'visible',false);set(ground,'visible',false);set(wall,'visible',false);set(reflectionPlane,'visible',false);
    overlays.forEach(o=>set(o,'visible',false));
    RT.forEach(o=>{
      o.holder.traverse(x=>{if(x.userData.ao||x===o.glare||(x.material&&x.material.userData.glare))set(x,'visible',false);});  // every glare layer (the foldable's cover has its own)
      // an imported model's screen only where one is marked (o.screen); its other materials are the file's
      if(!o.model||o.screen)[[o.screen,o.custom?o.mats.custom:o.mats.screen],...(o.mats.chrome.map?[[null,o.mats.chrome]]:[])].forEach(([meshArg,src])=>{
        const key=src.uuid+'|'+(o.custom?1:0);let glow=glows.get(key);
        if(!glow){glow=new THREE.MeshPhysicalMaterial({color:0x000000,emissive:0xffffff,emissiveMap:src.map,emissiveIntensity:SCREEN_GLOW,
          roughness:.06,specularIntensity:0,map:o.custom?src.map:null,transparent:!!o.custom,alphaTest:o.custom?.01:0,side:src.side});glows.set(key,glow);added.add(glow);}
        const targets=meshArg?[meshArg]:[];if(!meshArg)o.holder.traverse(x=>{if(x.material===src)targets.push(x);});
        targets.forEach(m=>set(m,'material',glow));
      });
      // clearcoat renders black in this path tracer: use a coat-less copy whose roughness leans toward the coat's
      o.holder.traverse(x=>{const m=x.material;if(!x.isMesh||!m||!(m.clearcoat>0)||added.has(m))return;
        if(!coatless.has(m)){const c=m.clone();c.clearcoat=0;c.roughness=m.roughness+(m.clearcoatRoughness-m.roughness)*Math.min(1,m.clearcoat)*.5;coatless.set(m,c);added.add(c);}
        set(x,'material',coatless.get(m));});
    });
    // the render is always transparent and composited over the chosen background (image backgrounds and 2D items
    // behind the devices show through); the floor disc only comes with a solid / gradient colour it can be painted in
    // a transparent background gets the disc too, calibrated to a neutral grey (CATCH_GREY): afterwards the floor's
    // pixels become the shadow colour with alpha = how much darker than that grey they came out (shadowToAlpha)
    const clearBg=state.bg==='transparent';
    const floorOn=floorShown()&&(state.bg==='solid'||state.bg==='gradient'||clearBg)&&!state.items.some(i=>!i.front);
    set(scene,'environment',env);set(scene,'environmentIntensity',ENV_SCALE*(.25+.75*state.ambient));
    set(scene,'background',null);
    if(floorOn){
      if(!floor){
        // a shadow catcher in the background colour: white and glow-less until calibrateFloor measures it (after the
        // path tracer has the scene; both maps exist from the start so the texture set does not change). Lambertian
        // only: a dielectric's grazing-angle sheen would brighten a dark floor with the environment
        const tex=fill=>{const c=mkCanvas(FLOOR_N,FLOOR_N),g=c.getContext('2d');g.fillStyle=fill;g.fillRect(0,0,FLOOR_N,FLOOR_N);return new THREE.CanvasTexture(c);};  // linear values (the tracer stores textures as 8-bit linear)
        falbedo=tex('#fff');fglow=tex('#000');
        fmat=new THREE.MeshPhysicalMaterial({roughness:1,metalness:0,specularIntensity:0,side:THREE.DoubleSide,map:falbedo,emissive:0,emissiveMap:fglow,transparent:true,alphaMap:floorRimMap()});
        R0=R;floor=new THREE.Mesh(new THREE.PlaneGeometry(R*FLOOR_FADE*2,R*FLOOR_FADE*2),fmat);floor.rotation.x=-Math.PI/2;extra.add(floor);[fmat,floor.geometry,falbedo,fglow].forEach(a=>added.add(a));
      }
      floor.visible=true;floor.position.set(pivot.position.x,ground.position.y,0);floor.scale.setScalar(R/R0);
      // the background as painted behind the render, small, to sample where each floor point lands on screen
      const bw=BG_N,bh=Math.max(1,Math.round(BG_N/view.aspect)),bc=mkCanvas(bw,bh),bgc=bc.getContext('2d');
      if(clearBg||state.bg==='solid'){bgc.fillStyle=clearBg?CATCH_GREY:state.solid;bgc.fillRect(0,0,bw,bh);}else paintGradient(bgc,bw,bh,state);
      floorCal={mesh:floor,mat:fmat,albedo:falbedo,glow:fglow,disc:R*FLOOR_FADE,bgPx:bgc.getImageData(0,0,bw,bh).data,bw,bh,le:envUp(env)*scene.environmentIntensity,clear:clearBg};
    }else{if(floor)floor.visible=false;floorCal=null;}
    lights.forEach(l=>extra.remove(l));lights=studioLights();lights.forEach(l=>extra.add(l));
  }
  refresh();
  // suspend: the live scene as it was, until the next refresh (a session's raster passes between its frames)
  const restore=()=>{extra.visible=false;for(let i=undo.length-1;i>=0;i--){const [o,k,v]=undo[i];o[k]=v;}};
  const undoAll=()=>{floorCal=null;scene.remove(extra);restore();added.forEach(a=>a.dispose&&a.dispose());};
  undoAll.refresh=refresh;undoAll.suspend=restore;
  return undoAll;
}
/* Floor calibration, once the path tracer has the scene (setScene). The floor is a shadow catcher: an albedo map
   plus a self-glow map that together show the background wherever nothing blocks the light, and darken where the
   devices do.
   - lightsAt(p): what a white, unoccluded floor shows at p from the studio lights (sun: I sin(el); area light:
     I d^2 cosF cosL / r^2, with I the state intensity; checked against the tracer), plus le, the environment's share;
   - a tiny pass (CAL_PX, CAL_SAMPLES) with a white, glow-less floor measures what the tracer really puts there. Its
     noise is shared by every pixel (the stratified samples are, and the studio lights are large and close), so blurring
     or a robust estimator cannot remove it: at 24 random samples the scale swung ±25% run to run (floor and, through
     its glow, the devices ±5-10 levels). It runs with a fixed seed (stableNoise) and 64 samples, in batches of
     CAL_BATCH per task (~0.5 s phone, ~0.8 s laptop): fewer stable samples are repeatable but land far from the
     converged value (24: phone 0.71 vs 0.56). Per
     visible floor pixel inside the solid zone (box-blurred against the noise) the measured lights' share over the
     model's gives a ratio, and the 80th percentile of the ratios (lit floor, not the shadows) is the model's scale k
     (light shapes, bounce light, env occlusion). A least-squares fit of env share + light scale matched worse;
   - albedo s = shadowOpacity / (k L_ref), so that full shadow = colour (1 - shadowOpacity). Per map texel, with the
     floor point's background colour c = preTone(background where it lands on screen) and its weight w (floorWeight):
     albedo = c s w, glow = c (1 - s w (le + k lightsAt(p))); w fades the shadows out and the glow into the plain
     background towards the rim. preTone gives the radiance that Neutral tone mapping turns into the background colour
     (the background itself is painted untouched). The tracer keeps textures as 8-bit linear, too coarse for dark
     colours, so the maps hold ratios to the brightest colour c0 (per channel, in material.color / emissive) instead.
     The floor still comes out 2-5% darker than the background far from the device (the model's falloff), a soft
     vignette rather than an edge.
   Only the materials are updated afterwards (no BVH rebuild). Async: the first sample after setScene compiles the
   shader (renderSample is a no-op while pt.isCompiling); bails out if the set-up was undone meanwhile. */
const CAL_PX=64,CAL_SAMPLES=64,CAL_BATCH=4,CAL_BLUR=2,FLOOR_N=256,BG_N=96,PRE_MAX=1.5;  // PRE_MAX: the floor's radiance cap (its glow is real light that bounces onto the devices)
function lightModel(){
  const R=view.fitRadius,c=new V3(pivot.position.x,pivot.position.y,0);
  return state.lights.filter(L=>L.intensity>0).map(L=>{const az=L.az*D2R,el=L.el*D2R,d=R*L.dist;
    const pos=new V3(c.x+d*Math.cos(el)*Math.sin(az),c.y+d*Math.sin(el),c.z+d*Math.cos(el)*Math.cos(az));
    return {sun:L.mod==='sun',I:L.intensity,el,d,pos,n:c.clone().sub(pos).normalize()};});
}
const _v=new V3();
function lightsAt(lights,p){
  let t=0;
  for(const l of lights){
    if(l.sun){t+=l.I*Math.sin(l.el);continue;}
    _v.copy(p).sub(l.pos);const r2=_v.lengthSq(),r=Math.sqrt(r2);if(r<1e-6)continue;
    const cosF=-_v.y/r,cosL=_v.dot(l.n)/r;if(cosF>0&&cosL>0)t+=l.I*l.d*l.d*cosF*cosL/r2;
  }
  return t;
}
// the radiance that the tone curve (tone.js) maps to colour bg
function preTone(bg){
  const ex=renderer.toneMappingExposure,c=bg.clone().multiplyScalar(1/ex);
  if(Math.max(bg.r,bg.g,bg.b)<KNEE)return c;
  // above the knee (highlight roll-off, desaturation): fixed-point iteration on the residual. The curve never reaches 1,
  // and a floor glowing far above the lights would light the devices from below: capped at PRE_MAX, and the export
  // scales the floor pixels by what is missing (fixFloor)
  for(let i=0;i<40;i++){const o=neutral(c,ex);c.r+=bg.r-o[0];c.g+=bg.g-o[1];c.b+=bg.b-o[2];}
  const mx=Math.max(c.r,c.g,c.b);if(mx>PRE_MAX)c.multiplyScalar(PRE_MAX/mx);
  return c;
}
/* Export only: multiplies the floor's pixels by background / neutral(preTone(background)) per channel, the little that
   the tone-mapped floor falls short of the painted background (near-white backgrounds, PRE_MAX). The floor's pixels
   come from a full-size raster mask taken while the set-up is still applied (fixFloorMask); the ratio is smooth
   (sampled from the small background canvas), so it leaves the gradient and the shadows alone. */
/* The floor's pixels with how much of each the floor covers (0-255: the disc's fading rim is part background). The
   correction below is weighted by it: on a near-white background its ratio (up to 1.2) applied in full to the rim
   brightened the background behind it, a thin light line where the disc's far edge meets the horizon. */
function fixFloorMask(){
  if(!floorCal)return null;
  const fc=floorCal,W=renderer.domElement.width,H=renderer.domElement.height;
  return {mask:floorMask(fc.mesh,W,H,'cover'),bgPx:fc.bgPx,bw:fc.bw,bh:fc.bh,W,H,clear:fc.clear};
}
function fixFloor(c,fx){
  const {mask,bgPx,bw,bh,W,H}=fx,g=c.getContext('2d'),img=g.getImageData(0,0,W,H),a=img.data,ratios=new Map(),bg=new THREE.Color(),ex=renderer.toneMappingExposure;
  for(let y=0;y<H;y++)for(let x=0;x<W;x++){
    const cov=mask[(H-1-y)*W+x];if(!cov)continue;  // the mask's rows are bottom-up
    const bi=(Math.min(bh-1,Math.floor(y/H*bh))*bw+Math.min(bw-1,Math.floor(x/W*bw)))*4,key=bgPx[bi]<<16|bgPx[bi+1]<<8|bgPx[bi+2];
    let r=ratios.get(key);
    if(!r){bg.setRGB(S2L[bgPx[bi]],S2L[bgPx[bi+1]],S2L[bgPx[bi+2]]);const o=neutral(preTone(bg),ex);r=[bg.r/Math.max(1e-4,o[0]),bg.g/Math.max(1e-4,o[1]),bg.b/Math.max(1e-4,o[2])].map(v=>Math.min(1.2,Math.max(1,v)));ratios.set(key,r);}
    const i=(y*W+x)*4,f=cov/255;for(let k=0;k<3;k++){const v=S2L[a[i+k]]*(1+(r[k]-1)*f);a[i+k]=L2S8[v>=1?4095:Math.round(v*4095)];}
  }
  g.putImageData(img,0,0);
}
/* Transparent background: the floor was a grey catcher (CATCH_GREY). It becomes the shadow colour with alpha = 1 - its
   brightness over the grey's (linear), times the alpha it had (the disc's fading rim). A pixel on a device's edge is a
   mix of the two: with cov (how much of it the devices cover, deviceCoverage) the floor's share is taken out again and
   replaced by the shadow, otherwise its grey stayed on every edge as a light fringe. The shadow behind an edge comes from
   the floor around it (spread), and what is left of the device's colour stays within the colours of the full device
   pixels next to it, so an error in the coverage cannot tint the edge. */
const CATCH_GREY='#bcbcbc',COV_FULL=250,COV_NONE=3;
// fills the gaps of field v (known where w = 1) from around them: weighted halving down to one pixel, then back up
function spread(v,w,W,H){
  const levels=[[v,w,W,H]];
  while(levels.at(-1)[2]>1||levels.at(-1)[3]>1){
    const [pv,pw,w0,h0]=levels.at(-1),w1=Math.ceil(w0/2),h1=Math.ceil(h0/2),nv=new Float32Array(w1*h1),nw=new Float32Array(w1*h1);
    for(let y=0;y<h0;y++)for(let x=0;x<w0;x++){const i=y*w0+x;if(!pw[i])continue;const j=(y>>1)*w1+(x>>1);nv[j]+=pv[i]*pw[i];nw[j]+=pw[i];}
    for(let j=0;j<nv.length;j++)if(nw[j]){nv[j]/=nw[j];nw[j]=Math.min(1,nw[j]);}
    levels.push([nv,nw,w1,h1]);
  }
  for(let l=levels.length-2;l>=0;l--){const [pv,pw,w0,h0]=levels[l],[nv,,w1]=levels[l+1];
    for(let y=0;y<h0;y++)for(let x=0;x<w0;x++){const i=y*w0+x;if(!pw[i])pv[i]=nv[(y>>1)*w1+(x>>1)];}}
  return v;
}
function shadowToAlpha(c,cov){
  const W=c.width,H=c.height,n=W*H,g=c.getContext('2d'),img=g.getImageData(0,0,W,H),a=img.data,ref=S2L[0xbc];
  const hx=/^#?([0-9a-f]{6})$/i.exec(state.shadowColor||'')?.[1]||'000000',sc=[0,2,4].map(i=>parseInt(hx.slice(i,i+2),16)),sl=sc.map(v=>S2L[v]);  // the CSS colour as given (sRGB bytes), and linear
  const s=new Float32Array(n),w=new Float32Array(n);
  for(let i=0;i<n;i++){if(cov[i]>COV_NONE||!a[i*4+3])continue;s[i]=Math.max(0,Math.min(1,1-(S2L[a[i*4]]+S2L[a[i*4+1]]+S2L[a[i*4+2]])/3/ref));w[i]=1;}
  spread(s,w,W,H);
  const src=a.slice(),to8=v=>L2S8[v<=0?0:v>=1?4095:Math.round(v*4095)];
  for(let i=0;i<n;i++){
    const j=i*4,A=src[j+3]/255;if(cov[i]>=COV_FULL||!A)continue;
    if(cov[i]<=COV_NONE){a[j]=sc[0];a[j+1]=sc[1];a[j+2]=sc[2];a[j+3]=Math.round(src[j+3]*s[i]);continue;}
    const d=Math.min(A,cov[i]/255),f=A-d,fs=f*s[i],out=d+fs,x0=i%W,y0=(i-x0)/W;  // the device's share, the floor's, the shadow's
    const lo=[1,1,1],hi=[0,0,0];let near=false;
    const take=q=>{near=true;for(let k=0;k<3;k++){const v=S2L[src[q*4+k]];if(v<lo[k])lo[k]=v;if(v>hi[k])hi[k]=v;}};
    for(let r=1;r<=3&&!near;r++)for(let y=Math.max(0,y0-r);y<=Math.min(H-1,y0+r);y++)for(let x=Math.max(0,x0-r);x<=Math.min(W-1,x0+r);x++){
      const q=y*W+x;if(cov[q]>=COV_FULL)take(q);}
    // an out-of-focus edge is wider: the nearest full pixels in sixteen directions
    if(!near)for(let r=4;r<W/8&&!near;r=Math.ceil(r*1.25))for(let t=0;t<16;t++){const x=x0+Math.round(r*Math.cos(t*Math.PI/8)),y=y0+Math.round(r*Math.sin(t*Math.PI/8));
      if(x>=0&&y>=0&&x<W&&y<H&&cov[y*W+x]>=COV_FULL)take(y*W+x);}
    for(let k=0;k<3;k++){let v=(S2L[src[j+k]]*A-f*ref*(1-s[i]))/d;if(near)v=Math.min(hi[k],Math.max(lo[k],v));a[j+k]=to8((Math.max(0,v)*d+sl[k]*fs)/out);}
    a[j+3]=Math.round(out*255);
  }
  g.putImageData(img,0,0);
}
const p80=a=>{const b=a.slice().sort((x,y)=>x-y);return b[Math.floor(b.length*.8)];};
// artboard position (0..1) of a world point: through the camera, undoing the live view's crop (view offset)
function boardUv(p,out){
  p.project(camera);let u=(p.x+1)/2,v=(1-p.y)/2;const cv=camera.view;
  if(cv&&cv.enabled){u=(cv.offsetX+u*cv.width)/cv.fullWidth;v=(cv.offsetY+v*cv.height)/cv.fullHeight;}
  out[0]=Math.min(1,Math.max(0,u));out[1]=Math.min(1,Math.max(0,v));return out;
}
/* cal (optional): {k, Lref} measured before, for a video in photo quality whose lighting did not change since (the
   measurement is 64 samples; the maps follow the camera and the background every frame either way). Returns {k, Lref}. */
async function calibrateFloor(cal){
  const fc=floorCal;if(!fc)return null;
  const {mesh,mat,albedo,glow,disc,bgPx,bw,bh,le}=fc,lights=lightModel(),gy=mesh.position.y,q=new V3();
  let k,Lref;
  if(cal){({k,Lref}=cal);}
  else{
  const W=renderer.domElement.width,H=renderer.domElement.height,scale=pt.renderScale,tiles=pt.tiles.clone();
  pt.renderScale=Math.min(1,CAL_PX/Math.max(W,H));pt.tiles.set(1,1);
  mat.color.setScalar(1);mat.emissive.setScalar(0);pt.updateMaterials();
  pt.stableNoise=true;pt.reset();  // fixed seed: the same scene always measures the same
  try{
    for(let i=0;pt.samples<CAL_SAMPLES&&i<200;i++){for(let b=0;b<CAL_BATCH&&pt.samples<CAL_SAMPLES;b++)pt.renderSample();await new Promise(r=>setTimeout(r,0));if(floorCal!==fc)return null;}
  }finally{pt.stableNoise=false;}
  const w=pt.target.width,h=pt.target.height,px=new Float32Array(w*h*4);renderer.readRenderTargetPixels(pt.target,0,0,w,h,px);
  const mask=floorMask(mesh,w,h),lum=new Float32Array(w*h),meas=[],mod=[],cam=camera.position;
  for(let i=0;i<w*h;i++)lum[i]=.2126*px[i*4]+.7152*px[i*4+1]+.0722*px[i*4+2];
  for(let y=0;y<h;y++)for(let x=0;x<w;x++){
    if(!mask[y*w+x])continue;
    // the floor point under this pixel (rows are bottom-up), for the model
    q.set((x+.5)/w*2-1,(y+.5)/h*2-1,.5).unproject(camera).sub(cam);const t=(gy-cam.y)/q.y;if(!(t>0))continue;
    mod.push(lightsAt(lights,q.multiplyScalar(t).add(cam)));
    let s=0,n=0;
    for(let j=Math.max(0,y-CAL_BLUR);j<=Math.min(h-1,y+CAL_BLUR);j++)for(let i=Math.max(0,x-CAL_BLUR);i<=Math.min(w-1,x+CAL_BLUR);i++)if(mask[j*w+i]){s+=lum[j*w+i];n++;}
    meas.push(s/n);
  }
  const ratios=meas.map((m,i)=>Math.max(0,m-le)/mod[i]).filter((r,i)=>mod[i]>1e-4);
  k=ratios.length>=16?p80(ratios):1;Lref=k*(mod.length?p80(mod):0);  // too little floor in view: trust the model
  pt.renderScale=scale;pt.tiles.copy(tiles);
  }
  const O=state.shadowOpacity,s=Math.min(1,O/Math.max(1e-3,Lref),1/Math.max(1e-3,Lref+le));
  if(window.__ptDebug)console.log('floor: scale',k.toFixed(3),'lights',Lref.toFixed(3),'env',le.toFixed(3),cal?'(önceki ölçüm)':'','albedo',s.toFixed(3));
  // the maps over the disc (canvas row 0 = far side, z = -disc): first the target colour c and the factors per
  // texel (preTone cached per background colour), then bytes as ratios to the brightest colour c0
  const N=FLOOR_N,col=new Float32Array(N*N*3),fa=new Float32Array(N*N),fg=new Float32Array(N*N),c0=[0,0,0];
  const tones=new Map(),bg=new THREE.Color(),uv=[0,0];
  for(let py=0;py<N;py++)for(let qx=0;qx<N;qx++){
    const fx=((qx+.5)/N-.5)*2,fz=((py+.5)/N-.5)*2,wt=floorWeight(Math.hypot(fx,fz)),i=py*N+qx;
    q.set(mesh.position.x+fx*disc,gy,fz*disc);const L=le+k*lightsAt(lights,q);
    boardUv(q.set(mesh.position.x+fx*disc,gy,fz*disc),uv);
    const bi=(Math.min(bh-1,Math.floor(uv[1]*bh))*bw+Math.min(bw-1,Math.floor(uv[0]*bw)))*4,key=bgPx[bi]<<16|bgPx[bi+1]<<8|bgPx[bi+2];
    let c=tones.get(key);if(!c){c=preTone(bg.setRGB(S2L[bgPx[bi]],S2L[bgPx[bi+1]],S2L[bgPx[bi+2]]));tones.set(key,c);}
    col[i*3]=c.r;col[i*3+1]=c.g;col[i*3+2]=c.b;c0[0]=Math.max(c0[0],c.r);c0[1]=Math.max(c0[1],c.g);c0[2]=Math.max(c0[2],c.b);
    fa[i]=s*wt;fg[i]=Math.max(0,1-s*wt*L);
  }
  const ga=albedo.image.getContext('2d'),gg=glow.image.getContext('2d'),ia=ga.createImageData(N,N),ig=gg.createImageData(N,N),da=ia.data,dg=ig.data;
  for(let i=0;i<N*N;i++)for(let ch=0;ch<3;ch++){const r=c0[ch]>0?col[i*3+ch]/c0[ch]:0;da[i*4+ch]=Math.round(255*r*fa[i]);dg[i*4+ch]=Math.round(255*r*fg[i]);da[i*4+3]=dg[i*4+3]=255;}
  ga.putImageData(ia,0,0);gg.putImageData(ig,0,0);albedo.needsUpdate=true;glow.needsUpdate=true;
  mat.color.setRGB(c0[0],c0[1],c0[2]);mat.emissive.setRGB(c0[0],c0[1],c0[2]);pt.updateMaterials();
  pt.reset();
  return {k,Lref};
}
// mode: (none) the solid zone, 1 / 0; 'whole' the disc, 1 / 0; 'cover' the disc with its fading rim as 0-255
function floorMask(mesh,w,h,mode){
  const rt=new THREE.WebGLRenderTarget(w,h),buf=new Uint8Array(w*h*4),out=new Uint8Array(w*h),cover=mode==='cover';
  const target=renderer.getRenderTarget(),cc=renderer.getClearColor(new THREE.Color()),ca=renderer.getClearAlpha(),bg=scene.background,m0=mesh.material;
  const white=new THREE.MeshBasicMaterial({map:mode?null:floorWeightMap(),alphaMap:cover?m0.alphaMap:null,transparent:cover,side:THREE.DoubleSide}),black=new THREE.MeshBasicMaterial({color:0});
  try{
    scene.background=null;renderer.setRenderTarget(rt);
    mesh.material=white;mesh.layers.set(1);camera.layers.set(1);renderer.setClearColor(0,1);renderer.clear();renderer.render(scene,camera);
    renderer.readRenderTargetPixels(rt,0,0,w,h,buf);for(let i=0;i<w*h;i++)out[i]=cover?buf[i*4]:buf[i*4]>230?1:0;
    mesh.layers.set(0);camera.layers.set(0);mesh.visible=false;scene.overrideMaterial=black;renderer.setClearColor(0xffffff,1);renderer.clear();renderer.render(scene,camera);
    renderer.readRenderTargetPixels(rt,0,0,w,h,buf);for(let i=0;i<w*h;i++)if(buf[i*4]<128)out[i]=0;
  }finally{
    mesh.visible=true;mesh.material=m0;mesh.layers.set(0);camera.layers.set(0);scene.overrideMaterial=null;scene.background=bg;
    renderer.setRenderTarget(target);renderer.setClearColor(cc,ca);rt.dispose();white.dispose();black.dispose();
  }
  return out;
}
// edge-preserving denoise, tone mapping and sRGB on the way to the canvas
const quad=new THREE.Mesh(new THREE.PlaneGeometry(2,2)),qs=new THREE.Scene(),qc=new THREE.OrthographicCamera(-1,1,1,-1,0,1);
quad.frustumCulled=false;qs.add(quad);
// test / tuning hook: denoise strength (sigma, kSigma, threshold)
const setDenoise=o=>{ensurePT();Object.keys(o).forEach(k=>{denoise.uniforms[k].value=o[k];});};
// denoise strength follows the sample count: strong while noisy, lighter as the image converges (keeps text sharp)
// a tiny threshold = practically no filtering (exports, where OIDN runs afterwards)
function present(threshold){
  denoise.uniforms.threshold.value=threshold!==undefined?threshold:Math.max(.08,.5/Math.sqrt(Math.max(1,pt.samples)));
  denoise.map=pt.target.texture;denoise.transparent=scene.background===null;quad.material=denoise;
  renderer.setRenderTarget(null);renderer.setClearColor(0x000000,0);renderer.clear();renderer.render(qs,qc);
}

/* Export: path traces at the canvas' current size until `samples` or `budgetMs`, then removes the remaining noise with
   Intel Open Image Denoise (the "denoiser" package, weights self-hosted in public/oidn), keeping the alpha channel.
   OIDN also gets noise-free albedo and normal passes of the same view (renderAux): with them it keeps texture detail
   (key legends, screen text) instead of smoothing it as noise. Without them (aux failed) it denoises colour only.
   backdrop (optional, a canvas of the same size): what the export paints behind the devices (background, 2D items
   behind). The render is laid over it before OIDN, so the denoiser sees the final picture: the alpha channel is
   never denoised, and coverage noise (out-of-focus edges with depth of field: a pixel's samples are part device, part
   background) stayed as grain on the backdrop. Where nothing is hit, the albedo guide holds the backdrop's colour.
   Returns a 2D canvas with the final image. onProgress(0..1): sampling up to .9, denoising the rest. */
/* A video in photo quality (export/video.js): one studio set-up for all frames. startSession() before the first,
   renderPathTraced(…, {session}) per frame (the set-up is refreshed, the package refits its BVH while the meshes stay
   the same; the floor's calibration is measured again only when the lighting changes: lights, ambient, shadow
   opacity, background), session.end() after the last (puts the scene back). */
function startSession(){return {undo:null,cal:null,calKey:null,end(){if(this.undo){this.undo();this.undo=null;}this.cal=null;req();}};}
const calKeyOf=()=>JSON.stringify([state.lights.map(L=>[L.mod,L.type,L.az,L.el,L.dist,L.size,L.intensity,L.color,L.angle,L.penumbra]),state.ambient,state.shadowOpacity,state.bg,state.solid,state.bg1,state.bg2,state.worldLights,view.fitRadius]);
async function renderPathTraced(samples,onProgress,budgetMs=60000,backdrop=null,opts={}){
  stopPreview();
  const tune=window.__ptTune||{};if(tune.samples)samples=tune.samples;if(tune.budget)budgetMs=tune.budget;  // test hook (harness PT_TUNE)
  const ses=opts.session||null,env=await loadHdri().catch(()=>null)||gradientEnv(),t0=performance.now();
  let undoStudio;
  if(ses){if(!ses.undo)ses.undo=setupStudio(env);else ses.undo.refresh();undoStudio=()=>{};}
  else undoStudio=setupStudio(env);
  // a moment of the motion blur moves the scene through applyTransform, which shows the floor, wall and contact shadows again
  const restudio=(ses?ses.undo:undoStudio).refresh;
  let raw,aux=null,fix=null;const gl=renderer.getContext(),fences=[];
  try{
    const ts=performance.now();ensurePT();pt.renderScale=1;{const s=textureSizeFor(scene);pt.textureSize.set(s,s);}applyLens();pt.setScene(scene,camera);const tsc=performance.now();
    if(ses){const key=calKeyOf(),cal=await calibrateFloor(ses.calKey===key&&!window.__ptNoCalCache?ses.cal:null);ses.cal=cal;ses.calKey=cal?key:null;}else await calibrateFloor();
    if(window.__ptDebug)console.info('Hazırlık: stüdyo '+Math.round(ts-t0)+' ms, sahne '+Math.round(tsc-ts)+' ms, kalibrasyon '+Math.round(performance.now()-tsc)+' ms');
    // one call per tile of about TRACE_TILE_PX pixels: the page keeps repainting at export sizes (a whole 3840 px
    // sample would block the tab for seconds); pt.samples advances by a fraction per tile
    const n=Math.max(1,Math.ceil(Math.sqrt(renderer.domElement.width*renderer.domElement.height/TRACE_TILE_PX)));pt.tiles.set(n,n);
    // fixed seed: the tracer hands every pixel the same samples, so the error of ~24 of them is shared by the whole
    // image (a brightness shift of a few levels from run to run, not grain OIDN could remove). Spreading it per pixel
    // cost speed and left blotches at this sample count; frozen, the same scene always renders the same.
    // whole samples only: stopping mid-sample would leave some tiles one sample ahead of the others
    const t1=performance.now(),whole=()=>Math.abs(pt.samples-Math.round(pt.samples))<1e-6;
    const trace=async(want,budget)=>{
      while(!whole()||pt.samples<want&&(pt.samples<Math.min(8,want)||performance.now()-t0<budget)){
        pt.renderSample();
        // at most TRACE_QUEUE tiles in flight: the GPU queue stays short (no context loss, the system stays responsive),
        // and the next tile is already queued when one finishes. A one-pixel read after every tile used to drain the
        // queue: the GPU idled between tiles (5-10% of the time). Fences are polled: a wait blocks nothing.
        fences.push(gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE,0));gl.flush();
        while(fences.length>TRACE_QUEUE){
          if(gl.clientWaitSync(fences[0],0,0)===gl.TIMEOUT_EXPIRED){await new Promise(r=>setTimeout(r,1));continue;}
          gl.deleteSync(fences.shift());
        }
        if(onProgress)onProgress(.9*Math.min(1,Math.max((done+pt.samples)/samples,(performance.now()-t0)/budgetMs)));
        await new Promise(r=>setTimeout(r,0));
      }
    };
    let done=0;
    /* motion blur (a video in photo quality, opts.subframes = {n, at(j)}): the samples are split over n moments of the
       shutter; at(j) puts the scene at moment j, the package refits its BVH, each moment gets its own seed (the same
       one would repeat its noise), and the moments' pictures are averaged (by coverage: a transparent background stays
       right). The guides and the floor mask come from the middle moment. */
    const subs=opts.subframes&&opts.subframes.n>1?opts.subframes:null;
    if(!subs){
      pt.stableNoise=true;pt.reset();
      await trace(samples,budgetMs);done=pt.samples;
      present(1e-3);  // practically unfiltered (0 would divide by zero in the filter)
      raw=copyCanvas(renderer.domElement);
    }else{
      const K=subs.n,per=Math.max(1,Math.round(samples/K)),W=renderer.domElement.width,H=renderer.domElement.height,sum=new Float32Array(W*H*4);
      for(let j=0;j<K;j++){
        if(j){subs.at(j);restudio();applyLens();pt.setScene(scene,camera);}
        pt.stableNoise=true;pt.reset();
        const ptm=pt._pathTracer.material,st=ptm.stratifiedTexture;ptm.seed=j*per;if(st&&st.generator){st.generator.seed=j*7919+1;st.sampler=null;st.init();}
        await trace(per,budgetMs*(j+1)/K);done+=pt.samples;
        present(1e-3);
        const d=copyCanvas(renderer.domElement).getContext('2d').getImageData(0,0,W,H).data;
        for(let i=0;i<d.length;i+=4){const a=d[i+3];sum[i]+=d[i]*a;sum[i+1]+=d[i+1]*a;sum[i+2]+=d[i+2]*a;sum[i+3]+=a;}
      }
      raw=mkCanvas(W,H);const g=raw.getContext('2d'),img=g.createImageData(W,H),o=img.data;
      for(let i=0;i<o.length;i+=4){const a=sum[i+3];if(a>0){o[i]=sum[i]/a;o[i+1]=sum[i+1]/a;o[i+2]=sum[i+2]/a;}o[i+3]=Math.round(a/K);}
      g.putImageData(img,0,0);
      subs.at(Math.floor(K/2));restudio();  // the guides and the floor mask: the middle moment
      if(window.__ptDebug)console.info('Hareket bulanıklığı: '+K+' an × '+per+' örnek');
    }
    console.info(`Yol izleme ${Math.floor(done)} örnek, ${Math.round((performance.now()-t1)/Math.max(1,done))} ms/örnek (${n}×${n} karo; hazırlık ${Math.round(t1-t0)} ms)`);
    if(floorShown())fix=fixFloorMask();
    if(!window.__noOidn&&!window.__noAux)try{const ta=performance.now();aux=renderAux(raw.width,raw.height);console.info('Yardımcı geçişler '+Math.round(performance.now()-ta)+' ms');}
      catch(e){console.warn('Albedo/normal geçişleri alınamadı, yalnızca renkle gürültü giderme:',e);}
  }finally{pt.stableNoise=false;fences.forEach(f=>gl.deleteSync(f));undoStudio();req();}
  if(backdrop)raw=overBackdrop(raw,backdrop,aux);
  if(window.__ptKeep)window.__ptLast={raw:copyCanvas(raw),aux};  // test hook: compare denoiser variants on the same samples
  const tn=performance.now();
  if(!window.__noOidn)try{await denoiseCanvas(raw,aux,p=>{if(onProgress)onProgress(.9+.1*p);});console.info('OIDN '+Math.round(performance.now()-tn)+' ms, '+Math.floor(pt.samples)+' örnek'+(aux?', albedo + normal':''));}
    catch(e){console.warn('OIDN kullanılamadı, basit gürültü giderme ile devam:',e);}
  if(fix)fixFloor(raw,fix);
  // the glossy floor: its reflection (raster, behind the devices' depth) laid over the finished picture
  if(ses)ses.undo.suspend();  // the raster passes below see the live scene (refresh sets the studio up again)
  if(fix&&fix.clear)shadowToAlpha(raw,deviceCoverage(raw.width,raw.height,opts.subframes));
  screensOver(raw,opts.subframes);
  const refl=reflectionLayer(raw.width,raw.height);if(refl)raw.getContext('2d').drawImage(refl,0,0);
  if(onProgress)onProgress(1);
  return raw;
}
/* The screens as the rasteriser draws them (screenshot, status bar, highlights on the cover glass: the same as in a fast
   export), laid over the finished picture where a screen covers the whole pixel. The tracer only had their light: its
   own pixels of them went through tone mapping and 8-bit linear textures and were as sharp as its ~20 samples (white
   came out 236, text jagged at 3840 px). Everything else is drawn as empty pixels with depth, so what stands in front of a screen stays traced; the edges and what is partly covered (depth of field) keep the traced pixel, blended in from EDGE. */
const EDGE=.9,SCREEN_SAMPLES=32;
/* How much of each pixel the devices cover (0-255, rows top down), by the rasteriser with the picture's own antialiasing,
   depth of field and motion blur. A custom frame keeps its material (its PNG has holes). */
function deviceCoverage(W,H,subs){
  const solid=new Map(),undo=[],set=(o,k,v)=>{undo.push([o,k,o[k]]);o[k]=v;};
  const restore=()=>{for(let i=undo.length-1;i>=0;i--){const [o,k,v]=undo[i];o[k]=v;}undo.length=0;};
  const custom=new Set();RT.forEach(o=>{if(o.custom)custom.add(o.mats.custom);});
  const flat=side=>{if(!solid.has(side))solid.set(side,new THREE.MeshBasicMaterial({color:0xffffff,toneMapped:false,side}));return solid.get(side);};
  const prep=()=>{
    [ground,wall,reflectionPlane].forEach(o=>set(o,'visible',false));
    scene.traverseVisible(x=>{if(!x.isMesh||!x.material||custom.has(x.material))return;const m=Array.isArray(x.material)?x.material[0]:x.material;
      if(x.userData.ao||x.userData.decal||m.userData.glare)set(x,'visible',false);else set(x,'material',flat(m.side));});
  };
  const n=dofOn()?DOF_SAMPLES:SCREEN_SAMPLES,K=subs&&subs.n>1?subs.n:0;
  try{
    if(K)renderNow(n,i=>{restore();subs.at(Math.min(K-1,Math.floor(i*K/n)));prep();});
    else{prep();renderNow(n);}
  }finally{restore();solid.forEach(m=>m.dispose());if(K)subs.at(Math.floor(K/2));}
  const b=copyCanvas(renderer.domElement).getContext('2d').getImageData(0,0,W,H).data,out=new Uint8Array(W*H);
  for(let i=0;i<out.length;i++)out[i]=b[i*4+3];
  return out;
}
function screensOver(raw,subs){
  // M.black: the camera hole, a flat black disc on the screen (0.01 mm over it: the tracer's rays cannot tell them apart)
  const screens=new Set([M.black]);RT.forEach(o=>{if(!o.model||o.screen){screens.add(o.custom?o.mats.custom:o.mats.screen);if(o.mats.chrome.map)screens.add(o.mats.chrome);}});
  if(screens.size<2)return;
  const depths=new Map(),undo=[],set=(o,k,v)=>{undo.push([o,k,o[k]]);o[k]=v;};
  const restore=()=>{for(let i=undo.length-1;i>=0;i--){const [o,k,v]=undo[i];o[k]=v;}undo.length=0;};
  // an empty pixel (zero, no coverage; the draw order does not matter), in the layer the material had (polygon offset: the camera hole lies on the screen, materials.js LAYER2)
  const depthOf=m=>{const q=Array.isArray(m)?m[0]:m,k=(q.polygonOffset?q.polygonOffsetFactor+'/'+q.polygonOffsetUnits:'')+'|'+q.side;
    if(!depths.has(k))depths.set(k,new THREE.MeshBasicMaterial({color:0,opacity:0,blending:THREE.NoBlending,toneMapped:false,side:q.side,polygonOffset:q.polygonOffset,polygonOffsetFactor:q.polygonOffsetFactor,polygonOffsetUnits:q.polygonOffsetUnits}));return depths.get(k);};
  const glares=new Set();
  const prep=()=>{
    [ground,wall,reflectionPlane].forEach(o=>set(o,'visible',false));
    scene.traverseVisible(x=>{if(!x.isMesh||!x.material||screens.has(x.material))return;
      if(x.material.userData.glare){glares.add(x.material);return;}
      if(x.userData.ao)set(x,'visible',false);else set(x,'material',depthOf(x.material));});
    // the highlight layer adds light but no coverage: over the bezel it must not count as screen
    glares.forEach(m=>{if(m.blending!==THREE.CustomBlending){set(m,'blending',THREE.CustomBlending);set(m,'blendSrc',THREE.SrcAlphaFactor);set(m,'blendDst',THREE.OneFactor);set(m,'blendSrcAlpha',THREE.ZeroFactor);set(m,'blendDstAlpha',THREE.OneFactor);}});
  };
  const n=dofOn()?DOF_SAMPLES:SCREEN_SAMPLES,K=subs&&subs.n>1?subs.n:0;
  try{
    if(K)renderNow(n,i=>{restore();subs.at(Math.min(K-1,Math.floor(i*K/n)));prep();});
    else{prep();renderNow(n);}
  }finally{restore();depths.forEach(m=>m.dispose());if(K)subs.at(Math.floor(K/2));}
  const W=raw.width,H=raw.height,g=raw.getContext('2d'),img=g.getImageData(0,0,W,H),a=img.data;
  const b=copyCanvas(renderer.domElement).getContext('2d').getImageData(0,0,W,H).data;
  for(let i=0;i<a.length;i+=4){const c=b[i+3]/255;if(c<=EDGE)continue;
    const t=(c-EDGE)/(1-EDGE);for(let k=0;k<3;k++)a[i+k]=Math.round(a[i+k]+(b[i+k]-a[i+k])*t);}
  g.putImageData(img,0,0);
}
// The path tracer resamples every texture into one 2D array of a single size (1024 px by default, which blurs the
// 4096 px screen texture): the largest power of two that keeps the array within PT_TEX_BUDGET bytes, at most 4096.
const TEX_SLOTS=['map','emissiveMap','normalMap','bumpMap','roughnessMap','metalnessMap','alphaMap','clearcoatMap','clearcoatRoughnessMap','clearcoatNormalMap'];
function textureSizeFor(sc){
  const seen=new Set();
  sc.traverseVisible(x=>{if(!x.isMesh)return;(Array.isArray(x.material)?x.material:[x.material]).forEach(m=>{m&&TEX_SLOTS.forEach(k=>{if(m[k])seen.add(m[k]);});});});
  let s=4096;while(s>1024&&seen.size*s*s*4>PT_TEX_BUDGET)s/=2;return s;
}
// the render laid over the backdrop; the albedo guide gets the backdrop where the render is (partly) empty
function overBackdrop(raw,backdrop,aux){
  const W=raw.width,H=raw.height,c=copyCanvas(backdrop),g=c.getContext('2d');
  if(aux){const a=raw.getContext('2d').getImageData(0,0,W,H).data,b=g.getImageData(0,0,W,H).data,alb=aux.albedo;
    for(let i=0;i<W*H;i++){const t=(255-a[i*4+3])/255*b[i*4+3]/255;if(t<=0)continue;
      for(let k=0;k<3;k++){const j=i*3+k,v=S2L[alb[j]]+S2L[b[i*4+k]]*t;alb[j]=L2S8[v>=1?4095:Math.round(v*4095)];}}}
  g.drawImage(raw,0,0);return c;
}
function copyCanvas(src){const c=document.createElement('canvas');c.width=src.width;c.height=src.height;c.getContext('2d').drawImage(src,0,0);return c;}

/* OIDN's auxiliary inputs, rendered by the rasteriser from the same camera while the studio set-up is still applied
   (so screens are the emissive glass, hidden decals stay hidden, the floor disc is there). Noise-free ("clean aux"), with
   4x MSAA standing in for the path tracer's pixel jitter. Rendered in horizontal bands of at most AUX_BAND_PX pixels
   (camera view offset), so the float MSAA target stays small at 3840 px. Returns top-down RGB Uint8Arrays (8 bits are
   plenty for a guide image, and a third of the memory of floats at export sizes):
   - albedo: linear base colour (with its map), sRGB-encoded (S2L decodes it per tile); emissive surfaces (screens)
     their emissive image; nothing = black;
   - normal: view-space normals (with normal / bump maps) encoded 0..1; nothing = 0.5 (zero vector);
   - blur (depth of field only, one byte per pixel): how out of focus the pixel is, 0 (sharp: the circle of confusion
     under BLUR_LO px) to 255 (BLUR_HI px or more; nothing hit counts as far away), from a view-depth pass.
   Additive / transmissive surfaces are left out: OIDN wants the first diffuse-ish hit behind them.
   Sharp guides over a blurred image make OIDN keep the grain of out-of-focus areas as if it were detail (still
   visible at 26 samples); guides blurred like the image (averaged over the aperture) left blotches in out-of-focus
   text. So denoiseCanvas takes blurred pixels from a colour-only pass instead (blur). */
const AUX_BAND_PX=2e6,BLUR_LO=4,BLUR_HI=10;
const depthVs='varying float vz;\nvoid main(){vec4 mv=modelViewMatrix*vec4(position,1.0);vz=-mv.z;gl_Position=projectionMatrix*mv;}';
const depthFs='varying float vz;\nvoid main(){gl_FragColor=vec4(vz,0.0,0.0,1.0);}';
function renderAux(w,h){
  const bh=Math.max(1,Math.min(h,Math.floor(AUX_BAND_PX/w))),dofPass=dofOn();
  // circle of confusion in px at view depth z: aperture · |z - F| / z on the focus plane, which is 2 F tan(fov/2) tall
  const A=dofPass?apertureCm():0,F=dofPass?focusDistance():1,cocK=A*h/(2*F*Math.tan(camera.fov*Math.PI/360)/(camera.zoom||1));
  const rt=new THREE.WebGLRenderTarget(w,bh,{type:THREE.FloatType,samples:4}),buf=new Float32Array(w*bh*4);
  const meshes=[],made=new Map(),out={albedo:new Uint8Array(w*h*3),normal:new Uint8Array(w*h*3),blur:dofPass?new Uint8Array(w*h):null};
  scene.traverseVisible(x=>{if(x.isMesh&&x.material)meshes.push([x,x.material]);});
  const swap=(m,k)=>{
    if(!made.has(m)){
      const skip=m.blending===THREE.AdditiveBlending||m.transmission>0,base={side:m.side,alphaTest:m.alphaTest,transparent:m.transparent,opacity:m.opacity,visible:m.visible&&!skip};  // the floor's rim fades in the guides too
      const emit=!!m.emissiveMap,a=new THREE.MeshBasicMaterial(Object.assign({map:emit?m.emissiveMap:m.map||null,alphaMap:m.alphaMap||null,toneMapped:false},base));
      if(emit)a.color.copy(m.emissive);else if(m.color)a.color.copy(m.color);
      ['r','g','b'].forEach(c=>{a.color[c]=Math.min(1,a.color[c]);});
      const n=new THREE.MeshNormalMaterial(Object.assign({normalMap:m.normalMap||null,bumpMap:m.bumpMap||null},base));
      if(m.normalScale)n.normalScale.copy(m.normalScale);if(m.bumpScale!==undefined)n.bumpScale=m.bumpScale;
      const z=new THREE.ShaderMaterial({vertexShader:depthVs,fragmentShader:depthFs,side:m.side,visible:base.visible});
      made.set(m,{albedo:a,normal:n,depth:z});
    }
    return made.get(m)[k];
  };
  const bg=scene.background,cc=renderer.getClearColor(new THREE.Color()),ca=renderer.getClearAlpha(),target=renderer.getRenderTarget();
  const view=camera.view&&camera.view.enabled?Object.assign({},camera.view):null;
  try{
    scene.background=null;
    for(const [k,clear,enc] of [['albedo',0,true],['normal',.5,false],...(dofPass?[['depth',0,false]]:[])]){
      meshes.forEach(([x,m])=>{x.material=Array.isArray(m)?m.map(q=>swap(q,k)):swap(m,k);});
      const o=out[k==='depth'?'blur':k];
      for(let y0=0;y0<h;y0+=bh){
        y0=Math.min(y0,h-bh);  // the last band is shifted up rather than shrunk: same target, same view size
        camera.setViewOffset(w,h,0,y0,w,bh);
        renderer.setRenderTarget(rt);renderer.setClearColor(new THREE.Color(clear,clear,clear),1);renderer.clear();renderer.render(scene,camera);
        renderer.readRenderTargetPixels(rt,0,0,w,bh,buf);
        if(k==='depth'){for(let r=0;r<bh;r++){const s=(bh-1-r)*w*4,d=(y0+r)*w;
          for(let x=0;x<w;x++){const z=buf[s+x*4],c=z>0?cocK*Math.abs(z-F)/z:1e9;o[d+x]=Math.round(255*Math.min(1,Math.max(0,(c-BLUR_LO)/(BLUR_HI-BLUR_LO))));}}continue;}
        for(let r=0;r<bh;r++){const s=(bh-1-r)*w*4,d=(y0+r)*w*3;  // flip to top-down rows, drop alpha, quantise
          for(let x=0;x<w;x++)for(let c=0;c<3;c++){const v=Math.min(1,Math.max(0,buf[s+x*4+c]));o[d+x*3+c]=enc?L2S8[Math.round(v*4095)]:Math.round(v*255);}}
      }
    }
  }finally{
    meshes.forEach(([x,m])=>{x.material=m;});scene.background=bg;
    if(view)camera.setViewOffset(view.fullWidth,view.fullHeight,view.offsetX,view.offsetY,view.width,view.height);else camera.clearViewOffset();
    renderer.setRenderTarget(target);renderer.setClearColor(cc,ca);rt.dispose();
    made.forEach(v=>{v.albedo.dispose();v.normal.dispose();v.depth.dispose();});
  }
  return out;
}

/* Runs OIDN on a 2D canvas in place. The canvas holds sRGB-encoded LDR pixels; the colour is linearised for the
   network and encoded back here (the package's own srgb switch would also bend the albedo and normal channels).
   The image is cut into TILE-sized tiles here, not by the package: its tiler pads every processed tile to the whole
   image while reassembling (quadratic in the tile count: minutes and a frozen tab at 3840 px). The network is built
   once for one tile; neighbouring tiles overlap by OVERLAP px and are blended with a linear ramp. Tiles are
   processed one per task so the page keeps repainting; onProgress(0..1) follows the tiles.
   With aux.blur (depth of field) it runs twice, with the guides and colour-only, and mixes the two per pixel by blur;
   a tile that needs only one of them skips the other. Switching between the two rebuilds the network (resetInputs),
   so the passes run one after the other, not per tile.
   window.__oidnSrgb = false feeds the sRGB values unchanged (test hook). */
let oidnP=null,oidnAux=null;  // oidnAux: whether the network was last built with the guides
const TILE=512,OVERLAP=32;  // TILE: a multiple of 16 (the UNet's stride)
const S2L=new Float32Array(256).map((_,i)=>{const v=i/255;return v<=.04045?v/12.92:Math.pow((v+.055)/1.055,2.4);});
const L2S=v=>v<=.0031308?v*12.92:1.055*Math.pow(v,1/2.4)-.055;
const L2S8=new Uint8Array(4096).map((_,i)=>Math.round(255*L2S(i/4095)));  // 12-bit linear -> 8-bit sRGB
async function denoiseCanvas(c,aux,onProgress){
  if(!oidnP)oidnP=import('denoiser').then(({Denoiser})=>{// on its own WebGL context the package switches tfjs to half-float textures (about 30% faster, no visible change)
    const d=new Denoiser('webgl',document.createElement('canvas'));
    d.weightsUrl=new URL('oidn',document.baseURI).href;d.quality='balanced';d.hdr=false;d.srgb=false;d.outputMode='float32';
    d.useTiling=false;d.width=TILE;d.height=TILE;return d;});
  const d=await oidnP,W=c.width,H=c.height,n=W*H,g=c.getContext('2d'),img=g.getImageData(0,0,W,H),a=img.data;
  const lin=window.__oidnSrgb!==false,T=TILE*TILE;
  const col=new Float32Array(T*3),alb=aux?new Float32Array(T*3):null,nrm=aux?new Float32Array(T*3):null;
  const acc=new Float32Array(n*3),wt=new Float32Array(n);  // blended output and the weight each pixel has received
  // tile origins: a stride of TILE - OVERLAP, the last tile pulled back to the edge (never past it)
  const starts=L=>{if(L<=TILE)return [0];const s=[];for(let p=0;;p+=TILE-OVERLAP){if(p+TILE>=L){s.push(L-TILE);break;}s.push(p);}return s;};
  const xs=starts(W),ys=starts(H),blur=aux&&aux.blur,passes=blur?[true,false]:[!!aux];
  const total=xs.length*ys.length*passes.length;let done=0;
  const ramp=(p,o,L)=>{let w=1;if(o>0)w=Math.min(w,(p+1)/OVERLAP);if(o+TILE<L)w=Math.min(w,(TILE-p)/OVERLAP);return w;};
  // the share of a pass in pixel si: all of it, or (depth of field) the sharp part with the guides, the blurred without
  const share=(withAux,si)=>!blur?1:withAux?1-blur[si]/255:blur[si]/255;
  for(let pi=0;pi<passes.length;pi++){const withAux=passes[pi];
    if(oidnAux!==withAux){if(oidnAux!==null)d.resetInputs();oidnAux=withAux;}
    for(const y0 of ys)for(const x0 of xs){
      let used=!blur;
      for(let ty=0;ty<TILE&&y0+ty<H&&!used;ty++)for(let tx=0;tx<TILE&&x0+tx<W;tx++)if(share(withAux,(y0+ty)*W+x0+tx)>0){used=true;break;}
      if(used){
        for(let ty=0;ty<TILE;ty++){const sy=Math.min(H-1,y0+ty);  // the source is clamped when the image is smaller than a tile
          for(let tx=0;tx<TILE;tx++){const si=sy*W+Math.min(W-1,x0+tx),di=(ty*TILE+tx)*3;
            for(let k=0;k<3;k++){col[di+k]=lin?S2L[a[si*4+k]]:a[si*4+k]/255;if(withAux){alb[di+k]=S2L[aux.albedo[si*3+k]];nrm[di+k]=aux.normal[si*3+k]/255;}}}}
        await d.setInputData('color',col,{channels:3});  // no resetInputs between tiles: it marks the network for a rebuild
        if(withAux){await d.setInputData('albedo',alb,{channels:3});await d.setInputData('normal',nrm,{channels:3});}
        const out=await d.execute();
        if(!out||out.length!==T*3)throw new Error('OIDN çıktısı geçersiz');
        for(let ty=0;ty<TILE&&y0+ty<H;ty++){const wy=ramp(ty,y0,H);
          for(let tx=0;tx<TILE&&x0+tx<W;tx++){const si=(y0+ty)*W+x0+tx,w=wy*ramp(tx,x0,W),ws=w*share(withAux,si),di=(ty*TILE+tx)*3;
            acc[si*3]+=out[di]*ws;acc[si*3+1]+=out[di+1]*ws;acc[si*3+2]+=out[di+2]*ws;if(pi===0)wt[si]+=w;}}
      }else if(pi===0)for(let ty=0;ty<TILE&&y0+ty<H;ty++){const wy=ramp(ty,y0,H);for(let tx=0;tx<TILE&&x0+tx<W;tx++)wt[(y0+ty)*W+x0+tx]+=wy*ramp(tx,x0,W);}
      if(onProgress)onProgress(++done/total);
      await new Promise(r=>setTimeout(r,0));
    }
  }
  // a failed GPU pass can come back blank without an error: keep the raw image unless the result has content
  let lit=0,ref=0;
  for(let i=0;i<n;i+=97){lit+=(acc[i*3]+acc[i*3+1]+acc[i*3+2])/wt[i];for(let k=0;k<3;k++)ref+=lin?S2L[a[i*4+k]]:a[i*4+k]/255;}
  if(ref>0&&lit<ref*.5)throw new Error('OIDN çıktısı boş');
  // only the colour changes; the original alpha (transparent backgrounds) stays
  for(let i=0;i<n;i++){const iw=1/wt[i];for(let k=0;k<3;k++){const v=acc[i*3+k]*iw;a[i*4+k]=lin?L2S8[v<=0?0:v>=1?4095:Math.round(v*4095)]:Math.round(255*Math.min(1,Math.max(0,v)));}}
  g.putImageData(img,0,0);
}
let gradient=null;
function gradientEnv(){if(!gradient){gradient=new GradientEquirectTexture(64);gradient.topColor.set('#d6d8dc');gradient.bottomColor.set('#8a8e94');gradient.update();}return gradient;}

/* Preview: called every frame while the scene is idle; builds the studio once, then adds a sample per frame at
   PREVIEW_SCALE resolution until PREVIEW_SAMPLES. Any change (req) calls stopPreview, which restores the scene. */
let preview=null;
function previewTick(){
  if(!hdri){loadHdri().catch(()=>{hdri=null;});return;}  // first time: wait for the HDRI
  if(!preview){ensurePT();const p=preview={undo:setupStudio(hdri),busy:true};pt.renderScale=PREVIEW_SCALE;pt.tiles.set(1,1);pt.textureSize.set(1024,1024);applyLens();pt.setScene(scene,camera);
    calibrateFloor().finally(()=>{p.busy=false;});}
  if(preview.busy||pt.samples>=PREVIEW_SAMPLES)return;
  pt.renderSample();
  if(pt.samples>=4)present();  // until then the raster image stays on the canvas (no blank flash)
}
function stopPreview(){if(!preview)return;const p=preview;preview=null;p.undo();}
const previewing=()=>!!preview,previewSamples=()=>preview&&pt?pt.samples:0;

export {denoiseCanvas,setDenoise,previewSamples,previewTick,previewing,renderPathTraced,startSession,stopPreview};
