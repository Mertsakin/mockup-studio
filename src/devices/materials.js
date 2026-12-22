import * as THREE from 'three';
import {ANISO} from '../render/renderer.js';
import {COLORS,THEMES} from '../state/constants.js';
import {mkCanvas,rng} from '../util.js';

/* ---------- shared materials & textures ---------- */
// Constants below were tuned in r128 as linear values; lin() keeps them linear under color management.
const lin=hex=>new THREE.Color().setHex(hex,THREE.LinearSRGBColorSpace);
// depth layers on the cover glass, in polygon-offset steps: the screen (LAYER), what sits on the screen (LAYER2: the
// camera hole, the lens face), and the glare above them (-3/-6, M.glare); see CLAUDE.md "Derinlik hassasiyeti"
const LAYER={polygonOffset:true,polygonOffsetFactor:-1,polygonOffsetUnits:-2},LAYER2={polygonOffset:true,polygonOffsetFactor:-2,polygonOffsetUnits:-4};
const M={
  glass:new THREE.MeshPhysicalMaterial({color:lin(0x030405),roughness:.18,metalness:0,clearcoat:1,clearcoatRoughness:.04}),
  black:new THREE.MeshBasicMaterial(Object.assign({color:0x000000},LAYER2)),  // the phone's camera hole, on the screen
  lens:new THREE.MeshStandardMaterial({color:lin(0x07080a),roughness:.38,metalness:.35}),
  glare:new THREE.MeshPhysicalMaterial({color:0x000000,metalness:0,roughness:.035,transparent:true,depthWrite:false,blending:THREE.AdditiveBlending,envMapIntensity:.45,
    polygonOffset:true,polygonOffsetFactor:-3,polygonOffsetUnits:-6,userData:{glare:true}}),  // userData.glare: also on a device's own copy (runtime.js applyGlare)
  // matte PBT caps; low env reflection keeps them charcoal under a bright studio environment
  keycap:new THREE.MeshPhysicalMaterial({color:lin(0x07080a),roughness:.62,metalness:0,envMapIntensity:.35,specularIntensity:.4}),
  well:new THREE.MeshStandardMaterial({color:lin(0x0b0c0e),roughness:.9,metalness:0}),
  port:new THREE.MeshStandardMaterial({color:lin(0x040405),roughness:.95,metalness:0}),
  portIn:new THREE.MeshStandardMaterial({color:lin(0x6c7078),roughness:.5,metalness:.6}),
  rubber:new THREE.MeshStandardMaterial({color:lin(0x1b1c1f),roughness:.95,metalness:0}),
  hole:new THREE.MeshBasicMaterial({color:lin(0x020203)})
};
/* The cover glass shows highlights, not the room. The studio's even grey sweep (render/room.js) reflected in
   the glass is a veil over the whole screen: black came out 20,21,22 and a light grey page (#f4f5f7) merged with white.
   The shader takes away what that sweep alone would reflect (its colour in the mirrored direction x Fresnel x the
   layer's environment intensity), so a screenshot keeps its colours and only what is brighter than the room (lamps,
   panels, area lights) shows. glareU.room: the sweep's brightness, glareU.env: the
   environment without the metal's fill lights, both set by rebuildEnv. A copy of M.glare keeps the hook
   (runtime.js applyGlare copies onBeforeCompile). */
