import * as THREE from 'three';
import {mesh,slab} from './geometry.js';
import {M} from './materials.js';
import {ANISO} from '../render/renderer.js';
import {mkCanvas} from '../util.js';

/* ---------- laptop keyboard ---------- */
// two layouts, 15 key units wide: the US one (default) and Turkish Q (d.kb)
const u1=str=>[...str].map(c=>[c,1]);
const FN={h:.62,keys:[['esc',1.5],...Array.from({length:12},(_,i)=>['F'+(i+1),1]),['',1.5]]};
const BOTTOM=alt=>({h:1,keys:[['ctrl',1.25],['fn',1],['alt',1.25],['',6],[alt,1.25],['ctrl',1.25],['◀',1],['▲▼',1],['▶',1]]});
const KB={
  us:[FN,
    {h:1,keys:[...u1('`1234567890-='),['⌫',2]]},
    {h:1,keys:[['tab',1.5],...u1('QWERTYUIOP[]'),['\\',1.5]]},
    {h:1,keys:[['caps',1.75],...u1("ASDFGHJKL;'"),['enter',2.25]]},
    {h:1,keys:[['shift',2.25],...u1('ZXCVBNM,./'),['shift',2.75]]},
    BOTTOM('alt')],
  tr:[FN,
    {h:1,keys:[...u1('"1234567890*-'),['⌫',2]]},
    {h:1,keys:[['tab',1.5],...u1('QWERTYUIOPĞÜ'),[',',1.5]]},
    {h:1,keys:[['caps',1.75],...u1('ASDFGHJKLŞİ'),['enter',2.25]]},
    {h:1,keys:[['shift',1.25],...u1('<ZXCVBNMÖÇ.'),['shift',2.75]]},
    BOTTOM('alt gr')]
};
function keyboardLayout(kbW,kb){
  const p=kbW/15,gap=.3,rows=[],src=KB[kb]||KB.us;let z=0;
  const total=src.reduce((a,r)=>a+r.h*p,0);
  src.forEach(r=>{const rh=r.h*p;let x=-kbW/2;
    r.keys.forEach(([label,u])=>{const w=u*p;
      if(label==='▲▼'){rows.push({label:'▲',x:x+w/2,z:z+rh*.25,w:w-gap,d:rh/2-gap*.6});rows.push({label:'▼',x:x+w/2,z:z+rh*.75,w:w-gap,d:rh/2-gap*.6});}
      else if(label==='◀'||label==='▶')rows.push({label,x:x+w/2,z:z+rh*.75,w:w-gap,d:rh/2-gap*.6});
      else rows.push({label,x:x+w/2,z:z+rh/2,w:w-gap,d:rh-gap});
      x+=w;});
    z+=rh;});
  rows.forEach(k=>k.z-=total/2);
  return {keys:rows,depth:total};
}
function legendTexture(keys,kbW,kbD){
  const pxPer=4096/kbW,cw=4096,ch=Math.round(kbD*pxPer),c=mkCanvas(cw,ch),g=c.getContext('2d');
  g.fillStyle='rgba(232,235,240,1)';g.textBaseline='middle';
  keys.forEach(k=>{if(!k.label)return;const x=(k.x+kbW/2)*pxPer,y=(k.z+kbD/2)*pxPer,w=k.w*pxPer,h=k.d*pxPer;
    const single=k.label.length===1;
    if(single){g.textAlign='center';g.font='500 '+Math.round(h*.36)+'px "Instrument Sans", system-ui, sans-serif';g.fillText(k.label,x,y+h*.02);}
    else{g.textAlign='left';g.font='500 '+Math.round(Math.min(h,224)*.27)+'px "Instrument Sans", system-ui, sans-serif';g.fillText(k.label,x-w/2+h*.16,y+h*.22);}
  });
  const t=new THREE.CanvasTexture(c);t.anisotropy=ANISO;return t;
}
/* The legends' material, one per layout, shared by every laptop: its 4096 px texture takes about 33 MB of GPU memory, and
   a new one per rebuild was never freed. Drawn again once the web font is there (main.js rebuilds the laptops then). */
const LEGENDS={};
function legendMaterial(kb,keys,kbW,depth){
  const ready=!document.fonts||document.fonts.check('500 20px "Instrument Sans"'),e=LEGENDS[kb];
  if(e&&(e.ready||!ready))return e.mat;
  const lt=legendTexture(keys,kbW,depth);
  if(e){e.mat.map.dispose();e.mat.map=e.mat.alphaMap=lt;e.ready=ready;return e.mat;}
  const mat=new THREE.MeshStandardMaterial({color:0xffffff,map:lt,alphaMap:lt,transparent:true,alphaTest:.3,roughness:.55,metalness:0,depthWrite:false});
  LEGENDS[kb]={mat,ready};return mat;
}
// capT: keycap thickness. Keys are plain meshes sharing one geometry per size (the path tracer cannot read InstancedMesh).
function buildKeyboard(kbW,capT=.26,kb='us'){
  const grp=new THREE.Group(),{keys,depth}=keyboardLayout(kbW,kb),byW={};
  keys.forEach(k=>{const key=k.w.toFixed(3)+'x'+k.d.toFixed(3);(byW[key]=byW[key]||[]).push(k);});
  Object.values(byW).forEach(list=>{
    const k0=list[0],geo=slab(k0.w,k0.d,.16,capT,Math.min(.075,capT*.4));geo.rotateX(-Math.PI/2);
    list.forEach(k=>{const key=mesh(geo,M.keycap);key.position.set(k.x,0,k.z);grp.add(key);});
  });
  const legend=mesh(new THREE.PlaneGeometry(kbW,depth),legendMaterial(kb,keys,kbW,depth));legend.rotation.x=-Math.PI/2;legend.position.y=capT/2+.004;legend.userData.decal=true;grp.add(legend);
  return {group:grp,depth,capT};
}

export {buildKeyboard};
