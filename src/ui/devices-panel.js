import * as THREE from 'three';
import {FINISHES,applyColorTo} from '../devices/materials.js';
import {findScreen,fmtMB,realSizeCm} from '../devices/model.js';
import {RT,glareAmt,setHolder} from '../devices/rt.js';
import {applyGlare,buildRT,disposeRT,rebuild} from '../devices/runtime.js';
import {scrollScreen,scrollScreens,setScreenTexture,updateChrome} from '../devices/screen.js';
import {camera,canvas,req} from '../render/renderer.js';
import {comp} from '../render/stage.js';
import {applyTransform,autoRefit,compBox,deviceBox,fillFrame,refit} from '../render/transform.js';
import {COLORS,COMPS,DEFAULT_MODEL_CM,DEFAULT_SCENE,SCALE_MIN,TYPES,ZOOM_MIN,typeName} from '../state/constants.js';
import {floorOn,newDevice,sel,standing,state} from '../state/state.js';
import {parseV} from './controls.js';
import {icon} from './icons.js';
import {fPct,makeSlider,syncSliders} from './sliders.js';
import {onSyncUI,syncAll,syncUI} from './sync.js';
import {toast} from './toast.js';
import {setUi} from './ui-state.js';
import {fmt,t} from '../lang.js';
import {$,$$} from '../util.js';

/* ---------- device list & type ---------- */
function devLabel(d){
  const n=typeName(d),same=state.devices.filter(x=>typeName(x)===n);
  return t(n)+(same.length>1?' '+(same.indexOf(d)+1):'');
}
function renderDevList(){
  const el=$('#devList');el.innerHTML='';
  state.devices.forEach(d=>{
    const b=document.createElement('button');b.type='button';b.textContent=devLabel(d);
    b.setAttribute('aria-pressed',String(d.id===state.selected));
    b.addEventListener('click',()=>{state.selected=d.id;syncAll();});el.appendChild(b);
  });
}
const addSel=$('#addType');
Object.entries(TYPES).forEach(([k,n])=>{const o=document.createElement('option');o.value=k;o.textContent=t(n);addSel.appendChild(o);});
// device types: one row of icons (the name in the tooltip and for screen readers)
const typeGrid=$('#typeGrid'),TYPE_ICON={phone:'smartphone',foldable:'smartphone-2',widefold:'smartphone-2',tablet:'tablet',laptop:'laptop',monitor:'monitor',browser:'window-frame',page:'display',custom:'gallery-wide'};
Object.entries(TYPES).forEach(([k,n])=>{
  const b=document.createElement('button');b.type='button';b.innerHTML=icon(TYPE_ICON[k]||'smartphone',16);b.dataset.type=k;
  b.title=t(k==='custom'?'Kendi çerçeven (PNG)':n);b.setAttribute('aria-label',b.title);
  b.addEventListener('click',()=>{const d=sel();if(d.type===k)return;
    const solo=state.devices.length===1;d.type=k;
    if(solo){Object.assign(state.scene,DEFAULT_SCENE[k],{zoom:1,panX:0,panY:0});}
    rebuild(d,solo);if(solo&&!state.pano)fillFrame();syncAll();});
  typeGrid.appendChild(b);
});
$('#addDevice').addEventListener('click',()=>{
  const base=sel()||{};
  addDeviceOf(newDevice(addSel.value,{colorKey:base.colorKey||'graphite',custom:base.custom||'#7a5cff'}));
});
// adds a new device (a built state entry) to the scene and selects it; returns its runtime object
function addDeviceOf(d){
  state.devices.push(d);const o=buildRT(d);state.selected=d.id;
  // Centred on the artboard: on the camera's axis (the full frame's centre, whatever the pan, Yakınlık or the part of
  // the board on screen), just in front of the other devices, or behind them when it would
  // hide them all (wider and taller: a laptop added to a phone). The framing stays put, so devices already placed keep
  // their spot; when the new one is too big for the view, the whole composition is framed anew (real proportions
  // kept). In a panorama, whose framing its boards share, Yakınlık and then the device's scale make it fit.
  autoRefit();applyTransform();
  // clear of the others along the view: no interpenetration
  // world boxes of the meshes, contact-shadow planes left out
  const boxOf=h=>{const b=new THREE.Box3();h.updateWorldMatrix(true,true);h.traverse(x=>{if(x.isMesh&&!x.userData.ao)b.expandByObject(x);});return b;};
  let z=0;
  if(state.devices.length>1){const ob=new THREE.Box3();RT.forEach((r,id)=>{if(id!==d.id)ob.union(boxOf(r.holder));});
    const nb=boxOf(o.holder),half=(nb.max.z-nb.min.z)/2+1,big=nb.max.x-nb.min.x>ob.max.x-ob.min.x&&nb.max.y-nb.min.y>ob.max.y-ob.min.y;
    z=big?ob.min.z-half:ob.max.z+half;}
  const at=comp.worldToLocal(new THREE.Vector3(0,0,z));
  d.px=+at.x.toFixed(1);d.py=+at.y.toFixed(1);d.pz=+at.z.toFixed(1);applyTransform();
  const stand=()=>{if(standing()&&floorOn())settleModel(d);};  // on the floor the others stand on
  stand();
  // extent of the new device in the full frame (no live crop): 1 = the frame's edge
  const extent=()=>{const cam=camera.clone();cam.clearViewOffset();cam.updateProjectionMatrix();
    const b=boxOf(o.holder),q=new THREE.Vector3();let m=0;
    for(const x of [b.min.x,b.max.x])for(const y of [b.min.y,b.max.y])for(const z of [b.min.z,b.max.z]){q.set(x,y,z).project(cam);m=Math.max(m,Math.abs(q.x),Math.abs(q.y));}
    return m;};
  const z0=state.scene.zoom,alone=state.devices.length<2;let back=false;
  if(!state.pano&&(alone||extent()>.85)){back=!alone;refit();state.scene.panX=state.scene.panY=0;fillFrame();}
  else for(let i=0;i<4;i++){const m=extent();if(m<=.85||state.scene.zoom<=ZOOM_MIN)break;state.scene.zoom=+Math.max(ZOOM_MIN,state.scene.zoom*.85/m).toFixed(3);applyTransform();}
  const m=state.pano?extent():0;if(m>.85){d.scale=+Math.max(SCALE_MIN,d.scale*.85/m).toFixed(3);applyTransform();stand();}
  $('#placeDetails').open=true;syncAll();
  toast(t('{d} eklendi',{d:t(typeName(d))})+(back||state.scene.zoom<z0-1e-3?'. '+t('Sığması için kamera geri çekildi.'):''));
  return o;
}
/* ---------- imported 3D models (devices/model.js): a device of type 'model' */
// the floor the other devices stand on (composition space), or null when the model is alone
function floorOf(d){const b=compBox(d.id);return b.isEmpty()?null:b.min.y;}
// puts the model on the others' floor (a product falls onto the table it is dropped on)
function settleModel(d){const f=floorOf(d);if(f==null)return;const own=deviceBox(d.id).min.y;d.py=+(d.py+f-own).toFixed(3);applyTransform();}
/* adds the asset as a new model device: centred like any device, standing on the others' floor; `at` (client px,
   a drop) moves it along the floor to where the pointer points (or across the camera plane when there is no floor);
   `name` is the library's name for the file (an asset loaded back from storage carries none) */
