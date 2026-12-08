import * as THREE from 'three';
import {meshAt,pathOf} from '../devices/model.js';
import {RT} from '../devices/rt.js';
import {rebuild} from '../devices/runtime.js';
import {camera,canvas,req} from '../render/renderer.js';
import {applyTransform} from '../render/transform.js';
import {sel,state} from '../state/state.js';
import {onSyncUI,syncAll} from './sync.js';
import {toast} from './toast.js';
import {t as tx} from '../lang.js';
import {$} from '../util.js';

/* Marking a model's screen (devices/model.js): "Ekranı seç…" arms a pick; the next press on the canvas marks the
   model's mesh under the pointer as its screen (the device is rebuilt: that mesh then shows the screenshot). Esc gives
   up. The cross clears the mark. */
let picking=null;
const ray=new THREE.Raycaster(),ndc=new THREE.Vector2();
function stop(){picking=null;canvas.classList.remove('picking');}
function meshName(o,d){const m=o&&meshAt(o.fit.children[0],d.modelScreen);return m?(m.name||(m.material&&m.material.name)||tx('adsız parça')):null;}
$('#modelScreenPick').addEventListener('click',()=>{const d=sel();if(!d||d.type!=='model')return;
  picking=d.id;canvas.classList.add('picking');toast(tx('Modelde ekran olacak yüzeye tıkla (Esc: vazgeç)'));});
$('#modelScreenClear').addEventListener('click',()=>{const d=sel();if(!d||d.modelScreen==null)return;d.modelScreen=null;rebuild(d,false);syncAll();});
canvas.addEventListener('pointerdown',e=>{
  if(picking==null)return;e.preventDefault();e.stopImmediatePropagation();
  const d=state.devices.find(x=>x.id===picking),o=d&&RT.get(d.id);stop();if(!o||!o.model)return;
  const r=canvas.getBoundingClientRect();ray.setFromCamera(ndc.set((e.clientX-r.left)/r.width*2-1,-(e.clientY-r.top)/r.height*2+1),camera);
  const hit=ray.intersectObject(o.fit,true).find(h=>h.object.isMesh&&h.object.visible);
  if(!hit){toast(tx('Model bulunamadı; işaret değişmedi.'));return;}
  const path=pathOf(o.fit.children[0],hit.object);if(path==null)return;
  d.modelScreen=path;rebuild(d,false);syncAll();
  toast(tx('Ekran: {n}',{n:meshName(RT.get(d.id),d)||tx('adsız parça')}));
},true);
addEventListener('keydown',e=>{if(picking!=null&&e.key==='Escape'){e.preventDefault();e.stopPropagation();stop();}},true);
/* Projection of the screenshot (plane / the file's UVs, devices/model.js), shadows cast, the contact shadow */
const uvOf=d=>{const o=RT.get(d.id),m=o&&d.modelScreen!=null?meshAt(o.fit.children[0],d.modelScreen):null;return !!(m&&m.geometry.attributes.uv);};
document.querySelectorAll('#modelUv button').forEach(b=>b.addEventListener('click',()=>{const d=sel();if(!d||d.type!=='model'||d.modelScreenUV===b.dataset.v)return;
  d.modelScreenUV=b.dataset.v;rebuild(d,false);syncAll();}));
$('#modelShadow').addEventListener('change',e=>{const d=sel();if(!d||d.type!=='model')return;d.modelShadow=e.target.checked;
  const o=RT.get(d.id);if(o)o.group.traverse(x=>{if(x.isMesh&&!x.userData.decal&&!x.material.userData.glare)x.castShadow=d.modelShadow;});req();});
$('#modelContact').addEventListener('change',e=>{const d=sel();if(!d||d.type!=='model')return;d.modelContact=e.target.checked;applyTransform();});
onSyncUI(d=>{
  if(!d||d.type!=='model')return;
  // the file's UVs only where the marked mesh has some
  const hasUv=d.modelScreen!=null&&uvOf(d);$('#modelUvRow').hidden=!hasUv;
  document.querySelectorAll('#modelUv button').forEach(b=>b.setAttribute('aria-pressed',String(b.dataset.v===(d.modelScreenUV||'plane'))));
  $('#modelShadow').checked=d.modelShadow!==false;$('#modelContact').checked=!!d.modelContact;
  const o=RT.get(d.id),nm=d.modelScreen!=null?meshName(o,d):null;
  $('#modelScreenClear').hidden=d.modelScreen==null;
  $('#modelScreenInfo').textContent=d.modelScreen==null?tx('Ekran yok. "Ekranı seç…" ile modelin ekran yüzeyine tıkla; görüntü o yüzeye düz yansıtılır.')
    :nm?tx('Ekran: {n}. Ekran görüntüsünü Ekran bölümünden ekle.',{n:nm}):tx('İşaretli ekran parçası bu dosyada bulunamadı.');
});