const glareU={room:{value:1},env:{value:null}};
{const at='#include <opaque_fragment>',envAt='textureCubeUV( envMap, envMapRotation * reflectVec, roughness )';
  M.glare.onBeforeCompile=sh=>{
    sh.uniforms.uGlareRoom=glareU.room;sh.uniforms.uGlareEnv=glareU.env;
    if(!sh.fragmentShader.includes(at)){console.warn('materials: glare chunk not found (three upgrade?)');return;}
    const env=THREE.ShaderChunk.envmap_physical_pars_fragment;if(!env.includes(envAt))console.warn('materials: glare environment chunk not found (three upgrade?)');
    sh.fragmentShader='uniform float uGlareRoom;\nuniform sampler2D uGlareEnv;\n'+sh.fragmentShader.replace('#include <envmap_physical_pars_fragment>',env.replace(envAt,envAt.replace('envMap,','uGlareEnv,'))).replace(at,`{
      vec3 gR = inverseTransformDirection( reflect( - normalize( vViewPosition ), normal ), viewMatrix );
      float gV = acos( clamp( gR.y, -1.0, 1.0 ) ) / PI;
      vec3 gRoom = gV < .45 ? mix( vec3( .672, .686, .716 ), vec3( .503, .527, .558 ), gV / .45 )
        : gV < .52 ? mix( vec3( .503, .527, .558 ), vec3( .347, .366, .397 ), ( gV - .45 ) / .07 )
        : mix( vec3( .347, .366, .397 ), vec3( .254, .271, .296 ), ( gV - .52 ) / .48 );
      float gF = specularIntensity * ( .04 + .96 * pow( 1.0 - saturate( dot( normal, normalize( vViewPosition ) ) ), 5.0 ) );
      vec3 gX = max( vec3( 0.0 ), outgoingLight - gRoom * uGlareRoom * envMapIntensity * gF * 1.1 );
      outgoingLight = gX * gX / ( gX + .004 );
    }
    `+at);
  };
}
function tex(c){const t=new THREE.CanvasTexture(c);t.colorSpace=THREE.SRGBColorSpace;t.anisotropy=ANISO;return t;}
/* ---------- procedural surface maps (brushed / bead-blasted metal) ---------- */
function heightToNormal(h,w,hh,k){
  const c=mkCanvas(w,hh),g=c.getContext('2d'),img=g.createImageData(w,hh),d=img.data;
  for(let y=0;y<hh;y++)for(let x=0;x<w;x++){
    const l=h[y*w+(x+w-1)%w],r=h[y*w+(x+1)%w],u=h[((y+hh-1)%hh)*w+x],dn=h[((y+1)%hh)*w+x];
    let nx=(l-r)*k,ny=(dn-u)*k;const L=Math.hypot(nx,ny,1),i=(y*w+x)*4;
    d[i]=(nx/L*.5+.5)*255;d[i+1]=(ny/L*.5+.5)*255;d[i+2]=(1/L*.5+.5)*255;d[i+3]=255;}
  g.putImageData(img,0,0);return c;
}
function grayCanvas(v,w,hh){const c=mkCanvas(w,hh),g=c.getContext('2d'),img=g.createImageData(w,hh),d=img.data;
  for(let i=0;i<w*hh;i++){const q=Math.max(0,Math.min(255,v[i]*255));d[i*4]=d[i*4+1]=d[i*4+2]=q;d[i*4+3]=255;}g.putImageData(img,0,0);return c;}