function addModel(asset,at,name){
  // a mesh named like a display (screen, display, lcd…) is the screen from the start (devices/model.js findScreen)
  const d=newDevice('model',{model:asset,modelName:name||asset.name,modelSize:DEFAULT_MODEL_CM,finish:'matte',modelScreen:findScreen(asset)}),o=addDeviceOf(d);
  settleModel(d);
  if(at){
    const r=canvas.getBoundingClientRect();
    if(r.width&&r.height){
      const ray=new THREE.Raycaster();ray.setFromCamera(new THREE.Vector2((at.x-r.left)/r.width*2-1,-(at.y-r.top)/r.height*2+1),camera);
      const wp=o.holder.getWorldPosition(new THREE.Vector3()),f=state.env!=='space'?floorOf(d):null,plane=new THREE.Plane();
      if(f!=null){const up=new THREE.Vector3(0,1,0).transformDirection(comp.matrixWorld),p=comp.localToWorld(new THREE.Vector3(0,deviceBox(d.id).min.y,0));plane.setFromNormalAndCoplanarPoint(up,p);}
      else plane.setFromNormalAndCoplanarPoint(camera.getWorldDirection(new THREE.Vector3()),wp);
      const hit=ray.ray.intersectPlane(plane,new THREE.Vector3());
      if(hit){const a=comp.worldToLocal(hit.clone()),c=comp.worldToLocal(wp.clone());
        d.px=+(d.px+a.x-c.x).toFixed(2);d.pz=+(d.pz+a.z-c.z).toFixed(2);if(f==null)d.py=+(d.py+a.y-c.y).toFixed(2);applyTransform();}
    }
  }
  setUi({kind:'device'});syncAll();return d;
}
// another file for an existing model device ("Modeli değiştir"): its place, size and animation stay
function replaceModel(d,asset,name){d.model=asset;d.modelName=name||asset.name;d.modelScreen=findScreen(asset);rebuild(d,state.devices.length<2);syncAll();}
// size: the longest edge in cm (the file's own units are metres: "Gerçek ölçü" reads them as such)
const fCm=v=>fmt(v,1)+' cm';
makeSlider($('#modelSlots'),{id:'d-msize',k:'modelSize',l:t('Boyut'),min:.5,max:1000,step:.1,reset:DEFAULT_MODEL_CM,f:fCm,log:true,
  note:t('En uzun kenarın uzunluğu. Ölçek bunun üstüne çarpan olarak gelir.'),after:()=>{const d=sel();if(d&&state.devices.length<2)autoRefit();}},sel);
