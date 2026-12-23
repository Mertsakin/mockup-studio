import {formatOf} from '../export/export.js';
import {RT} from '../devices/rt.js';
import {req} from '../render/renderer.js';
import {applyTransform,reorderView} from '../render/transform.js';
import {state,viewOrder} from '../state/state.js';
import {renderDome} from './dome.js';
import {setGizmoMode} from './gizmo.js';
import {bgCss,layout} from './layout.js';
import {fDeg,makeSlider} from './sliders.js';
import {onSyncUI,syncUI} from './sync.js';
import {t} from '../lang.js';
import {$,$$} from '../util.js';

/* ---------- generic segs & inputs ---------- */
function parseV(v){return v==='true'?true:v==='false'?false:v;}
$$('.seg[data-key]').forEach(seg=>{const key=seg.dataset.key;
  seg.querySelectorAll('button').forEach(b=>{b.type='button';b.addEventListener('click',()=>{state[key]=parseV(b.dataset.v);onGlobal(key);});});});
function onGlobal(key){
  if(key==='bgFit'||key==='gradType')bgCss();
  else if(key==='bg'){bgCss();if(state.bg==='image'&&!state.bgImg)$('#bgFile').click();}  // no image yet: ask for one
  else if(key==='gizmo')setGizmoMode(state.gizmo);
  else if(key==='ratio')layout();
  else if(key==='env'){
    if(state.stand)reorderView(state.env==='space'?'XYZ':'YXZ',viewOrder());  // the picture stays
    // back to the studio: the view upright again (Eğim within ±90°, no upside-down roll), the floor under it
    if(state.env!=='space'){const S=state.scene;S.rx=Math.max(-90,Math.min(90,S.rx));if(Math.abs(S.rz)>90)S.rz=0;}
    applyTransform();
  }
  syncUI();
}
const bindColor=(id,key,fn)=>{const el=$('#'+id);el.value=state[key];el.addEventListener('input',()=>{state[key]=el.value;fn();});};
bindColor('solid','solid',bgCss);bindColor('bg1','bg1',bgCss);bindColor('bg2','bg2',bgCss);
const bindSwitch=(id,key,fn)=>{const el=$('#'+id);el.checked=state[key];el.addEventListener('change',()=>{state[key]=el.checked;if(fn)fn();applyTransform();syncUI();});};
bindSwitch('showDome','showDome',()=>renderDome());bindSwitch('floor','floor');bindSwitch('stand','stand');bindSwitch('wall','wall');bindSwitch('floorGloss','floorGloss');bindSwitch('markers','markers');
bindSwitch('selfShadow','selfShadow',()=>RT.forEach(o=>o.holder.traverse(x=>{if(x.isMesh)x.receiveShadow=state.selfShadow&&!x.material.userData.glare;})));
bindColor('shadowColor','shadowColor',applyTransform);
bindSwitch('worldLights','worldLights');
const sizeEl=$('#size'),formatEl=$('#format');
sizeEl.value=String(state.size);sizeEl.addEventListener('change',()=>{state.size=parseInt(sizeEl.value,10);});
$('#artScale').addEventListener('change',e=>{state.artScale=+e.target.value;});
formatEl.value=state.format;formatEl.addEventListener('change',()=>{state.format=formatEl.value;syncUI();});
// custom artboard: whole pixels within 64..8192; applied as you type, normalised on change
const ART=['customW','customH'].map(k=>{const el=$('#'+k);el.value=state[k];
  const read=fix=>{const v=Math.round(+el.value);if(!isFinite(v)||v<1)return;state[k]=Math.min(8192,Math.max(64,v));if(fix)el.value=state[k];if(state.ratio==='custom')layout();};
  el.addEventListener('input',()=>read(false));el.addEventListener('change',()=>read(true));return el;});
const previewEl=$('#photoPreview');previewEl.checked=state.photoPreview;previewEl.addEventListener('change',()=>{state.photoPreview=previewEl.checked;req();});
// gradient angle (linear only)
makeSlider($('#gradAngleSlot'),{id:'g-gang',k:'gradAngle',l:t('Açı'),min:0,max:360,step:1,reset:135,f:fDeg,after:bgCss},()=>state);
onSyncUI(()=>{
  // inputs bound once at start-up; templates change state underneath them
  ['solid','bg1','bg2','shadowColor'].forEach(k=>{const el=$('#'+k);if(el&&document.activeElement!==el)el.value=state[k];});
  ['stand','floor','wall','floorGloss','markers','selfShadow','showDome','worldLights'].forEach(k=>{const el=$('#'+k);if(el)el.checked=!!state[k];});
  // studio-only and space-only rows ([data-env], style.css)
  document.documentElement.dataset.env=state.env||'studio';
  sizeEl.value=String(state.size);formatEl.value=state.format;previewEl.checked=state.photoPreview;
  const custom=state.ratio==='custom';$('#artboard').hidden=!custom;$('#sizeRow').hidden=custom;$('#scaleRow').hidden=!custom;
  ART.forEach(el=>{if(document.activeElement!==el)el.value=state[el.id];});
  $$('.seg[data-key]').forEach(seg=>{const v=String(state[seg.dataset.key]);seg.querySelectorAll('button').forEach(b=>b.setAttribute('aria-pressed',String(b.dataset.v===v)));});
  $$('[data-bg]').forEach(el=>{el.hidden=el.dataset.bg!==state.bg;});
  $('#gradAngleSlot').hidden=state.bg!=='gradient'||state.gradType==='radial';  // the angle is for linear gradients
  $('#shadowSlot').hidden=state.env==='space'||!(state.floor||state.wall);
  $('#wallSlot').hidden=!state.wall;
  $('#glossSlot').hidden=!state.floorGloss;
  $('#export').textContent=t('{f} indir',{f:formatOf().n});
});

export {parseV};
