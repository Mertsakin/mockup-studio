import {DEF_LAYOUT,anchorOff,hModeOf,inFlow,lay,parentOf,wModeOf} from '../render/item-layout.js';
import {FRAME_LOOK} from '../render/items-paint.js';
import {selItem,state} from '../state/state.js';
import {sizeOf} from './boards.js';
import {fixHeight,fixWidth,keepPlace,nodeOf,setCenter} from './frames.js';
import {renderItems} from './layout.js';
import {numField} from './numfield.js';
import {onSyncUI,syncAll} from './sync.js';
import {t as tx} from '../lang.js';
import {$,$$} from '../util.js';

/* The item inspector's Figma part: position (X, Y: top-left in the parent's space, board px), size (W, H with Sabit /
   Sar / Doldur / % modes; "100%", "fill", "hug" can be typed in W and H), rotation, opacity; for frames the auto
   layout (direction, 3 x 3 alignment, gap, padding, space between, stretch) and the look (fill, corner radius, clip).
   Lengths are shown in board px (the artboard's own size) and stored as fractions (render/item-layout.js). */
const BW=()=>sizeOf(state)[0];
const node=()=>{const i=selItem();return i&&nodeOf(i);};
const after=()=>{renderItems();syncAll();};
const fields=[];
const add=(parent,def)=>{const f=numField(def);parent.appendChild(f.el);fields.push(f);return f;};
const round=v=>Math.round(v*10)/10;
// the parent's inner size (what % and fill refer to)
function parentInner(i){
  const p=parentOf(state.items,i);if(!p){const [W,H]=sizeOf(state);return {w:W,h:H};}
  const n=nodeOf(p),L=lay(p),pad=(L.pad||[0,0,0,0]).map(v=>(v||0)*BW());
  return {w:Math.max(1,n.w-pad[1]-pad[3]),h:Math.max(1,n.h-pad[0]-pad[2])};
}
const isFrame=i=>i&&i.kind==='frame',isImage=i=>i&&!i.kind;

/* ---------- position and size */
const geo=$('#geoGrid');
const pos=axis=>({get:()=>{const n=node();return n?round(axis==='x'?n.x:n.y):null;},
  set:v=>{const i=selItem(),n=node();if(!i||!n||typeof v!=='number'||inFlow(state.items,i))return;
    // the new top-left -> the centre in the parent's space -> back to board px for setCenter
    const p=parentOf(state.items,i),pn=p&&nodeOf(p),[W,H]=sizeOf(state);
    const [ox,oy]=anchorOff(i,n.w,n.h),lx=(axis==='x'?v+n.w/2:n.x+n.w/2)-ox,ly=(axis==='y'?v+n.h/2:n.y+n.h/2)-oy;
    if(!pn){i.x=+(lx/W).toFixed(5);i.y=+(ly/H).toFixed(5);}else{i.x=+(lx/pn.w).toFixed(5);i.y=+(ly/pn.h).toFixed(5);}
    after();},
  disabled:()=>{const i=selItem();return !!i&&inFlow(state.items,i);}});
add(geo,Object.assign({id:'nf-x',label:'X',title:tx('X (px, üst sol köşe)')},pos('x')));
add(geo,Object.assign({id:'nf-y',label:'Y',title:tx('Y (px, üst sol köşe)')},pos('y')));