$('#modelReal').addEventListener('click',()=>{const d=sel();if(!d||!d.model)return;d.modelSize=realSizeCm(d.model);autoRefit();applyTransform();syncSliders();toast(t('Dosyadaki ölçü: {v} (metre birimi varsayıldı)',{v:fCm(d.modelSize)}));});
$('#modelReplace').addEventListener('click',()=>$('#modelFile').click());
// the last device can go too: the artboard is then empty (its background and 2D items stay)
$('#removeDevice').addEventListener('click',()=>{
  const d=sel();if(!d)return;
  disposeRT(d.id);state.devices=state.devices.filter(x=>x.id!==d.id);state.selected=state.devices[0]?state.devices[0].id:null;
  autoRefit();applyTransform();syncAll();
  if(!state.devices.length)setUi({kind:'board'});
});
// scrolling a long screenshot (shown only when the selected screen can scroll)
makeSlider($('#scrollSlot'),{id:'d-scroll',k:'scroll',l:t('Kaydırma'),min:0,max:1,step:.001,reset:0,f:fPct,
  note:t('Uzun ekran görüntüsünde görünen bölüm. Ekranın üzerinde fare tekerleğiyle de kaydırabilirsin.'),after:()=>scrollScreen(sel(),sel().scroll)},sel);
$('#scrollSlot').appendChild($('#scrollAll'));
$('#scrollAll').addEventListener('click',()=>{const f=sel().scroll;state.devices.forEach(d=>{if(scrollScreens(d))scrollScreen(d,f);});});
$('#resetDevice').addEventListener('click',()=>{Object.assign(sel(),{px:0,py:0,pz:0,rx:0,ry:0,rz:0,scale:1});autoRefit();applyTransform();syncAll();});
$('#fitBtn').addEventListener('click',()=>{refit();state.scene.zoom=1;state.scene.panX=0;state.scene.panY=0;if(state.pano)applyTransform();else fillFrame();syncSliders();});

const compWrap=$('#comps');
COMPS.forEach(c=>{
  const b=document.createElement('button');b.type='button';b.className='btn';b.textContent=t(c.n);
  b.addEventListener('click',()=>applyComp(c));compWrap.appendChild(b);
});
function applyComp(c){
  const pool={};state.devices.forEach(d=>{(pool[d.type]=pool[d.type]||[]).push(d);});
  const base=sel()||{colorKey:'graphite',custom:'#7a5cff'};
  const next=c.items.map(it=>{
    const r=(pool[it.type]||[]).shift();
    const nd=newDevice(it.type,{colorKey:base.colorKey,custom:base.custom});
    if(r)['img','imgName','video','videoName','videoT0','videoLoop','fit','screenBg','glare','finish','notch','url','theme','winRatio','frameImg','frameName','coverImg','coverImgName','screenRect','colorKey','custom','lidAngle','foldAngle','backFinish','pageRatio','scroll','siteUrl','kb'].forEach(k=>nd[k]=r[k]);
    return Object.assign(nd,it);
  });
  [...RT.keys()].forEach(disposeRT);
  state.devices=next;state.selected=next[next.length-1].id;
  Object.assign(state.scene,{zoom:1,panX:0,panY:0},c.scene);
  state.devices.forEach(buildRT);refit();if(state.pano||(c.scene&&c.scene.zoom!=null))applyTransform();else fillFrame();  // a composition with its own Yakınlık keeps it
  $('#placeDetails').open=state.devices.length>1;syncAll();
}
/* ---------- swatches ---------- */
// body finish: a list (null: the colour's own finish)
const finishSel=$('#finishSel');
finishSel.appendChild(new Option(t('Renge göre'),''));
Object.entries(FINISHES).forEach(([k,f])=>finishSel.appendChild(new Option(t(f.n),k)));
finishSel.addEventListener('change',()=>{const d=sel();d.finish=finishSel.value||null;const o=RT.get(d.id);if(o)applyColorTo(o.mats,d);req();syncUI();});
const swWrap=$('#swatches');
COLORS.forEach(c=>{
  const b=document.createElement('button');b.type='button';b.className='sw';b.style.background=c.c;b.dataset.k=c.k;
  b.setAttribute('aria-label',t(c.n));b.title=t(c.n);
  b.addEventListener('click',()=>{const d=sel();d.colorKey=c.k;const o=RT.get(d.id);applyColorTo(o.mats,d);req();syncUI();});
  swWrap.appendChild(b);
});
const custom=document.createElement('label');custom.className='sw sw-custom';custom.dataset.k='custom';custom.title=t('Özel renk');
custom.innerHTML='<input type="color" aria-label="'+t('Özel gövde rengi')+'">';
const customInput=custom.querySelector('input');
customInput.addEventListener('input',()=>{const d=sel();d.custom=customInput.value;d.colorKey='custom';applyColorTo(RT.get(d.id).mats,d);req();syncUI();});
swWrap.appendChild(custom);
$$('.seg[data-dkey]').forEach(seg=>{const key=seg.dataset.dkey;
  seg.querySelectorAll('button').forEach(b=>{b.type='button';b.addEventListener('click',()=>{const d=sel();d[key]=parseV(b.dataset.v);onDevice(key,d);});});});
