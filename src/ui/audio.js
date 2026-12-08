import {fileTime,gainAt} from '../export/audio.js';
import {AUDIO_MAX_MB,isAudioFile,loadAudio} from '../io/audio.js';
import {state} from '../state/state.js';
import {A} from './animate.js';
import {doc,emitBoards,hasBoard,onBoards} from './boards.js';
import {icon} from './icons.js';
import {SEQ} from './sequence.js';
import {toast} from './toast.js';
import {fmt,t as tx} from '../lang.js';
import {$} from '../util.js';

/* Music for the video (Canlandır): one audio file for the document (doc.audio = {asset (io/audio.js), name, vol,
   start (seconds into the file), fadeIn, fadeOut, loop}; ui/boards.js keeps it with the document), set in a popover
   from the timeline bar's note button. It plays along while the board's animation or the sequence plays (the board's
   time or the sequence's time from the start of the music), with the same volume and fades the export mixes in
   (export/audio.js gainAt / fileTime): a video export, MP4 or WebM, gets it as a track. */
const btn=$('#tlAudio');
const audio=new Audio();audio.preload='auto';
let pop=null;

/* ---------- playback alongside the timeline */
let raf=0,lastSrc=null;
function playingNow(){
  if(SEQ.playing())return {t:SEQ.time(),dur:SEQ.total()};
  if(A.playing)return {t:A.t,dur:state.anim.dur};
  return null;
}
function tick(){
  raf=requestAnimationFrame(tick);
  const a=doc.audio,p=a&&a.asset?playingNow():null;
  if(!p){if(!audio.paused)audio.pause();return;}
  if(lastSrc!==a.asset.src){audio.src=a.asset.src;lastSrc=a.asset.src;}
  const x=fileTime(a,p.t);
  if(x===null){if(!audio.paused)audio.pause();return;}
  audio.volume=Math.min(1,gainAt(a,p.t,p.dur));
  // follow the clock: a seek when it drifts (a loop, scrubbing, a board switch), else let it play
  if(Math.abs(audio.currentTime-x)>.15)audio.currentTime=x;
  if(audio.paused)audio.play().catch(()=>{});
}
const run=()=>{if(doc.audio&&!raf)raf=requestAnimationFrame(tick);else if(!doc.audio&&raf){cancelAnimationFrame(raf);raf=0;audio.pause();}};
onBoards(()=>{run();sync();});

