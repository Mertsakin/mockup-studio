import {buildRT,rebuild} from '../devices/runtime.js';
import {scrollScreen,setScreenTexture,updateChrome} from '../devices/screen.js';
import {followVideos,playVideos,setVideoClock,showFrames,videoDevices} from '../devices/video.js';
import {fromProjectFile,restore} from '../io/project.js';
import {renderNow,setFirstSamples,startLoop} from '../render/accumulation.js';
import {gradCss,paintGradient} from '../render/backgrounds.js';
import {applyMix} from '../render/mix.js';
import {blendFrames,needsB} from '../render/seq-blend.js';
import {paintItems} from '../render/items-paint.js';
import {addFontFace,fontsReady,onFont,setTextLang} from '../render/text.js';
import {canvas,renderer,req,setCrop} from '../render/renderer.js';
import {applyTransform,camDist} from '../render/transform.js';
import {designT,driveOf,valuesAt} from '../state/anim.js';
import {camOf,devsMatch,devsOf,easeOf,flyOk,layoutSeq,lightsMatch,lightsOf,mixCam,mixList,normalizeSeq,seqAt,seqTotal} from '../state/sequence.js';
import {state,view} from '../state/state.js';

/* The embed player: one artboard of a project file, drawn by the studio's own core (devices, lights, PCSS
   shadows, progressive rendering), without the editor. It runs inside an iframe (embed/mockup-view.js makes it),
   so every embed has its own copy of the core's singletons and nothing of the host page's CSS.

   Parameters (query string): src (project file), board (artboard name or index, default: the active one), mode,
   range (degrees the mouse / drag may turn, default 14), bg: scene | transparent. The host page's loader sends the
   page's scroll progress and the pointer as messages ({mockup: 'scroll', p} with p 0..1 while the embed crosses the
   viewport; {mockup: 'pointer', x, y} in -1..1).
   Drivers: each animated layer may say what plays it (o.drive, state/anim.js: 'time' loops on the clock, 'scroll'
   follows the page); a layer without one follows the mode (loop: time, scroll: scroll, otherwise it stays as designed).
   So one embed can loop a text effect while the camera follows the page.
   seq=1: the project's sequence (doc.sequence, state/sequence.js) instead of one board: its boards play one after
   another with their transitions, on the clock (or, with mode scroll, the page's scroll through the whole sequence).
   A board comes up with restore(); inside a transition's window the outgoing frame is frozen (captureFrame: the
   background, both item canvases and the 3D view) and blended over the incoming one in a canvas on top
   (render/seq-blend.js, as the studio does); a camera flight mixes the two boards' cameras (render/mix.js). */
const q=new URLSearchParams(location.search);
// mode: one of still | mouse | drag | scroll | loop, or two joined with '+' (a raw '+' in a query string reads as a
// space, so spaces and commas split too; mouse+scroll: the pointer tilts the scene while the page's scroll plays the
// animation; mouse+loop)
const mode=q.get('mode')||'mouse',MODES=new Set(mode.split(/[+ ,]+/)),has=k=>MODES.has(k),range=+q.get('range')||14,bgMode=q.get('bg')||'scene';

let base=null;  // the camera as designed; interaction adds to it
let t0=0;  // when the scene came up (the videos' clock starts there)
const off={ry:0,rx:0},want={ry:0,rx:0};
let zoom=1,fitK=1;  // the designed Yakınlık (or the animated one) and the embed's framing factor on it

// the artboard's shape as designed
function boardAspect(){
  if(state.ratio==='custom')return state.customW/state.customH;
  const [a,b]=String(state.ratio||'4:5').split(':').map(Number);return a/b||.8;
}
/* The embed may have any shape. The studio frames the composition to fill the artboard; here the artboard's
   designed area always fits inside the embed: a wider embed shows more of the background at the sides, a narrower
   one moves the camera back. Done as a factor on Yakınlık, so the camera, lens and animation stay the studio's. */
function size(){
  const w=innerWidth,h=innerHeight,pr=Math.min(devicePixelRatio||1,1.5);
  renderer.setPixelRatio(pr);renderer.setSize(w,h,false);setCrop(null);
  const Ae=w/h,Ab=boardAspect();
  state.scene.zoom=zoom;view.aspect=Ab;const dB=camDist();view.aspect=Ae;const dE=camDist();
  fitK=dE/(dB*(Ae<Ab?Ab/Ae:1));
  state.scene.zoom=zoom*fitK;applyTransform();drawItems();
}
function paintBg(){
  const el=document.getElementById('bg');
  el.style.background=bgMode==='transparent'?'':state.bg==='solid'?state.solid:state.bg==='gradient'?gradCss(state):
    state.bg==='image'&&state.bgImg?'center/cover no-repeat url("'+state.bgImg.src+'")':'';
}
/* The 2D items (images, text, frames) on two canvases, behind and in front of the 3D view, inside the artboard's
   rectangle (the designed area, centred in the embed as the 3D framing keeps it; render/items-paint.js, the same
   painting as the studio's export). They stay on the page plane: the camera moving does not move them. t: the
   time for text effects and item tracks (null: as designed). */
