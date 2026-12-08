import {decoded} from '../io/audio.js';
import {interp} from '../state/anim.js';
import {musicFade,musicLen} from '../state/music.js';

/* The music in a video export (music layers: state/music.js, ui/music.js): mixTracks renders every layer for the
   video's length offline (OfflineAudioContext, 48 kHz stereo: each file from its offset, looped if asked, inside its
   span; its volume, keyed or not, and its fades as a gain curve sampled at 100 Hz), audioConfig picks an encoder the
   browser has for the container (AAC in MP4, else Opus; Opus in WebM), encodeAudio feeds the samples to it (WebCodecs
   AudioEncoder) and hands the chunks to the muxer. volAt is the same value the studio's playback uses. */
const RATE=48000,CH=2;
// a layer's volume at time t of its own timeline (its keys, else its field)
const volAt=(m,t)=>{const tr=m.tracks&&m.tracks.vol;return tr&&tr.length?interp(tr,t):m.vol??1;};
/* list: [{m (a layer with its asset), shift (the video time of the layer's timeline 0), total (its timeline's length),
   from, to (the part of the video it may sound in; default: all of it)}]. Null when nothing sounds. */
async function mixTracks(list,dur){
  const n=Math.max(1,Math.round(dur*RATE)),ctx=new OfflineAudioContext(CH,n,RATE);let any=false;
  for(const it of list){
    const m=it.m;if(!m||m.mute||!m.asset)continue;
    const L=musicLen(m,it.total);if(!(L>0))continue;
    const a=it.shift+m.start,s=Math.max(a,it.from??0,0),e=Math.min(a+L,it.to??dur,dur);if(e-s<1/RATE)continue;
    const buf=await decoded(m.asset),D=buf.duration,inn=Math.min(m.in||0,Math.max(0,D-.01));
    const src=ctx.createBufferSource(),g=ctx.createGain();src.buffer=buf;
    if(m.loop){src.loop=true;src.loopStart=inn;src.loopEnd=D;}
    const N=Math.max(2,Math.ceil((e-s)*100)+1),curve=new Float32Array(N);
    for(let i=0;i<N;i++){const tt=s+(e-s)*i/(N-1)-it.shift;curve[i]=Math.max(0,volAt(m,tt)*musicFade(m,tt,it.total));}
    g.gain.setValueAtTime(curve[0],s);g.gain.setValueCurveAtTime(curve,s,Math.max(1/RATE,e-s));
    src.connect(g).connect(ctx.destination);
    const local=s-a,span=Math.max(.01,D-inn),off=inn+(m.loop?local%span:local);
    if(off>=D)continue;
    src.start(s,off);src.stop(e);any=true;
  }
  return any?ctx.startRendering():null;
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

export {CH,RATE,audioConfig,encodeAudio,mixTracks,volAt};