function dataTex(c,rep){const t=new THREE.CanvasTexture(c);t.wrapS=t.wrapT=THREE.RepeatWrapping;t.repeat.set(rep,rep);t.anisotropy=ANISO;return t;}
const SURF=(function(){
  const N=512,out={};
  // brushed: streaks along x, each row its own value plus slow drift and a few deeper scratches
  let r=rng(7),h=new Float32Array(N*N),rough=new Float32Array(N*N);
  const row0=new Float32Array(N),row=new Float32Array(N);for(let y=0;y<N;y++)row0[y]=r()-.5;
  for(let y=0;y<N;y++)row[y]=(row0[(y+N-1)%N]+row0[y]*2+row0[(y+1)%N])/4;
  for(let y=0;y<N;y++){const a=row[y];for(let x=0;x<N;x++){
    const drift=Math.sin((x/N)*Math.PI*2*2+y*.21)*.05;h[y*N+x]=a+drift;rough[y*N+x]=.82+(a+.5)*.24;}}
  for(let k=0;k<26;k++){const y=Math.floor(r()*N),x0=Math.floor(r()*N),len=60+r()*260,dep=.25+r()*.3;
    for(let i=0;i<len;i++){const x=(x0+i)%N;h[y*N+x]-=dep;rough[y*N+x]=.75;}}
  out.brushedN=heightToNormal(h,N,N,.6);out.brushedR=grayCanvas(rough,N,N);
  // bead-blasted: fine isotropic grain
  r=rng(11);h=new Float32Array(N*N);rough=new Float32Array(N*N);
  for(let i=0;i<N*N;i++){h[i]=r();}
  const hb=new Float32Array(N*N);for(let y=0;y<N;y++)for(let x=0;x<N;x++){let s=0;for(let dy=-1;dy<=1;dy++)for(let dx=-1;dx<=1;dx++)s+=h[((y+dy+N)%N)*N+(x+dx+N)%N];hb[y*N+x]=s/9;rough[y*N+x]=.85+(hb[y*N+x]-.5)*.4;}
  out.blastN=heightToNormal(hb,N,N,1.6);out.blastR=grayCanvas(rough,N,N);
  return out;
})();
const FINISHES={
  brushed:{n:'Fırçalanmış',metal:.93,rough:.36,n2:'brushed',ns:.38,rep:.09},
  blasted:{n:'Kumlanmış',metal:.9,rough:.48,n2:'blast',ns:.35,rep:.5},
  anodized:{n:'Eloksal',metal:1,rough:.34,n2:'blast',ns:.08,rep:1.4},  // fine bead-blast under anodising
  chrome:{n:'Krom',metal:1,rough:.07},
  glossy:{n:'Parlak boya',metal:0,rough:.32,clear:1},
  matte:{n:'Mat',metal:0,rough:.72,n2:'blast',ns:.2,rep:.5}
};
/* Specular anti-aliasing for the procedural surface maps: brushed streaks and bead-blast grain are a few hundredths of a
   millimetre wide, so a device seen from afar packs many texels into each pixel and its normal map flickers into fine
   lines (moiré), which the path tracer, averaging many rays per pixel, never shows. The normal map's strength fades
   with the texel footprint: full while a pixel covers up to two texels, then 2 / footprint. Up close nothing changes;
   a bigger export keeps more detail, as it should. */
