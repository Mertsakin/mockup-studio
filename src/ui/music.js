import {volAt} from '../export/audio.js';
import {AUDIO_MAX_MB,isAudioFile,loadAudio} from '../io/audio.js';
import {applyTransform} from '../render/transform.js';
import {interp,keyIn} from '../state/anim.js';
import {musicFade,musicFileTime,musicLen,newMusic} from '../state/music.js';
import {state} from '../state/state.js';
import {A,setMode} from './animate.js';
import {doc,emitBoards,ensureBoard,hasBoard,onBoards} from './boards.js';
import {onAudioDrop} from './image-input.js';
import {SEQ} from './sequence.js';
import {makeSlider,syncSliders} from './sliders.js';
import {onSyncUI,syncAll} from './sync.js';
import {toast} from './toast.js';
import {setUi,ui} from './ui-state.js';
import {fmt,t as tx} from '../lang.js';
import {$} from '../util.js';

/* Music layers (state/music.js): an artboard's own (state.music, rows of its timeline like the devices: a bar for the
   span, volume keys) and the sequence's (doc.music, lanes under the Sıra strip, in sequence time). Any number of them.
   - Adding: the timeline bar's note button (or audio files dropped on the studio) adds a layer per file, to the board,
     or to the sequence while the Sıra view is shown; the new layer is selected.
   - The inspector (#inspMusic, ui.kind 'music'; ui.musicSeq for a sequence layer): name, file, volume (keyed in
     Canlandır like any value: the ◆ and "Anahtar kare"), start, offset into the file, length, fades, loop, mute.
     A sequence layer's volume keys are in sequence time and are written here (the board recorder does not see it).
   - Playback: while the board's animation or the sequence plays, every audible layer plays in step with the clock
     (an <audio> per layer through a gain node: volume above 100 %), corrected when it drifts 0.15 s. The video export
     mixes the same layers the same way (export/audio.js mixTracks). */
const list=()=>ui.musicSeq?doc.music:state.music;
const selMusic=()=>ui.kind==='music'?(list()||[]).find(m=>m.id===ui.music)||null:null;

/* ---------- adding */
async function addMusicFiles(files,toSeq){
  const fs=[...files].filter(isAudioFile);if(!fs.length){toast(tx('Bu bir ses dosyası değil. MP3, M4A, WAV, OGG ya da FLAC seç.'));return;}
  const seq=toSeq??SEQ.active();if(!seq)ensureBoard();
  let last=null;
  for(const f of fs){
    if(f.size>AUDIO_MAX_MB*2**20){toast(tx('Ses dosyası {n} MB\'tan büyük olamaz.',{n:AUDIO_MAX_MB}));continue;}
    try{const asset=await loadAudio(f,f.name);last=newMusic(asset,f.name.replace(/\.[a-z0-9]+$/i,''),{start:seq?0:Math.max(0,Math.min(A.t,state.anim.dur-.1))});
      (seq?doc.music:state.music).push(last);}
    catch(e){toast(tx('Ses dosyası açılamadı.'));}
  }
  if(!last)return;
  if(!seq&&ui.mode!=='animate')setMode('animate');
  setUi({kind:'music',music:last.id,musicSeq:!!seq});emitBoards();syncAll();
  toast(fs.length>1?tx('{n} müzik katmanı eklendi',{n:fs.length}):tx('{n} eklendi',{n:last.name}));
}
const picker=document.createElement('input');picker.type='file';picker.multiple=true;picker.accept='audio/*,.mp3,.m4a,.aac,.wav,.ogg,.opus,.flac';picker.hidden=true;document.body.appendChild(picker);
picker.addEventListener('change',()=>{const fs=[...picker.files];picker.value='';if(fs.length)addMusicFiles(fs);});
const btn=$('#tlAudio');
if(btn)btn.addEventListener('click',()=>{if(!hasBoard()&&!SEQ.active()){ensureBoard();}picker.click();});
function removeMusic(m){const l=list(),i=l.indexOf(m);if(i<0)return;l.splice(i,1);setUi({kind:'board'});emitBoards();syncAll();}

onAudioDrop(fs=>addMusicFiles(fs));