const back=document.getElementById('itemsBack'),front=document.getElementById('itemsFront');
let itemT=null;  // a time, or it => its time (items on different drivers)
function boardRect(){
  const w=innerWidth,h=innerHeight,Ab=boardAspect();
  return w/h>=Ab?{x:(w-h*Ab)/2,y:0,w:h*Ab,h}:{x:0,y:(h-w/Ab)/2,w,h:w/Ab};
}
function drawItems(){
  const has=state.items.length>0;back.hidden=front.hidden=!has;if(!has)return;
  const pr=Math.min(devicePixelRatio||1,2),r=boardRect();
  for(const [c,f] of [[back,false],[front,true]]){
    const W=Math.round(innerWidth*pr),H=Math.round(innerHeight*pr);if(c.width!==W||c.height!==H){c.width=W;c.height=H;}
    const g=c.getContext('2d');g.setTransform(1,0,0,1,0,0);g.clearRect(0,0,W,H);
    g.setTransform(pr,0,0,pr,r.x*pr,r.y*pr);paintItems(g,r.w,r.h,f,itemT);
  }
}
onFont(drawItems);

// what plays a layer: its own driver, else the mode's (null: stays as designed)
const modeDrive=()=>has('loop')?'time':has('scroll')?'scroll':null;
const drv=o=>SQ?'seq':driveOf(o)||modeDrive();
const all=()=>[state.scene,...state.devices,...state.lights,...state.items];
const animated=o=>!!(o.tracks&&Object.keys(o.tracks).length)||!!(o.fx&&(o.fx.in||o.fx.out||o.fx.loop));
// is anything played by this driver?
const driven=k=>all().some(o=>animated(o)&&drv(o)===k);
const clocks={time:null,scroll:null,seq:null};
// the layers on driver k at time t of the artboard's animation (camera, devices, lights, 2D items)
function at(k,t){
  clocks[k]=t;
  for(const o of all()){
    if(!o.tracks||drv(o)!==k)continue;const v=valuesAt(o,t);
    for(const p in v){if(p==='scroll'){if(Math.abs(o.scroll-v[p])>1e-6)scrollScreen(o,v[p]);}else o[p]=v[p];}
    if(o===state.scene&&'zoom' in v){zoom=state.scene.zoom;state.scene.zoom=zoom*fitK;}
  }
  if(state.items.length){itemT=it=>{const d=drv(it);return d?clocks[d]:null;};drawItems();}
  if(base&&drv(state.scene)===k){base.ry=state.scene.ry;base.rx=state.scene.rx;}
}

/* Samples in a moving frame: one sample shows the PCSS shadows' pattern while the scene never stops (mouse, scroll,
   loop), so a moving frame takes several, as many as fit the frame time (measured, 1-4). */
let last=0,slow=0,moving=0;
function budget(now){
  const dt=last?now-last:16;last=now;
  if(!moving)return;
  slow=slow*.9+dt*.1;  // smoothed frame time
  const n=slow>28?1:slow>22?2:slow>18?3:4;setFirstSamples(n);
}
/* Screen videos (devices/video.js does the timing): they play muted on the artboard's clock; in 'loop' that clock
   also drives the animation, in 'scroll' the page does (a seek per change), with reduced motion the poster frame
   stays. The screen is redrawn every frame while one plays. */