// W / H: a number is a fixed size; "50%" a share of the parent; "fill" / "doldur", "hug" / "sar" the modes
const KEY={fill:'fill',doldur:'fill',hug:'hug',sar:'hug',auto:'hug',otomatik:'hug'};
function setSize(axis,v){
  const i=selItem(),n=node();if(!i||!n)return;
  const pctKey=axis==='w'?'wPct':'hPct',modeKey=axis==='w'?'wMode':'hMode';
  if(typeof v==='number'){keepPlace(i,()=>{if(axis==='w')fixWidth(i,Math.max(1,v));else fixHeight(i,Math.max(1,v));});after();return;}
  const t=String(v).trim().toLowerCase();
  if(t.endsWith('%')){const q=parseFloat(t.replace(',','.'));if(Number.isFinite(q)){keepPlace(i,()=>{i[modeKey]='pct';i[pctKey]=Math.max(0,q)/100;});after();}return;}
  const m=KEY[t];if(m){setMode(axis,m);}
}
// a mode change keeps the item where it is (an anchored frame's stored point changes meaning with hug)
function setMode(axis,m){const i=selItem();if(i)keepPlace(i,()=>applyMode(axis,m));after();}
function applyMode(axis,m){
  const i=selItem(),n=node();if(!i||!n)return;const inner=parentInner(i);
  if(m==='fixed'){if(axis==='w')fixWidth(i,n.w);else fixHeight(i,n.h);}
  else if(m==='pct'){i[axis==='w'?'wMode':'hMode']='pct';i[axis==='w'?'wPct':'hPct']=+((axis==='w'?n.w/inner.w:n.h/inner.h)).toFixed(4);}
  else{if(m==='hug'&&isImage(i))return;i[axis==='w'?'wMode':'hMode']=m;if(m==='hug'&&i.kind==='text'&&axis==='w')i.wrap=0;}
}
const MODES={fixed:'Sabit@size',hug:'Sar',fill:'Doldur',pct:'%'};  // dictionary keys (t strips the context)
function sizeField(axis){
  const wrap=document.createElement('div');wrap.className='nfsize';geo.appendChild(wrap);
  const f=add(wrap,{id:'nf-'+axis,label:axis.toUpperCase(),title:tx(axis==='w'?'Genişlik':'Yükseklik')+' '+tx('(px, % ya da fill / hug)'),
    get:()=>{const n=node();return n?round(axis==='w'?n.w:n.h):null;},set:v=>setSize(axis,v),
    // text and images get their height from their content
    disabled:()=>{const i=selItem();return axis==='h'&&!!i&&!isFrame(i);}});
  const sel=document.createElement('select');sel.className='nfmode';sel.setAttribute('aria-label',tx(axis==='w'?'Genişlik':'Yükseklik')+' '+tx('modu'));
  Object.entries(MODES).forEach(([k,n])=>sel.appendChild(new Option(tx(n),k)));wrap.appendChild(sel);
  sel.addEventListener('change',()=>setMode(axis,sel.value));
  return {f,sel};
}
const W_=sizeField('w'),H_=sizeField('h');
add(geo,{id:'nf-r',label:'R',title:tx('Döndürme (°)'),suffix:'°',get:()=>{const i=selItem();return i?round(i.rot||0):null;},
  set:v=>{const i=selItem();if(i&&typeof v==='number'){i.rot=+(((v+180)%360+360)%360-180).toFixed(1);after();}}});
add(geo,{id:'nf-op',label:tx('Opaklık'),title:tx('Opaklık (%)'),suffix:'%',min:0,max:100,
  get:()=>{const i=selItem();return i?Math.round((i.opacity??1)*100):null;},set:v=>{const i=selItem();if(i&&typeof v==='number'){i.opacity=v/100;after();}}});
$$('#itemAbs button').forEach(b=>b.addEventListener('click',()=>{
  const i=selItem();if(!i)return;const n=nodeOf(i);
  if(b.dataset.v==='abs'){i.abs=true;if(n)setCenter(i,n.cx,n.cy);}else delete i.abs;
  after();}));

