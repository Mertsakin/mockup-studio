/* Music layers (no DOM, no audio): an artboard's state.music and the sequence's doc.music are lists of tracks
   {music: true, id, asset (io/audio.js: {isAudio, blob, src, name, duration}), name, start (s: where it begins on its
   timeline, the board's or the sequence's), in (s into the file), len (s it plays; 0: to the file's end, or, looping,
   to the timeline's end), loop, vol (0–1.5; animatable: tracks.vol keys, state/anim.js), fadeIn, fadeOut (s), mute,
   tracks}. ui/music.js edits and plays them, export/audio.js mixes them into a video. */
let mid=0;
const reserveMusicIds=max=>{mid=Math.max(mid,max||0);};
function newMusic(asset,name,o){
  return Object.assign({music:true,id:++mid,asset,name:name||'',start:0,in:0,len:0,loop:false,vol:1,fadeIn:0,fadeOut:.8,mute:false,tracks:{}},o||{});
}
// how long the track plays on a timeline of total seconds: its own length, or what is left of the file, or (looping)
// to the end
function musicLen(m,total){
  const D=(m.asset&&m.asset.duration)||0,left=Math.max(0,total-m.start);
  if(m.len>0)return Math.min(m.len,left);
  return m.loop?left:Math.min(Math.max(0,D-m.in),left);
}
// where in the file the timeline's time t falls (null: the track is silent there)
function musicFileTime(m,t,total){
  const local=t-m.start,L=musicLen(m,total);if(local<0||local>=L)return null;
  const D=(m.asset&&m.asset.duration)||0,span=Math.max(.01,D-m.in);
  return m.in+(m.loop&&D>0?local%span:local);
}
// the fade envelope at the timeline's time t (0..1), from the track's start and its end on this timeline
function musicFade(m,t,total){
  const local=t-m.start,L=musicLen(m,total);if(local<0||local>=L)return 0;
  const fi=Math.min(m.fadeIn||0,L/2),fo=Math.min(m.fadeOut||0,L/2);let k=1;
  if(fi>0&&local<fi)k=Math.min(k,local/fi);if(fo>0&&local>L-fo)k=Math.min(k,(L-local)/fo);
  return Math.max(0,k);
}
// plain data for a snapshot: the asset as its key (key(asset) from io/project.js)
const musicPlain=(m,key)=>Object.assign(JSON.parse(JSON.stringify(Object.assign({},m,{asset:null}))),{asset:key(m.asset)});

export {musicFade,musicFileTime,musicLen,musicPlain,newMusic,reserveMusicIds};