/* ---------- the inspector */
const fSec=v=>fmt(Math.round(v*100)/100,2)+' '+tx('sn');
// volume (its ◆ comes from timeline.js SLIDER.music), then the timing
makeSlider($('#musicSliders'),{id:'mu-vol',k:'vol',l:tx('Ses düzeyi'),w:1,min:0,max:1.5,step:.01,reset:1,f:v=>Math.round(v*100)+'%',after:seqVolEdit},selMusic);
makeSlider($('#musicSliders'),{id:'mu-start',k:'start',l:tx('Başlangıç@music'),s:tx('Başla'),min:0,max:600,step:1/30,reset:0,f:fSec,after:emitBoards},selMusic);
makeSlider($('#musicSliders'),{id:'mu-in',k:'in',l:tx('Dosyada başlangıç'),s:tx('Dosyada'),min:0,max:3600,step:.1,reset:0,f:fSec,after:emitBoards},selMusic);
makeSlider($('#musicSliders'),{id:'mu-len',k:'len',l:tx('Uzunluk (0: sonuna kadar)'),s:tx('Uzunluk'),min:0,max:600,step:.1,reset:0,f:v=>v>0?fSec(v):tx('sonuna'),after:emitBoards},selMusic);
makeSlider($('#musicSliders'),{id:'mu-fi',k:'fadeIn',l:tx('Açılış@fade'),min:0,max:10,step:.1,reset:0,f:fSec,after:emitBoards},selMusic);
makeSlider($('#musicSliders'),{id:'mu-fo',k:'fadeOut',l:tx('Kapanış'),min:0,max:10,step:.1,reset:.8,f:fSec,after:emitBoards},selMusic);
/* a sequence layer's volume: with keys, the edit is a key at the sequence's playhead (Canlandır); without, the value */
function seqVolEdit(){
  const m=selMusic();if(!m||!ui.musicSeq)return;
  const tr=m.tracks&&m.tracks.vol;if(!(tr&&tr.length)||ui.mode!=='animate'){emitBoards();return;}
  putSeqKey(m,m.vol);
}
function putSeqKey(m,v){
  const t=Math.round(SEQ.time()*30)/30;m.tracks=m.tracks||{};const tr=m.tracks.vol=m.tracks.vol||[];
  const k=keyIn(tr,t,30);if(k)k.v=v;else{tr.push({t,v,ease:'smooth'});tr.sort((a,b)=>a.t-b.t);}
  emitBoards();syncAll();
}
$('#musicKey').addEventListener('click',()=>{const m=selMusic();if(m&&ui.musicSeq)putSeqKey(m,volAt(m,SEQ.time()));});
$('#musicName').addEventListener('change',e=>{const m=selMusic();if(!m)return;m.name=e.target.value.trim().slice(0,80)||m.name;emitBoards();syncAll();});
$('#musicLoop').addEventListener('change',e=>{const m=selMusic();if(m){m.loop=e.target.checked;emitBoards();syncAll();}});
$('#musicMute').addEventListener('change',e=>{const m=selMusic();if(m){m.mute=e.target.checked;emitBoards();syncAll();}});
$('#removeMusic').addEventListener('click',()=>{const m=selMusic();if(m)removeMusic(m);});
const replaceEl=$('#musicFile');
$('#musicReplace').addEventListener('click',()=>replaceEl.click());
replaceEl.addEventListener('change',async()=>{const f=replaceEl.files[0];replaceEl.value='';const m=selMusic();if(!f||!m)return;
  if(!isAudioFile(f)){toast(tx('Bu bir ses dosyası değil. MP3, M4A, WAV, OGG ya da FLAC seç.'));return;}
  try{m.asset=await loadAudio(f,f.name);emitBoards();syncAll();}catch(e){toast(tx('Ses dosyası açılamadı.'));}});
