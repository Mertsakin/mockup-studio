/* Music for the video (doc.audio, ui/audio.js): an audio file kept with the document like a screen video (a media
   key 'a…' in io/project.js; a blob in the autosave, media/<key>.<ext> in a .mockup.zip, content-addressed in the
   cloud). An audio asset is {isAudio, blob, src (blob URL), name, duration (s)}; the decoded samples are cached on
   it (decoded()) for the export's mix. */
const AUDIO_RE=/^audio\//;
const AUDIO_EXT=/\.(mp3|m4a|aac|wav|ogg|oga|opus|flac|weba)$/i;
const isAudioFile=f=>!!f&&(AUDIO_RE.test(f.type||'')||AUDIO_EXT.test(f.name||''));
const AUDIO_MAX_MB=50;
// the file's length from its metadata (an <audio> element reads it without decoding everything)
function probe(src){
  return new Promise(res=>{const a=new Audio();a.preload='metadata';
    a.onloadedmetadata=()=>res(Number.isFinite(a.duration)?a.duration:0);a.onerror=()=>res(0);a.src=src;});
}
async function loadAudio(src,name){
  const blob=src instanceof Blob?src:await (await fetch(src)).blob();
  const url=src instanceof Blob?URL.createObjectURL(src):src;
  return {isAudio:true,blob,src:url,name:name||(src instanceof File?src.name:''),duration:await probe(url)};
}
// the decoded samples (an AudioBuffer at the file's own rate), once per asset
function decoded(asset){
  if(!asset.decodedP)asset.decodedP=(async()=>{const C=window.AudioContext||window.webkitAudioContext,ctx=new C();
    try{return await ctx.decodeAudioData(await asset.blob.arrayBuffer());}finally{ctx.close();}})();
  return asset.decodedP;
}

export {AUDIO_MAX_MB,decoded,isAudioFile,loadAudio};