let vt=0,videos=false;
const clockT=()=>vt;
function startVideos(){
  videos=videoDevices().length>0;if(!videos)return;
  if(reduced){showFrames(designT);return;}  // no clock: each screen's design (poster) frame
  setVideoClock(clockT);
  if(!has('scroll')){vt=0;playVideos(0);}
}
/* ---------- the sequence */
let SQ=null;  // {doc, L, total, cur (board id shown), win (clip index of the open window), frozen, over, og}
const boardOf=id=>SQ.doc.boards.find(b=>b.id===id);
function showSeqBoard(id){
  if(SQ.cur===id)return;SQ.cur=id;
  restore(boardOf(id).snap);state.selected=null;state.selLight=null;state.showDome=false;state.markers=false;
  zoom=state.scene.zoom;paintBg();size();base={ry:state.scene.ry,rx:state.scene.rx};
  state.items.forEach(it=>{if(it.img&&!it.img.complete)it.img.addEventListener('load',drawItems,{once:true});});
}
// what the embed shows now, as one canvas: the background, the items behind, the 3D view (made current), the items in front
function captureFrame(){
  renderNow(2);
  const W=canvas.width,H=canvas.height,c=document.createElement('canvas');c.width=W;c.height=H;const g=c.getContext('2d');
  if(bgMode!=='transparent'){
    if(state.bg==='solid'){g.fillStyle=state.solid;g.fillRect(0,0,W,H);}
    else if(state.bg==='gradient')paintGradient(g,W,H,state);
    else if(state.bg==='image'&&state.bgImg&&state.bgImg.complete){const i=state.bgImg,k=Math.max(W/i.naturalWidth,H/i.naturalHeight);g.drawImage(i,(W-i.naturalWidth*k)/2,(H-i.naturalHeight*k)/2,i.naturalWidth*k,i.naturalHeight*k);}
  }
  for(const el of [back,canvas,front])if(!el.hidden)g.drawImage(el,0,0,W,H);
  return c;
}
function overlayCanvas(){
  if(!SQ.over){const o=document.createElement('canvas');o.id='seqOver';o.style.cssText='position:fixed;inset:0;width:100%;height:100%;pointer-events:none';o.hidden=true;document.body.appendChild(o);SQ.over=o;SQ.og=o.getContext('2d');}
  if(SQ.over.width!==canvas.width||SQ.over.height!==canvas.height){SQ.over.width=canvas.width;SQ.over.height=canvas.height;}
  return SQ.og;
}
function coverLive(v){for(const el of [document.getElementById('bg'),back,canvas,front])el.style.opacity=v?'0':'';}
function seqFrame(t){
  const f=seqAt(SQ.L,t);if(!f)return;
  const inWin=!!(f.b&&f.tr&&f.tr.kind!=='cut');
  if(SQ.win!==null&&(!inWin||SQ.win!==f.clip)){SQ.win=null;SQ.frozen=null;if(SQ.over)SQ.over.hidden=true;coverLive(false);}
  if(!inWin){showSeqBoard(f.a.board);at('seq',f.a.t);return;}
  if(SQ.win!==f.clip){showSeqBoard(f.a.board);at('seq',f.a.t);applyTransform();SQ.frozen=captureFrame();SQ.win=f.clip;}
  showSeqBoard(f.b.board);at('seq',f.b.t);
  const tr=f.tr,e=easeOf(tr)(f.u),a=boardOf(f.a.board).snap,b=boardOf(f.b.board).snap;
  if(tr.kind==='fly'&&flyOk(a,b)){
    const mix={cam:mixCam(camOf(a,f.a.t),camOf(b,f.b.t),e)};
    if(devsMatch(a,b))mix.devs=mixList(devsOf(a,f.a.t),devsOf(b,f.b.t),e);
    if(lightsMatch(a,b))mix.lights=mixList(lightsOf(a,f.a.t),lightsOf(b,f.b.t),e);
    zoom=mix.cam.zoom;mix.cam.zoom=zoom*fitK;applyMix(mix);base={ry:state.scene.ry,rx:state.scene.rx};
  }
  const own=needsB(tr.kind),g=overlayCanvas(),cur=own?captureFrame():null;
  g.setTransform(1,0,0,1,0,0);g.clearRect(0,0,SQ.over.width,SQ.over.height);
  blendFrames(g,0,0,SQ.over.width,SQ.over.height,SQ.frozen,cur,tr,e);
  SQ.over.hidden=false;coverLive(own);
}
// one frame of interaction: eases the offset towards its target and turns the camera by it
function tick(now){
  requestAnimationFrame(tick);
  budget(now||performance.now());
  if(!base)return;
  const dur=state.anim.dur||5,sec=(now||performance.now())/1000;
  const looping=SQ?!has('scroll')&&!reduced:driven('time');
  if(SQ){if(looping)seqFrame(sec%SQ.total);}
  else if(looping)at('time',sec%dur);
  if(videos&&!reduced&&!has('scroll')){vt=has('loop')?sec%dur:sec-t0;followVideos(vt);req();moving=8;}
  const k=.12;let moved=false;
  for(const a of ['ry','rx']){const d=want[a]-off[a];if(Math.abs(d)>.01){off[a]+=d*k;moved=true;}}
  moving=moved||looping?8:Math.max(0,moving-1);  // a few frames of grace after moving stops
  if(!moving)setFirstSamples(1);
  if(moved||looping){state.scene.ry=base.ry+off.ry;state.scene.rx=base.rx+off.rx;applyTransform();}
}
const reduced=matchMedia('(prefers-reduced-motion: reduce)').matches;
function pointer(x,y){if(reduced)return;want.ry=x*range;want.rx=-y*range*.5;}
function scrolled(p){
  if(reduced)return;
  const t=Math.max(0,Math.min(1,p))*(state.anim.dur||5);
  if(videos&&has('scroll')){vt=t;showFrames(t);}  // screen videos follow the mode
  if(SQ){if(has('scroll')){seqFrame(Math.max(0,Math.min(1,p))*SQ.total);state.scene.ry=base.ry+off.ry;state.scene.rx=base.rx+off.rx;moving=8;applyTransform();}return;}
  if(driven('scroll')){at('scroll',t);state.scene.ry=base.ry+off.ry;state.scene.rx=base.rx+off.rx;moving=8;applyTransform();}
  else if(has('scroll')&&!videos&&!driven('time'))want.ry=(p-.5)*2*range*2;  // nothing to play: the scene turns as the page scrolls
}

