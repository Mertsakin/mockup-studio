import {decoded} from '../io/audio.js';

/* The music in a video export (doc.audio, ui/audio.js): mixAudio renders the track for the video's length offline
   (OfflineAudioContext: the file from its start offset, looped if asked, the volume and the fades), audioConfig picks
   an encoder the browser has for the container (AAC in MP4, else Opus; Opus in WebM), encodeAudio feeds the samples
   to it (WebCodecs AudioEncoder) and hands the chunks to the muxer. gainAt is the same envelope for the studio's
   playback (ui/audio.js), so what is heard while editing is what the file gets. */
const RATE=48000,CH=2;
// the track's gain at time t of a video dur seconds long
function gainAt(a,t,dur){
  const v=a.vol??1,fi=Math.min(a.fadeIn||0,dur/2),fo=Math.min(a.fadeOut||0,dur/2);
  let k=1;if(fi>0&&t<fi)k=Math.min(k,t/fi);if(fo>0&&t>dur-fo)k=Math.min(k,(dur-t)/fo);
  return Math.max(0,v*k);
}
// where in the file the video's time t falls (null: past the file's end without a loop)
function fileTime(a,t){
  const s=a.start||0,D=(a.asset&&a.asset.duration)||0;let x=s+t;
  if(D>0&&x>=D){if(!a.loop)return null;const span=Math.max(.01,D-s);x=s+((x-s)%span);}
  return x;
}
async function mixAudio(a,dur){
  const buf=await decoded(a.asset),n=Math.max(1,Math.round(dur*RATE));
  const ctx=new OfflineAudioContext(CH,n,RATE),src=ctx.createBufferSource(),g=ctx.createGain();
  src.buffer=buf;const s=Math.min(a.start||0,Math.max(0,buf.duration-.01));
  if(a.loop){src.loop=true;src.loopStart=s;src.loopEnd=buf.duration;}
  const v=a.vol??1,fi=Math.min(a.fadeIn||0,dur/2),fo=Math.min(a.fadeOut||0,dur/2);
  g.gain.setValueAtTime(fi>0?0:v,0);if(fi>0)g.gain.linearRampToValueAtTime(v,fi);
  if(fo>0){g.gain.setValueAtTime(v,Math.max(fi,dur-fo));g.gain.linearRampToValueAtTime(0,dur);}
  src.connect(g).connect(ctx.destination);src.start(0,s);
  return ctx.startRendering();
}
// {config, codec (the muxer's name for it)} or null when this browser has no audio encoder for the container
async function audioConfig(container){
  if(typeof AudioEncoder==='undefined')return null;
  const tries=container==='webm'?[['opus','A_OPUS']]:[['mp4a.40.2','aac'],['opus','opus']];
  for(const [codec,mux] of tries){
    const config={codec,sampleRate:RATE,numberOfChannels:CH,bitrate:192000};
    try{const r=await AudioEncoder.isConfigSupported(config);if(r.supported)return {config:r.config,codec:mux};}catch(e){/* next */}
  }
  return null;
}
async function encodeAudio(buffer,config,add){
  let failed=null;
  const enc=new AudioEncoder({output:(chunk,meta)=>add(chunk,meta),error:e=>{failed=e;}});
  enc.configure(config);
  const N=buffer.length,F=1024,L=buffer.getChannelData(0),R=buffer.numberOfChannels>1?buffer.getChannelData(1):L;
  for(let i=0;i<N;i+=F){
    if(failed)throw failed;
    const n=Math.min(F,N-i),data=new Float32Array(n*CH);data.set(L.subarray(i,i+n),0);data.set(R.subarray(i,i+n),n);
    const ad=new AudioData({format:'f32-planar',sampleRate:RATE,numberOfFrames:n,numberOfChannels:CH,timestamp:Math.round(i*1e6/RATE),data});
    enc.encode(ad);ad.close();
    if(enc.encodeQueueSize>16)await new Promise(r=>setTimeout(r,0));
  }
  await enc.flush();enc.close();if(failed)throw failed;
}

export {CH,RATE,audioConfig,encodeAudio,fileTime,gainAt,mixAudio};
