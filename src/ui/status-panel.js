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
styleSeg.addEventListener('change',()=>{const d=sel();if(!d)return;d.statusStyle=styleSeg.value;redraw(d);});
// Özel: the bar's colour and the time / icons' colour (picking one switches to Özel)
const colorIn=(id,k)=>{const el=$(id);el.addEventListener('input',()=>{const d=sel();if(!d)return;d[k]=el.value;d.statusStyle='custom';clearTimeout(ct);ct=setTimeout(()=>redraw(d),60);});return el;};
let ct=0;const bgIn=colorIn('#sbBg','statusBg'),inkIn=colorIn('#sbInk','statusInk');
const time=$('#sbTime');let tt=0;
time.addEventListener('input',()=>{const d=sel();if(!d)return;d.statusTime=time.value;clearTimeout(tt);tt=setTimeout(()=>redraw(d),120);});
onSyncUI(d=>{
  if(!d)return;
  $('#sbOn').checked=!!d.statusBar;$('#sbBody').hidden=!d.statusBar;
  styleSeg.value=d.statusStyle||'auto';
  if(document.activeElement!==time)time.value=d.statusTime||'12:30';
  $('#sbColors').hidden=d.statusStyle!=='custom';bgIn.value=d.statusBg||'#ffffff';inkIn.value=d.statusInk||'#0b0b0d';
});