function onDevice(key,d){
  const o=RT.get(d.id);
  if(key==='landscape'){setHolder(o,d);setScreenTexture(d);autoRefit();applyTransform();}
  else if(key==='backFinish'){applyColorTo(o.mats,d);req();}
  else if(key==='notch'){if(o.hole)o.hole.visible=d.notch==='hole';req();}
  else if(key==='fit')setScreenTexture(d);
  else if(key==='theme'){applyColorTo(o.mats,d);updateChrome(d);req();}
  else if(key==='winRatio'||key==='pageRatio')rebuild(d,state.devices.length<2);
  else if(key==='kb')rebuild(d);  // the laptop's key legends
  syncUI();
}
const screenBgEl=$('#screenBg');screenBgEl.addEventListener('input',()=>{const d=sel();d.screenBg=screenBgEl.value;setScreenTexture(d);});
// the cover glass reflection's amount (runtime.js applyGlare; 0 = off)
makeSlider($('#glareSlot'),{id:'d-glare',k:'glareAmt',l:t('Cam yansıması'),s:t('Yansıma'),min:0,max:1.5,step:.05,reset:1,f:fPct,w:6,
  after:()=>{const d=sel();d.glare=d.glareAmt>0;applyGlare(RT.get(d.id),d);req();}},()=>{const d=sel();if(d&&d.glareAmt===undefined)d.glareAmt=glareAmt(d);return d;});
const urlEl=$('#url');let urlT=null;
urlEl.addEventListener('input',()=>{const d=sel();d.url=urlEl.value;clearTimeout(urlT);urlT=setTimeout(()=>updateChrome(d),120);});
onSyncUI(d=>{
  renderDevList();if(!d)return;
  $$('.seg[data-dkey]').forEach(seg=>{const v=String(d[seg.dataset.dkey]);seg.querySelectorAll('button').forEach(b=>b.setAttribute('aria-pressed',String(b.dataset.v===v)));});
  typeGrid.querySelectorAll('button').forEach(b=>b.setAttribute('aria-pressed',String(b.dataset.type===d.type)));
  $$('[data-for]').forEach(el=>{el.hidden=!el.dataset.for.split(' ').includes(d.type);});
  // an imported model: no screen, no type to switch, no body colour; its own block instead
  const model=d.type==='model';$('[data-sec="dev-screen"]').hidden=model&&d.modelScreen==null;typeGrid.hidden=model;  // a model: the Screen section once a mesh is its screen
  if(model){const a=d.model;$('#modelInfo').textContent=a&&!a.missing?(d.modelName||'Model')+'.glb · '+fmtMB(a.bytes||0)+' · '+t('dosyada {v}',{v:fCm(realSizeCm(a))}):t('Model dosyası yüklenemedi: yerine gri bir blok duruyor. "Modeli değiştir" ile yeniden seç.');
    $('#modelReal').disabled=!a||!!a.missing;}
  $('#screenBgRow').hidden=d.fit!=='contain';
  swWrap.querySelectorAll('.sw').forEach(b=>b.setAttribute('aria-pressed',String(b.dataset.k===d.colorKey)));
  finishSel.value=d.finish||'';
  customInput.value=d.custom;custom.style.background=d.colorKey==='custom'?d.custom:'';
  screenBgEl.value=d.screenBg;if(document.activeElement!==urlEl)urlEl.value=d.url;
  $('#selTitle').textContent=devLabel(d);
  $('#removeDevice').disabled=false;
  $('#scrollSlot').hidden=!scrollScreens(d);
  $('#scrollAll').hidden=state.devices.filter(x=>scrollScreens(x)).length<2;
});

export {addModel,applyComp,replaceModel};