const AA_CHUNK='mapN.xy *= normalScale;';
function aaNormal(mat){
  if(mat.userData.aaNormal)return;mat.userData.aaNormal=true;
  const prev=mat.onBeforeCompile;
  mat.onBeforeCompile=function(sh,r){
    sh.fragmentShader=sh.fragmentShader.replace('#include <normal_fragment_maps>',
      THREE.ShaderChunk.normal_fragment_maps.replace(AA_CHUNK,'{ vec2 aaT = vec2( textureSize( normalMap, 0 ) ); vec2 aaU = vNormalMapUv * aaT;'+
        ' float aaF = max( length( dFdx( aaU ) ), length( dFdy( aaU ) ) ); mapN.xy *= normalScale * clamp( 2.0 / max( aaF, 1e-3 ), 0.0, 1.0 ); }'));
    if(prev)prev.call(this,sh,r);
  };
  const key=mat.customProgramCacheKey.bind(mat);mat.customProgramCacheKey=()=>key()+'|aaN';
  mat.needsUpdate=true;
}
if(!THREE.ShaderChunk.normal_fragment_maps.includes(AA_CHUNK))console.warn('materials: normal map anti-aliasing chunk not found (three upgrade?)');
const SURF_TEX={};
function surfTex(kind,rep){
  const key=kind+rep;if(SURF_TEX[key])return SURF_TEX[key];
  const t={normal:dataTex(kind==='brushed'?SURF.brushedN:SURF.blastN,rep),rough:dataTex(kind==='brushed'?SURF.brushedR:SURF.blastR,rep)};
  SURF_TEX[key]=t;return t;
}
function applyFinish(mat,fk,colorHex,opts){
  const f=FINISHES[fk]||FINISHES.brushed;opts=opts||{};
  mat.color.set(colorHex);
  mat.metalness=opts.metal!==undefined?opts.metal:f.metal;mat.roughness=opts.rough!==undefined?opts.rough:f.rough;
  mat.clearcoat=f.clear||0;mat.clearcoatRoughness=.05;
  if(f.n2){const t=surfTex(f.n2,f.rep);mat.normalMap=t.normal;mat.normalScale.set(f.ns,f.ns);mat.roughnessMap=t.rough;aaNormal(mat);}
  else{mat.normalMap=null;mat.roughnessMap=null;}
  mat.needsUpdate=true;
}
function makeMats(){
  return {frame:new THREE.MeshPhysicalMaterial(),back:new THREE.MeshPhysicalMaterial(),well:new THREE.MeshPhysicalMaterial(),pad:new THREE.MeshPhysicalMaterial(),band:new THREE.MeshPhysicalMaterial(),
    // LAYER: the screen (and the browser's bar) lies 0.02 mm over the cover glass, the glare 0.02 mm over that. With a far
    // camera (long lens, low Yakınlık) the depth buffer cannot tell them apart and the glass wins in GPU-tile-shaped
    // patches that flicker between samples; a polygon offset orders the layers in depth units, whatever the distance
    screen:new THREE.MeshBasicMaterial(Object.assign({toneMapped:false},LAYER)),chrome:new THREE.MeshBasicMaterial(Object.assign({toneMapped:false},LAYER)),
    custom:new THREE.MeshBasicMaterial({transparent:true,alphaTest:.01,side:THREE.DoubleSide,toneMapped:false})};
}
function colorPreset(d){return d.colorKey==='custom'?{c:d.custom}:(COLORS.find(x=>x.k===d.colorKey)||COLORS[0]);}
function applyColorTo(m,d){
  if(d.type==='browser'){const t=THEMES[d.theme]||THEMES.light;applyFinish(m.frame,'matte',t.body,{rough:.55});return;}
  const c=colorPreset(d).c;
  applyFinish(m.frame,d.finish,c);
  // back panel: frosted glass on phones/tablets, same metal elsewhere
  if(d.type==='phone'||d.type==='tablet'){
    // glass back, smooth: frosted (matte) comes from roughness alone; a normal map at this scale reads as orange peel
    const glossy=d.backFinish==='glossy';
    applyFinish(m.back,'matte',c,{metal:.15,rough:glossy?.06:.45});
    m.back.normalMap=null;m.back.roughnessMap=null;
    m.back.clearcoat=glossy?1:.15;m.back.clearcoatRoughness=glossy?.02:.4;m.back.needsUpdate=true;
  }
  else applyFinish(m.back,d.finish,c);
  // trackpad: glass-like, slightly darker than the body (no clearcoat: with the normal map it renders black when path traced)
  applyFinish(m.pad,'matte',c,{metal:.3,rough:.2});m.pad.color.multiplyScalar(.88);
  // laptop keyboard well: same finish as the body, a little darker (recessed, shaded by the keys)
  // no surface texture: on this small flat (0..1 UVs) it would read as large waves; a bit rougher than the deck
  applyFinish(m.well,d.finish,c,{rough:Math.max(.45,(FINISHES[d.finish]||FINISHES.brushed).rough)});m.well.normalMap=null;m.well.roughnessMap=null;m.well.color.multiplyScalar(.78);m.well.needsUpdate=true;
  applyFinish(m.band,'matte',c,{metal:0,rough:.6});m.band.color.multiplyScalar(.55).addScalar(.04);
}
const LENS_TEX=(function(){
  const c=mkCanvas(256,256),g=c.getContext('2d');g.fillStyle='#050608';g.fillRect(0,0,256,256);
  const rings=[[118,'#1d2026'],[104,'#0b0c10'],[86,'#22252e'],[78,'#07080b'],[56,'#141a2a'],[44,'#05060a'],[26,'#0d1430'],[14,'#020205']];
  rings.forEach(([rad,col])=>{g.beginPath();g.arc(128,128,rad,0,Math.PI*2);g.fillStyle=col;g.fill();});
  const gr=g.createRadialGradient(108,104,2,118,112,60);gr.addColorStop(0,'rgba(120,90,200,.55)');gr.addColorStop(.5,'rgba(40,90,160,.25)');gr.addColorStop(1,'rgba(0,0,0,0)');
  g.fillStyle=gr;g.beginPath();g.arc(128,128,60,0,Math.PI*2);g.fill();
  const t=new THREE.CanvasTexture(c);t.colorSpace=THREE.SRGBColorSpace;return t;
})();
// the front element's coating: near black in the middle, violet and teal towards the rim; as a metal's colour it tints
// the reflections, which is all one sees of a coated lens
const COAT_TEX=(function(){
  const c=mkCanvas(256,256),g=c.getContext('2d'),gr=g.createRadialGradient(128,128,0,128,128,128);
  [[0,'#15131f'],[.2,'#1b1830'],[.42,'#3b2c5c'],[.62,'#2b3a66'],[.8,'#1c4a55'],[.93,'#16302f'],[1,'#0a0c0e']].forEach(([k,v])=>gr.addColorStop(k,v));
  g.fillStyle=gr;g.fillRect(0,0,256,256);const t=new THREE.CanvasTexture(c);t.colorSpace=THREE.SRGBColorSpace;return t;
})();
M.lensGlass=new THREE.MeshPhysicalMaterial({map:COAT_TEX,roughness:.05,metalness:.9,envMapIntensity:1.15,clearcoat:.3,clearcoatRoughness:.02});
// two LEDs (cool and warm) behind a diffuser with fine concentric ribs
const FLASH_TEX=(function(){
  const S=256,c=mkCanvas(S,S),g=c.getContext('2d'),h=mkCanvas(S,S),q=h.getContext('2d');
  g.fillStyle='#b9b4a6';g.fillRect(0,0,S,S);
  [[96,'#f6efc9','#d9b64a'],[160,'#f4e3bd','#d08a3a']].forEach(([y,a,b])=>{const gr=g.createRadialGradient(128,y,6,128,y,58);gr.addColorStop(0,b);gr.addColorStop(.45,a);gr.addColorStop(1,'rgba(214,208,192,0)');g.fillStyle=gr;g.fillRect(0,0,S,S);});
  q.fillStyle='#808080';q.fillRect(0,0,S,S);
  for(let r=10;r<128;r+=11){g.strokeStyle='rgba(70,62,44,.22)';g.lineWidth=2.5;g.beginPath();g.arc(128,128,r,0,Math.PI*2);g.stroke();q.strokeStyle='#d0d0d0';q.lineWidth=5;q.beginPath();q.arc(128,128,r,0,Math.PI*2);q.stroke();}
  const t=new THREE.CanvasTexture(c);t.colorSpace=THREE.SRGBColorSpace;t.anisotropy=8;return {map:t,bump:new THREE.CanvasTexture(h)};
})();
M.flash=new THREE.MeshPhysicalMaterial({map:FLASH_TEX.map,bumpMap:FLASH_TEX.bump,bumpScale:.6,roughness:.32,metalness:0,clearcoat:1,clearcoatRoughness:.03});
M.lensFace=new THREE.MeshPhysicalMaterial(Object.assign({map:LENS_TEX,roughness:.08,metalness:0,clearcoat:1,clearcoatRoughness:.02},LAYER2));  // on the cover glass / the laptop's screen

export {FINISHES,M,applyColorTo,glareU,lin,makeMats,tex};