/* ---------- auto layout */
// _main / _cross: the grid's choice, kept while "Eşit aralık" / "Esnet" override it (unticking goes back to it)
const L=()=>{const i=selItem();return i&&isFrame(i)?Object.assign({},DEF_LAYOUT,i.layout||{}):null;};
const setL=o=>{const i=selItem();if(!isFrame(i))return;i.layout=Object.assign({},DEF_LAYOUT,i.layout||{},o);after();};
$$('#alDir button').forEach(b=>b.addEventListener('click',()=>{
  const i=selItem();if(!isFrame(i))return;const v=b.dataset.v;
  // turning auto layout on: the frame hugs its content like a fresh Figma auto layout
  keepPlace(i,()=>{
    if(v!=='none'&&lay(i).dir==='none'){i.wMode='hug';i.hMode='hug';}
    if(v==='none'){const n=nodeOf(i);if(n){fixWidth(i,n.w);fixHeight(i,n.h);}}
    i.layout=Object.assign({},DEF_LAYOUT,i.layout||{},{dir:v});});
  after();}));
// 3 x 3 alignment: columns are horizontal, rows vertical, whatever the direction (like Figma)
const grid=$('#alGrid'),POS=['start','center','end'];
for(let r=0;r<3;r++)for(let c=0;c<3;c++){const b=document.createElement('button');b.type='button';b.dataset.r=r;b.dataset.c=c;
  b.setAttribute('aria-label',tx(['Üst','Orta','Alt'][r])+' '+tx(['sol','orta','sağ'][c]));b.innerHTML='<i></i>';grid.appendChild(b);
  b.addEventListener('click',()=>{const l=L();if(!l)return;const row=l.dir==='row',main=POS[row?c:r],cross=POS[row?r:c];
    setL({justify:l.justify==='between'?'between':main,align:l.align==='stretch'?'stretch':cross,_main:main,_cross:cross});});}
const lenField=(parent,id,label,title,get,set)=>add(parent,{id,label,title,min:0,get:()=>{const l=L();return l?round(get(l)*BW()):null;},
  set:v=>{if(typeof v==='number'){const l=L();if(l)set(l,Math.max(0,v)/BW());}}});
lenField($('#alGap'),'nf-gap',tx('Aralık'),tx('Öğeler arası boşluk (px)'),l=>l.gap||0,(l,v)=>setL({gap:+v.toFixed(5)})).el.classList.add('wide');
$('#alBetween').addEventListener('change',e=>{const l=L();if(!l)return;setL({justify:e.target.checked?'between':(l._main||'start')});});
$('#alStretch').addEventListener('change',e=>{const l=L();if(!l)return;setL({align:e.target.checked?'stretch':(l._cross||'start')});});
// padding: horizontal and vertical, or each side
const padBox=$('#alPad'),pad=(l,k)=>(l.pad||[0,0,0,0])[k]||0;
const setPad=(ks,v)=>{const l=L();if(!l)return;const p=(l.pad||[0,0,0,0]).slice();ks.forEach(k=>{p[k]=+v.toFixed(5);});setL({pad:p});};
const PADS=[
  {id:'nf-ph',label:'Yatay',title:'Yatay iç boşluk (px)',ks:[1,3],both:true},{id:'nf-pv',label:'Dikey',title:'Dikey iç boşluk (px)',ks:[0,2],both:true},
  {id:'nf-pt',label:'Üst',title:'Üst iç boşluk (px)',ks:[0]},{id:'nf-pr',label:'Sağ',title:'Sağ iç boşluk (px)',ks:[1]},
  {id:'nf-pb',label:'Alt',title:'Alt iç boşluk (px)',ks:[2]},{id:'nf-pl',label:'Sol',title:'Sol iç boşluk (px)',ks:[3]}];
const padFields=PADS.map(d=>({d,f:lenField(padBox,d.id,tx(d.label),tx(d.title),l=>pad(l,d.ks[0]),(l,v)=>setPad(d.ks,v))}));
let padEach=false;
$('#alPadEach').addEventListener('change',e=>{padEach=e.target.checked;syncAll();});

/* ---------- constraints: what stays put when the parent (a frame, or the board) changes size (render/item-layout.js);
   setting one keeps the item where it is (its ref becomes the parent's current size: syncRefs) */