onSyncUI(()=>{
  const m=selMusic();if(!m)return;
  $('#musicTitle').textContent=m.name||tx('Müzik');
  if(document.activeElement!==$('#musicName'))$('#musicName').value=m.name||'';
  const total=ui.musicSeq?SEQ.total():state.anim.dur,L=musicLen(m,total);
  $('#musicInfo').textContent=(m.asset.name||'')+' · '+fSec(m.asset.duration||0)+' · '+(ui.musicSeq?tx('Sırada {a}–{b} sn çalar',{a:fmt(m.start,1),b:fmt(m.start+L,1)}):tx('Artboard\'da {a}–{b} sn çalar',{a:fmt(m.start,1),b:fmt(m.start+L,1)}));
  $('#musicLoop').checked=!!m.loop;$('#musicMute').checked=!!m.mute;
  $('#musicHint').textContent=ui.musicSeq?tx('Sıranın müziği: bütün sıra boyunca çalar. Ses düzeyi anahtarları sıranın zamanındadır (Anahtar kare: Sıra imlecinde).')
    :tx('Ses düzeyini Canlandır\'da anahtar karelerle artırıp azaltabilirsin. Videoya MP4 ve WebM\'de girer.');
  syncSliders();
});
// the timeline bar's note button says how many layers there are
function syncBtn(){if(!btn)return;const n=(SEQ.active()?doc.music:state.music||[]).length;btn.classList.toggle('on',n>0);
  const lbl=tx(SEQ.active()?'Sıraya müzik ekle':'Müzik ekle')+(n?' · '+tx('{n} katman',{n}):'');btn.setAttribute('aria-label',lbl);const tip=btn.querySelector('.tip');if(tip)tip.textContent=lbl;}
onBoards(syncBtn);onSyncUI(syncBtn);

/* ---------- playback alongside the timeline */
let actx=null;const voices=new Map();  // track (object) -> {el, gain}
function voice(m){
  let v=voices.get(m);if(v)return v;
  if(!actx){const C=window.AudioContext||window.webkitAudioContext;actx=new C();}
  const el=new Audio();el.preload='auto';el.src=m.asset.src;
  const src=actx.createMediaElementSource(el),gain=actx.createGain();src.connect(gain).connect(actx.destination);
  v={el,gain,src:m.asset.src};voices.set(m,v);return v;
}
function playing(){
  const out=[];
  if(SEQ.playing()){const t=SEQ.time(),T=SEQ.total();(doc.music||[]).forEach(m=>out.push([m,t,T,volAt(m,t)]));
    (state.music||[]).forEach(m=>out.push([m,A.t,state.anim.dur,m.vol]));}
  else if(A.playing)(state.music||[]).forEach(m=>out.push([m,A.t,state.anim.dur,m.vol]));
  return out;
}
function tick(){
  requestAnimationFrame(tick);
  const now=playing(),live=new Set();
  for(const [m,t,T,vol] of now){
    if(!m.asset||m.mute)continue;
    const x=musicFileTime(m,t,T);if(x===null)continue;
    const v=voice(m);live.add(m);
    if(v.src!==m.asset.src){v.el.src=m.asset.src;v.src=m.asset.src;}
    if(actx.state==='suspended')actx.resume().catch(()=>{});
    v.gain.gain.value=Math.max(0,vol*musicFade(m,t,T));
    if(Math.abs(v.el.currentTime-x)>.15)v.el.currentTime=x;
    if(v.el.paused)v.el.play().catch(()=>{});
  }
  voices.forEach((v,m)=>{if(!live.has(m)&&!v.el.paused)v.el.pause();});
  // layers that are gone (deleted, another board) let their element go
  if(voices.size>16)voices.forEach((v,m)=>{if(!live.has(m)&&!(state.music||[]).includes(m)&&!(doc.music||[]).includes(m)){v.el.pause();v.el.src='';voices.delete(m);}});
}
requestAnimationFrame(tick);

/* ---------- tests / dev */
const musicAt=(m,t,T)=>({file:musicFileTime(m,t,T),gain:(ui.musicSeq||!state.music.includes(m)?volAt(m,t):(m.tracks&&m.tracks.vol&&m.tracks.vol.length?interp(m.tracks.vol,t):m.vol))*musicFade(m,t,T)});
// a change made from code (tests): the scene and history see it
const musicChanged=()=>{applyTransform();emitBoards();syncAll();};

export {addMusicFiles,musicAt,musicChanged,removeMusic,selMusic};