/* ---------- the popover */
const fmtS=v=>fmt(Math.round(v*10)/10,1);
function sync(){
  if(!btn)return;btn.classList.toggle('on',!!doc.audio);btn.disabled=!hasBoard();
  const lbl=doc.audio?tx('Müzik: {n}',{n:doc.audio.name||doc.audio.asset.name||''}):tx('Müzik ekle');
  btn.setAttribute('aria-label',lbl);btn.querySelector('.tip').textContent=lbl;
  if(pop)draw();
}
const changed=()=>{emitBoards();sync();};
async function pick(file){
  if(!isAudioFile(file)){toast(tx('Bu bir ses dosyası değil. MP3, M4A, WAV, OGG ya da FLAC seç.'));return;}
  if(file.size>AUDIO_MAX_MB*2**20){toast(tx('Ses dosyası {n} MB\'tan büyük olamaz.',{n:AUDIO_MAX_MB}));return;}
  try{
    const asset=await loadAudio(file,file.name),old=doc.audio;
    doc.audio={asset,name:file.name.replace(/\.[a-z0-9]+$/i,''),vol:old?old.vol:1,start:0,fadeIn:old?old.fadeIn:0,fadeOut:old?old.fadeOut:.8,loop:old?old.loop:true};
    changed();run();
  }catch(e){toast(tx('Ses dosyası açılamadı.'));}
}
// [field, label, min, max, step, format]; the volume is typed in percent
const FIELDS=[['vol','Ses düzeyi',0,1.5,.05,v=>Math.round(v*100)+'%'],['start','Başlangıç@audio',0,600,.1,v=>fmtS(v)+' '+tx('sn')],['fadeIn','Açılış@fade',0,10,.1,v=>fmtS(v)+' '+tx('sn')],['fadeOut','Kapanış',0,10,.1,v=>fmtS(v)+' '+tx('sn')]];
function draw(){
  const a=doc.audio;
  pop.innerHTML='<div class="ap-head"><b>'+tx('Müzik')+'</b><span class="grow"></span><button class="ib sm" type="button" data-a="close" aria-label="'+tx('Kapat')+'">'+icon('close-circle',14)+'</button></div>'+
    (a?'<div class="ap-file"><span class="nm"></span><span class="d"></span></div>'+
      FIELDS.map(([k,l,,,,f])=>'<label class="row"><span class="lbl">'+tx(l)+'</span><input type="text" data-k="'+k+'" inputmode="decimal" spellcheck="false" value="'+f(a[k]??0)+'" aria-label="'+tx(l)+'"></label>').join('')+
      '<label class="row"><span class="lbl">'+tx('Döngü')+'</span><label class="switch"><input type="checkbox" data-k="loop"'+(a.loop?' checked':'')+' aria-label="'+tx('Müzik videodan kısaysa başa dönsün')+'"><span></span></label></label>'+
      '<p class="hint-sm">'+tx('Oynatırken çalar; MP4 ve WebM dışa aktarımına ses olarak girer (GIF sessiz).')+'</p>'+
      '<div class="row ap-acts"><button class="btn sm" type="button" data-a="pick">'+tx('Değiştir…')+'</button><button class="btn sm danger" type="button" data-a="rm">'+tx('Kaldır')+'</button></div>'
     :'<p class="hint-sm">'+tx('Videoya bir müzik ekle: oynatırken çalar, MP4 ve WebM dosyasına girer.')+'</p><button class="btn sm primary full" type="button" data-a="pick">'+tx('Ses dosyası seç…')+'</button>')+
    '<input type="file" accept="audio/*,.mp3,.m4a,.aac,.wav,.ogg,.opus,.flac" hidden>';
  if(a){pop.querySelector('.nm').textContent=a.asset.name||a.name;pop.querySelector('.d').textContent=a.asset.duration?fmtS(a.asset.duration)+' '+tx('sn'):'';}
  const file=pop.querySelector('input[type="file"]');
  file.addEventListener('change',()=>{const f=file.files[0];file.value='';if(f)pick(f);});
  pop.querySelectorAll('[data-a]').forEach(b=>b.addEventListener('click',()=>{const k=b.dataset.a;
    if(k==='close')close();else if(k==='pick')file.click();else if(k==='rm'){doc.audio=null;changed();run();}}));
  pop.querySelectorAll('input[data-k]').forEach(inp=>{
    const k=inp.dataset.k;
    if(k==='loop'){inp.addEventListener('change',()=>{doc.audio.loop=inp.checked;changed();});return;}
    const [,,lo,hi,step,f]=FIELDS.find(x=>x[0]===k);
    const set=v=>{if(!Number.isFinite(v))return;doc.audio[k]=Math.round(Math.max(lo,Math.min(hi,v))/step)*step;inp.value=f(doc.audio[k]);changed();};
    inp.addEventListener('change',()=>set(parseFloat(inp.value.replace(',','.'))/(k==='vol'?100:1)));
    inp.addEventListener('keydown',e=>{e.stopPropagation();
      if(e.key==='ArrowUp'||e.key==='ArrowDown'){e.preventDefault();set((doc.audio[k]??0)+(e.key==='ArrowUp'?1:-1)*step*(e.shiftKey?10:1));}
      else if(e.key==='Enter'){e.preventDefault();inp.blur();}});
    inp.addEventListener('focus',()=>inp.select());
  });
  place();
}
function place(){
  const r=btn.getBoundingClientRect();pop.style.left=Math.max(8,Math.min(innerWidth-pop.offsetWidth-8,r.left))+'px';
  pop.style.top=Math.max(8,r.top-pop.offsetHeight-8)+'px';
}
function open(){
  if(pop){close();return;}
  pop=document.createElement('div');pop.className='menu audio-pop';pop.setAttribute('role','dialog');pop.setAttribute('aria-label',tx('Müzik'));
  document.body.appendChild(pop);btn.setAttribute('aria-expanded','true');draw();
  setTimeout(()=>{addEventListener('pointerdown',outside,true);addEventListener('keydown',esc,true);},0);
}
function close(){
  if(!pop)return;pop.remove();pop=null;btn.setAttribute('aria-expanded','false');
  removeEventListener('pointerdown',outside,true);removeEventListener('keydown',esc,true);
}
const outside=e=>{if(pop&&!pop.contains(e.target)&&!btn.contains(e.target))close();};
const esc=e=>{if(e.key==='Escape'&&pop){e.preventDefault();e.stopPropagation();close();btn.focus();}};
if(btn){btn.addEventListener('click',open);sync();}

export {open as openAudio,pick as setAudioFile};