const consSel={h:$('#consH'),v:$('#consV')};
Object.entries(consSel).forEach(([ax,sel])=>sel.addEventListener('change',()=>{const i=selItem();if(!i)return;
  const c=Object.assign({},i.cons||{});if(sel.value)c[ax]=sel.value;else delete c[ax];
  if(c.h||c.v)i.cons=c;else{delete i.cons;delete i.ref;}
  after();}));
// min / max size (board px; 0 or empty: none)
const mmField=(id,label,title,k)=>add($('#mmGrid'),{id,label,title,min:0,
  get:()=>{const i=selItem();return i&&i[k]!=null?round(i[k]*BW()):null;},
  set:v=>{const i=selItem();if(!i||typeof v!=='number')return;if(v<=0)delete i[k];else i[k]=+(v/BW()).toFixed(5);after();}});
mmField('nf-wmin',tx('Min G'),tx('En küçük genişlik (px)'),'wMin');mmField('nf-wmax',tx('Maks G'),tx('En büyük genişlik (px)'),'wMax');
const hMin=mmField('nf-hmin',tx('Min Y'),tx('En küçük yükseklik (px)'),'hMin'),hMax=mmField('nf-hmax',tx('Maks Y'),tx('En büyük yükseklik (px)'),'hMax');
// wrap (rows): children that do not fit go to the next line, cgap apart
$('#alWrap').addEventListener('change',e=>setL({wrap:e.target.checked||undefined}));
lenField($('#alCgap'),'nf-cgap',tx('Satır aralığı@wrap'),tx('Sarılan satırlar arası boşluk (px)'),l=>l.cgap??l.gap??0,(l,v)=>setL({cgap:+v.toFixed(5)})).el.classList.add('wide');

/* ---------- frame look */
$('#frFillOn').addEventListener('change',e=>{const i=selItem();if(isFrame(i)){i.fillOn=e.target.checked;if(!i.fill)i.fill='#ffffff';after();}});
$('#frFill').addEventListener('input',e=>{const i=selItem();if(isFrame(i)){i.fill=e.target.value;i.fillOn=true;renderItems();}});
add($('#frGrid'),{id:'nf-rad',label:tx('Köşe'),title:tx('Köşe yarıçapı (px)'),min:0,get:()=>{const i=selItem();return isFrame(i)?round((i.radius||0)*BW()):null;},
  set:v=>{const i=selItem();if(isFrame(i)&&typeof v==='number'){i.radius=+(Math.max(0,v)/BW()).toFixed(5);after();}}}).el.classList.add('wide');
$('#frClip').addEventListener('change',e=>{const i=selItem();if(isFrame(i)){i.clip=e.target.checked;after();}});
// stroke (inside the edge) and drop shadow (render/items-paint.js); lengths in board px, stored as fractions
const lookOf=(i,k)=>i[k]??FRAME_LOOK[k];
$('#frStrokeOn').addEventListener('change',e=>{const i=selItem();if(isFrame(i)){i.strokeOn=e.target.checked;after();}});
$('#frStroke').addEventListener('input',e=>{const i=selItem();if(isFrame(i)){i.stroke=e.target.value;i.strokeOn=true;renderItems();}});
$('#frShadowOn').addEventListener('change',e=>{const i=selItem();if(isFrame(i)){i.shadowOn=e.target.checked;after();}});
$('#frShadow').addEventListener('input',e=>{const i=selItem();if(isFrame(i)){i.shadowColor=e.target.value;i.shadowOn=true;renderItems();}});
const lookField=(box,id,label,title,k,min,wide)=>{const f=add(box,{id,label,title,min,
  get:()=>{const i=selItem();return isFrame(i)?round(lookOf(i,k)*BW()):null;},
  set:v=>{const i=selItem();if(isFrame(i)&&typeof v==='number'){i[k]=+((min==null?v:Math.max(min,v))/BW()).toFixed(6);after();}}});
  if(wide)f.el.classList.add('wide');return f;};
