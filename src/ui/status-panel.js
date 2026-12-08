import {RT} from '../devices/rt.js';
import {setScreenTexture} from '../devices/screen.js';
import {sel} from '../state/state.js';
import {onSyncUI,syncUI} from './sync.js';
import {$} from '../util.js';

/* The Screen section's status bar (devices/status-bar.js): on / off, style (Otomatik: from the content's top edge,
   Açık, Koyu, Saydam: over the content) and the time shown. */
const redraw=d=>{if(RT.get(d.id))setScreenTexture(d);syncUI();};
$('#sbOn').addEventListener('change',e=>{const d=sel();if(!d)return;d.statusBar=e.target.checked;redraw(d);});
const styleSeg=$('#sbStyle');
styleSeg.querySelectorAll('button').forEach(b=>b.addEventListener('click',()=>{const d=sel();if(!d)return;d.statusStyle=b.dataset.v;redraw(d);}));
const time=$('#sbTime');let tt=0;
time.addEventListener('input',()=>{const d=sel();if(!d)return;d.statusTime=time.value;clearTimeout(tt);tt=setTimeout(()=>redraw(d),120);});
onSyncUI(d=>{
  if(!d)return;
  $('#sbOn').checked=!!d.statusBar;$('#sbBody').hidden=!d.statusBar;
  styleSeg.querySelectorAll('button').forEach(b=>b.setAttribute('aria-pressed',String(b.dataset.v===(d.statusStyle||'auto'))));
  if(document.activeElement!==time)time.value=d.statusTime||'12:30';
});
