import {applyTransform} from '../render/transform.js';
import {PRESETS} from '../state/constants.js';
import {state} from '../state/state.js';
import {syncSliders} from './sliders.js';
import {syncAll} from './sync.js';
import {toast} from './toast.js';
import {t} from '../lang.js';
import {$} from '../util.js';

/* ---------- scene presets & saved angles ---------- */
const presetWrap=$('#presets');
PRESETS.forEach(p=>{
  const b=document.createElement('button');b.type='button';b.className='btn';b.textContent=t(p.n);
  b.addEventListener('click',()=>{const up=state.devices.some(d=>d.type==='laptop'||d.type==='monitor');
    Object.assign(state.scene,up?p.up:p.v);syncSliders();applyTransform();});
  presetWrap.appendChild(b);
});
// a saved angle is the whole camera: view, lens, shift, and the depth of field (aperture, focus distance, Bokeh on/off
// and what is focused); older saved angles without them leave the current depth of field alone
const LS='mockup-studio-angles-v1',SKEYS=['rx','ry','rz','zoom','fov','panX','panY','fnum','focusDist'];
function loadSaved(){try{const a=JSON.parse(localStorage.getItem(LS)||'[]');return Array.isArray(a)?a.filter(x=>x&&typeof x==='object'):[];}catch(e){return [];}}
function storeSaved(a){try{localStorage.setItem(LS,JSON.stringify(a));return true;}catch(e){return false;}}
const saved=loadSaved();
function applySaved(s){
  SKEYS.forEach(k=>{if(typeof s[k]==='number')state.scene[k]=s[k];});
  if(s.dof&&typeof s.dof==='object')state.dof=Object.assign({},state.dof||{},{on:!!s.dof.on,focus:s.dof.focus?JSON.parse(JSON.stringify(s.dof.focus)):null});
}
function renderSaved(){
  const el=$('#savedList');el.innerHTML='';
  saved.forEach((s,i)=>{
    const chip=document.createElement('span');chip.className='chip';
    const a=document.createElement('button');a.type='button';a.textContent=s.name;
    a.addEventListener('click',()=>{applySaved(s);syncAll();applyTransform();});
    const x=document.createElement('button');x.type='button';x.className='x';x.textContent='×';x.setAttribute('aria-label',t('{a} açısını sil',{a:s.name}));
    x.addEventListener('click',()=>{saved.splice(i,1);storeSaved(saved);renderSaved();});
    chip.append(a,x);el.appendChild(chip);
  });
  $('#exportAll').hidden=saved.length<1;
  const empty=$('#savedEmpty');if(empty)empty.hidden=saved.length>0;
}
$('#saveAngle').addEventListener('click',()=>{
  const n=saved.reduce((m,s)=>{const k=parseInt(String(s.name||'').replace(/\D/g,''),10);return isNaN(k)?m:Math.max(m,k);},0)+1;
  const s={name:t('Açı')+' '+n};SKEYS.forEach(k=>{if(typeof state.scene[k]==='number')s[k]=state.scene[k];});
  const d=state.dof||{};s.dof={on:!!d.on,focus:d.focus?JSON.parse(JSON.stringify(d.focus)):null};saved.push(s);
  renderSaved();toast(storeSaved(saved)?t('{a} kaydedildi',{a:s.name}):t('Açı bu oturum için eklendi'));
});

export {applySaved,renderSaved,saved};