lookField($('#frStrokeGrid'),'nf-sw',tx('Kalınlık'),tx('Kenarlık kalınlığı (px)'),'strokeW',0,true);
const shGrid=$('#frShadowGrid');
lookField(shGrid,'nf-shx','X',tx('Gölgenin yatay kayması (px)'),'shadowX',null);
lookField(shGrid,'nf-shy','Y',tx('Gölgenin dikey kayması (px)'),'shadowY',null);
lookField(shGrid,'nf-shb',tx('Bulanıklık'),tx('Gölgenin bulanıklığı (px)'),'shadowBlur',0);
add(shGrid,{id:'nf-sho',label:tx('Opaklık'),title:tx('Gölgenin opaklığı (%)'),min:0,max:100,
  get:()=>{const i=selItem();return isFrame(i)?Math.round(lookOf(i,'shadowOpacity')*100):null;},
  set:v=>{const i=selItem();if(isFrame(i)&&typeof v==='number'){i.shadowOpacity=Math.min(100,Math.max(0,v))/100;after();}}});

/* ---------- sync */
onSyncUI(()=>{
  const i=selItem();if(!i)return;
  const fr=isFrame(i),flow=inFlow(state.items,i),p=parentOf(state.items,i),l=fr?lay(i):null;
  fields.forEach(f=>f.sync());
  W_.sel.value=wModeOf(i);H_.sel.value=fr?hModeOf(i):'hug';H_.sel.disabled=!fr;
  [...W_.sel.options].forEach(o=>{o.disabled=o.value==='hug'&&isImage(i);});
  $('#flowNote').hidden=!flow;$('#absRow').hidden=!(p&&lay(p).dir!=='none');$('#centerRow').hidden=flow;
  $$('#itemAbs button').forEach(b=>b.setAttribute('aria-pressed',String((b.dataset.v==='abs')===!!i.abs)));
  $('#alSec').hidden=!fr;$('#frameSec').hidden=!fr;
  $('#consRow').hidden=flow;consSel.h.value=(i.cons&&i.cons.h)||'';consSel.v.value=(i.cons&&i.cons.v)||'';
  hMin.el.hidden=hMax.el.hidden=!fr;
  if(fr){
    $$('#alDir button').forEach(b=>b.setAttribute('aria-pressed',String(b.dataset.v===l.dir)));
    $('#alBody').hidden=l.dir==='none';
    const row=l.dir==='row',mi=POS.indexOf(l.justify==='between'?(l._main||'start'):l.justify),ci=POS.indexOf(l.align==='stretch'?(l._cross||'start'):l.align);
    grid.querySelectorAll('button').forEach(b=>{const r=+b.dataset.r,c=+b.dataset.c,on=(row?c:r)===mi&&(row?r:c)===ci;b.setAttribute('aria-pressed',String(on));});
    grid.dataset.dir=l.dir;
    $('#alBetween').checked=l.justify==='between';$('#alStretch').checked=l.align==='stretch';
    $('#alWrapRow').hidden=l.dir!=='row';$('#alWrap').checked=!!l.wrap;$('#alCgap').hidden=!(l.dir==='row'&&l.wrap);
    padFields.forEach(({d,f})=>{f.el.hidden=padEach?!!d.both:!d.both;});$('#alPadEach').checked=padEach;
    $('#frFillOn').checked=i.fillOn!==false&&!!i.fill;$('#frFill').value=i.fill||'#ffffff';$('#frClip').checked=!!i.clip;
    $('#frStrokeOn').checked=!!i.strokeOn;$('#frStroke').value=lookOf(i,'stroke');$('#frStrokeGrid').hidden=!i.strokeOn;
    $('#frShadowOn').checked=!!i.shadowOn;$('#frShadow').value=lookOf(i,'shadowColor');shGrid.hidden=!i.shadowOn;
  }
});
