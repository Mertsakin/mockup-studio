import * as THREE from 'three';
import {inFlow,subtree} from '../render/item-layout.js';
import {camera,canvas,onChange,req} from '../render/renderer.js';
import {comp} from '../render/stage.js';
import {applyTransform} from '../render/transform.js';
import {SCALE_MAX,SCALE_MIN} from '../state/constants.js';
import {state} from '../state/state.js';
import {sizeOf} from './boards.js';
import {fixHeight,fixWidth,isFrame,nodeOf,setCenter} from './frames.js';
import {boardScreen,onLayout,renderItems} from './layout.js';
import {isMulti,screenPoly,selection} from './selection.js';
import {onSyncUI,syncAll} from './sync.js';
import {onUi,panning,ui} from './ui-state.js';
import {t as tx} from '../lang.js';
import {$,D2R,clamp} from '../util.js';

/* The multi-selection's own box (Select tool): the screen bounds of its members, with corner handles that scale the
   group and a handle that turns it, like a group in Figma. Scaling is about the group's centre: 2D items about the
   box's centre (their sizes and the gaps between them), devices about their common centre in the scene (their
   positions and Ölçek). Turning: 2D items about the box's centre (Shift: 15° steps), devices about their common
   centre around the camera's line of sight, so the whole group turns on screen the way the handle does. Items laid
   out by an auto layout and items inside a selected frame follow their frame. Esc while dragging puts it all back. */
const stage=$('#stagearea'),box=document.createElement('div');
box.className='ibox gbox';box.hidden=true;
box.innerHTML='<div class="ibox-line"></div><span class="ibox-stem"></span><button type="button" class="ibox-rot" data-h="rot" aria-label="'+tx('Grubu döndür')+'"></button>'+
  ['nw','ne','se','sw'].map(k=>'<button type="button" class="th th-'+k+'" data-h="'+k+'" aria-label="'+tx('Grubu ölçekle')+'"></button>').join('')+'<span class="tbox-val" hidden></span>';
stage.appendChild(box);
const val=box.querySelector('.tbox-val');

const visible=()=>isMulti()&&ui.tool==='select'&&!panning();
function bounds(){
  let x0=Infinity,y0=Infinity,x1=-Infinity,y1=-Infinity;
  selection().forEach(o=>{const p=screenPoly(o);if(p)p.forEach(q=>{x0=Math.min(x0,q.x);y0=Math.min(y0,q.y);x1=Math.max(x1,q.x);y1=Math.max(y1,q.y);});});
  return x0<x1&&y0<y1?{x0,y0,x1,y1,cx:(x0+x1)/2,cy:(y0+y1)/2}:null;
}
let raf=0,drag=null;
function update(){
  raf=0;const b=visible()&&bounds();
  if(!b){box.hidden=true;return;}
  box.hidden=false;box.style.width=(b.x1-b.x0)+'px';box.style.height=(b.y1-b.y0)+'px';
  box.style.transform='translate('+b.x0+'px,'+b.y0+'px)';box.dataset.small=String(b.x1-b.x0<40||b.y1-b.y0<40);
}
const schedule=()=>{if(!raf&&!drag)raf=requestAnimationFrame(update);};
onChange.add(schedule);onUi(schedule);onSyncUI(schedule);onLayout(schedule);

const toStage=(x,y)=>{const r=stage.getBoundingClientRect();return {x:x-r.left,y:y-r.top};};
const ITEM_KEYS=['x','y','w','h','size','rot','wMode','hMode','wrap'],DEV_KEYS=['px','py','pz','rx','ry','rz','scale'];
const pick=(o,keys)=>{const v={};keys.forEach(k=>{v[k]=o[k];});return v;};
const put=(o,v)=>{for(const k in v){if(v[k]===undefined)delete o[k];else o[k]=v[k];}};
const Q=new THREE.Quaternion(),E=new THREE.Euler(),V=new THREE.Vector3();
function begin(e,mode){
  const sel=selection(),s=boardScreen(),b=bounds();if(!s||!b)return;
  const frames=sel.filter(o=>!o.type&&isFrame(o)),inside=o=>frames.some(f=>f!==o&&subtree(state.items,f).includes(o));
  const items=sel.filter(o=>!o.type&&!inside(o)&&!inFlow(state.items,o)),devs=sel.filter(o=>o.type);
  const k=sizeOf(state)[0]/s.w;  // screen px -> board px
  const G=new THREE.Vector3();devs.forEach(d=>G.add(V.set(d.px,d.py,d.pz)));if(devs.length)G.divideScalar(devs.length);
  drag={id:e.pointerId,mode,b,s,k,start:toStage(e.clientX,e.clientY),G,
    items:items.map(o=>{const n=nodeOf(o);return {o,v:pick(o,ITEM_KEYS),c:{x:n.cx,y:n.cy},w:n.w,h:n.h};}),
    devs:devs.map(o=>({o,v:pick(o,DEV_KEYS)}))};
  // the camera's line of sight in the composition's space (devices turn about it)
  comp.updateWorldMatrix(true,false);comp.getWorldQuaternion(Q);drag.axis=new THREE.Vector3(0,0,1).applyQuaternion(camera.quaternion).applyQuaternion(Q.invert()).normalize();
  canvas.classList.add('dragging');box.classList.add('active');
  addEventListener('pointermove',onMove);addEventListener('pointerup',onUp);addEventListener('pointercancel',onCancel);addEventListener('keydown',onKey,true);
}
box.querySelectorAll('[data-h]').forEach(h=>h.addEventListener('pointerdown',e=>{
  if(e.button!==0||!visible())return;e.preventDefault();e.stopPropagation();begin(e,h.dataset.h==='rot'?'rot':'scale');}));