// pointer inside the frame (the loader's messages cover the whole page)
if(has('mouse'))canvas.addEventListener('pointermove',e=>pointer(e.clientX/innerWidth*2-1,e.clientY/innerHeight*2-1));
if(has('drag')){
  let d=null;
  canvas.addEventListener('pointerdown',e=>{d={x:e.clientX,ry:want.ry};canvas.setPointerCapture(e.pointerId);canvas.classList.add('drag');});
  canvas.addEventListener('pointermove',e=>{if(d)want.ry=Math.max(-range*3,Math.min(range*3,d.ry+(e.clientX-d.x)*.4));});
  const end=()=>{d=null;canvas.classList.remove('drag');};canvas.addEventListener('pointerup',end);canvas.addEventListener('pointercancel',end);
}else canvas.classList.add('still');
addEventListener('message',e=>{const m=e.data;if(!m||typeof m!=='object')return;
  if(m.mockup==='pointer'&&has('mouse'))pointer(m.x,m.y);
  else if(m.mockup==='scroll'&&(has('scroll')||driven('scroll')))scrolled(m.p);});
addEventListener('resize',size);

async function load(){
  const src=q.get('src');if(!src)throw new Error('src yok');
  const doc=await fromProjectFile(await (await fetch(src)).blob());
  const b=doc.boards.find(x=>x.name===q.get('board'))||doc.boards[+q.get('board')-1]||doc.boards.find(x=>x.id===doc.active)||doc.boards[0];
  (doc.fonts||[]).forEach(f=>addFontFace(f.family,f.data));  // fonts uploaded in the studio travel with the file
  setTextLang(doc.lang||null,(doc.langFonts||{})[doc.lang]||null);  // the shown language's font and direction
  // seq=1 and a sequence: its boards in turn (the first clip's comes up first)
  const sq=q.get('seq')==='1'&&doc.sequence?normalizeSeq(doc.sequence,id=>doc.boards.some(x=>x.id===id),id=>{const x=doc.boards.find(y=>y.id===id);return (x&&x.snap.state.anim&&x.snap.state.anim.dur)||5;}):null;
  if(sq&&sq.clips.length){
    const durOf=id=>doc.boards.find(y=>y.id===id).snap.state.anim.dur||5,L=layoutSeq(sq,durOf);
    SQ={doc,L,total:seqTotal(L),cur:null,win:null,frozen:null,over:null,og:null};
  }
  restore((SQ?boardOf(SQ.L[0].board):b).snap);if(SQ)SQ.cur=SQ.L[0].board;
  state.selected=null;state.selLight=null;state.showDome=false;state.markers=false;
  zoom=state.scene.zoom;paintBg();size();
  if(state.items.length){
    // image items may still be decoding: draw again as each arrives
    state.items.forEach(it=>{if(it.img&&!it.img.complete)it.img.addEventListener('load',drawItems,{once:true});});
    await fontsReady(state.items);drawItems();
  }
  base={ry:state.scene.ry,rx:state.scene.rx};
  t0=performance.now()/1000;startVideos();
  // fonts for the laptop's key legends and the browser bar arrive late: redraw like the studio does
  if(document.fonts&&document.fonts.ready)document.fonts.ready.then(()=>{state.devices.forEach(d=>{if(d.type==='laptop'){rebuild(d,false);return;}if(!d.img)setScreenTexture(d);if(d.type==='browser')updateChrome(d);});});
  // ready once the first frame is on the canvas (the loader fades the poster out then)
  requestAnimationFrame(()=>requestAnimationFrame(()=>parent.postMessage({mockup:'ready'},'*')));
}
state.devices.forEach(buildRT);
startLoop();tick();
load().catch(e=>{console.error('Mockup yüklenemedi:',e);document.body.dataset.error=String(e.message||e);});
