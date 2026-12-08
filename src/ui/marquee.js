import {state} from '../state/state.js';
import {screenPoly,select,selection} from './selection.js';
import {panning,ui} from './ui-state.js';
import {$} from '../util.js';

/* Box (marquee) selection. Dragging on the live board orbits the scene (the studio's own gesture), so the marquee
   starts from the empty canvas around the boards, or on the board with ⌘ / Ctrl held over empty space (pointer.js).
   Devices and top-level 2D items whose outline touches the box are selected as it is drawn; Shift keeps what was
   selected before and adds to it. */
const stage=$('#stagearea'),world=$('#world');
const box=document.createElement('div');box.className='zmarq';box.hidden=true;stage.appendChild(box);
const TOOLS=new Set(['select','move','rotate']);
const keyOf=list=>list.map(o=>(o.type?'d':'i')+o.id).sort().join();
let m=null;
function startMarquee(e){
  if(m||!TOOLS.has(ui.tool)||panning()||e.button!==0)return false;
  const r=stage.getBoundingClientRect();
  m={id:e.pointerId,x:e.clientX-r.left,y:e.clientY-r.top,base:e.shiftKey?selection().slice():[],last:null,moved:false};
  addEventListener('pointermove',move);addEventListener('pointerup',up);addEventListener('pointercancel',up);
  return true;
}
function move(e){
  if(!m||e.pointerId!==m.id)return;
  const r=stage.getBoundingClientRect(),x=e.clientX-r.left,y=e.clientY-r.top;
  if(!m.moved&&Math.hypot(x-m.x,y-m.y)<4)return;m.moved=true;
  const x0=Math.min(x,m.x),y0=Math.min(y,m.y),x1=Math.max(x,m.x),y1=Math.max(y,m.y);
  box.hidden=false;Object.assign(box.style,{left:x0+'px',top:y0+'px',width:x1-x0+'px',height:y1-y0+'px'});
  const touches=o=>{const p=screenPoly(o);if(!p)return false;const xs=p.map(q=>q.x),ys=p.map(q=>q.y);
    return Math.max(...xs)>=x0&&Math.min(...xs)<=x1&&Math.max(...ys)>=y0&&Math.min(...ys)<=y1;};
  const hits=[...state.devices,...state.items.filter(i=>!i.parent)].filter(touches);
  const list=m.base.concat(hits.filter(o=>!m.base.includes(o))),k=keyOf(list);
  if(k!==m.last){m.last=k;select(list);}
}
function up(e){
  if(!m||e.pointerId!==m.id)return;
  box.hidden=true;m=null;
  removeEventListener('pointermove',move);removeEventListener('pointerup',up);removeEventListener('pointercancel',up);
}
// from the empty canvas around the boards
stage.addEventListener('pointerdown',e=>{if(e.target===stage||e.target===world)startMarquee(e);});

export {startMarquee};