function restore(){drag.items.forEach(({o,v})=>put(o,v));drag.devs.forEach(({o,v})=>put(o,v));}
function onMove(e){
  if(!drag||e.pointerId!==drag.id)return;
  const p=toStage(e.clientX,e.clientY),b=drag.b,s=drag.s,k=drag.k;
  restore();
  // the box's centre in board px
  const C={x:(b.cx-s.x)*k,y:(b.cy-s.y)*k};
  if(drag.mode==='scale'){
    const d0=Math.hypot(drag.start.x-b.cx,drag.start.y-b.cy),d1=Math.hypot(p.x-b.cx,p.y-b.cy);
    let q=d0>0?d1/d0:1;
    // devices stay inside their scale range: the whole group stops where the first one would leave it
    drag.devs.forEach(({v})=>{q=clamp(q,SCALE_MIN/v.scale,SCALE_MAX/v.scale);});q=Math.max(.02,q);
    drag.items.forEach(({o,v,c,w,h})=>{
      if(o.kind==='text'){o.size=+(v.size*q).toFixed(5);}
      else{fixWidth(o,w*q);if(isFrame(o))fixHeight(o,h*q);}
      setCenter(o,C.x+(c.x-C.x)*q,C.y+(c.y-C.y)*q);
    });
    drag.devs.forEach(({o,v})=>{const G=drag.G;
      o.px=+(G.x+(v.px-G.x)*q).toFixed(3);o.py=+(G.y+(v.py-G.y)*q).toFixed(3);o.pz=+(G.z+(v.pz-G.z)*q).toFixed(3);o.scale=+(v.scale*q).toFixed(4);});
    val.hidden=false;val.textContent=Math.round(q*100)+'%';
  } else {
    let deg=(Math.atan2(p.y-b.cy,p.x-b.cx)-Math.atan2(drag.start.y-b.cy,drag.start.x-b.cx))/D2R;
    if(e.shiftKey)deg=Math.round(deg/15)*15;
    const a=deg*D2R,cos=Math.cos(a),sin=Math.sin(a);
    drag.items.forEach(({o,v,c})=>{const dx=c.x-C.x,dy=c.y-C.y;
      setCenter(o,C.x+dx*cos-dy*sin,C.y+dx*sin+dy*cos);o.rot=+((((v.rot||0)+deg+180)%360+360)%360-180).toFixed(1);});
    // screen clockwise is a turn about the line of sight the other way round
    const R=new THREE.Quaternion().setFromAxisAngle(drag.axis,-a),G=drag.G;
    drag.devs.forEach(({o,v})=>{
      V.set(v.px-G.x,v.py-G.y,v.pz-G.z).applyQuaternion(R).add(G);o.px=+V.x.toFixed(3);o.py=+V.y.toFixed(3);o.pz=+V.z.toFixed(3);
      E.set(v.rx*D2R,v.ry*D2R,v.rz*D2R,'YXZ');
      const q=new THREE.Quaternion().setFromEuler(E).premultiply(R);E.setFromQuaternion(q,'YXZ');
      o.rx=+(E.x/D2R).toFixed(2);o.ry=+(E.y/D2R).toFixed(2);o.rz=+(E.z/D2R).toFixed(2);});
    val.hidden=false;val.textContent=Math.round(deg)+'°';
  }
  if(drag.devs.length)applyTransform();else req();
  renderItems();
}
function end(cancel){
  if(!drag)return;if(cancel){restore();if(drag.devs.length)applyTransform();renderItems();}
  removeEventListener('pointermove',onMove);removeEventListener('pointerup',onUp);removeEventListener('pointercancel',onCancel);removeEventListener('keydown',onKey,true);
  drag=null;canvas.classList.remove('dragging');box.classList.remove('active');val.hidden=true;syncAll();schedule();
}
const onUp=()=>end(false),onCancel=()=>end(true);
function onKey(e){if(e.key==='Escape'){e.preventDefault();e.stopPropagation();end(true);}}
