// Music in the video (ui/audio.js, io/audio.js, export/audio.js): a 1.5 s 440 Hz tone (a WAV made in the page) set
// as the document's music; the popover shows it; an MP4 and a WebM export of a 3 s board carry an audio track the
// length of the video (the tone looped), ffprobe checks the streams and the level (silence after a fade-out would
// read -91 dB); the music survives a .mockup.zip project file and undo takes it away again.
// node tools/video/test-audio.mjs [studio URL]   (a plain `npm run dev` on 5173; ffprobe / ffmpeg for the checks)
import {chromium} from 'playwright';
import {execFileSync,spawnSync} from 'child_process';
import fs from 'fs';

const STUDIO=process.argv[2]||'http://localhost:5173/';
let fails=0;const ok=(c,m)=>{console.log((c?'  ok   ':'  FAIL ')+m);if(!c)fails++;};
const b=await chromium.launch({args:process.env.GPU?['--use-angle=metal','--enable-gpu']:[]});
const errs=[];
const has=cmd=>{try{execFileSync(cmd,['-version'],{stdio:'ignore'});return true;}catch(e){return false;}};
try{
  const p=await (await b.newContext({locale:'tr-TR',viewport:{width:1280,height:800}})).newPage();
  p.on('pageerror',e=>errs.push(String(e)));p.on('console',m=>{if(m.type()==='error')errs.push(m.text());});
  await p.addInitScript(()=>{window.__noPhotoPreview=true;});
  await p.goto(STUDIO);await p.waitForFunction(()=>!document.documentElement.classList.contains('booting')&&window.__app,null,{timeout:60000});
  const ev=(fn,a)=>p.evaluate(fn,a),wait=ms=>p.waitForTimeout(ms);
  await ev(async()=>{const app=window.__app,state=app('state');app('resetDocument')();app('addBoard')();state.anim.dur=3;app('applyPreset')('float',state.devices[0]);app('ui/animate.js:setMode')('animate');
    // a 1.5 s 440 Hz tone, 16-bit stereo WAV at 44.1 kHz
    const R=44100,N=Math.round(R*1.5),buf=new ArrayBuffer(44+N*4),v=new DataView(buf),w=(o,s)=>[...s].forEach((c,i)=>v.setUint8(o+i,c.charCodeAt(0)));
    w(0,'RIFF');v.setUint32(4,36+N*4,true);w(8,'WAVE');w(12,'fmt ');v.setUint32(16,16,true);v.setUint16(20,1,true);v.setUint16(22,2,true);v.setUint32(24,R,true);v.setUint32(28,R*4,true);v.setUint16(32,4,true);v.setUint16(34,16,true);w(36,'data');v.setUint32(40,N*4,true);
    for(let i=0;i<N;i++){const s=Math.round(Math.sin(2*Math.PI*440*i/R)*12000);v.setInt16(44+i*4,s,true);v.setInt16(46+i*4,s,true);}
    await app('setAudioFile')(new File([buf],'ton.wav',{type:'audio/wav'}));});
  await wait(400);
  const a=await ev(()=>{const d=window.__app('doc').audio;return d&&{name:d.name,dur:d.asset.duration,loop:d.loop,fadeOut:d.fadeOut};});
  ok(a&&a.name==='ton'&&Math.abs(a.dur-1.5)<.05&&a.loop,'the music is set: '+JSON.stringify(a));
  await ev(()=>document.querySelector('#tlAudio').click());await wait(200);
  const pop=await ev(()=>{const q=document.querySelector('.audio-pop');return q&&{name:q.querySelector('.nm').textContent,fields:q.querySelectorAll('input[data-k]').length};});
  ok(pop&&pop.name==='ton.wav'&&pop.fields===5,'the popover shows the file and its settings ('+JSON.stringify(pop)+')');
  await p.locator('.audio-pop').screenshot({path:'renders/audio-pop.png'});
  await ev(()=>{const i=document.querySelector('.audio-pop input[data-k="fadeOut"]');i.value='0,5';i.dispatchEvent(new Event('change'));});
  ok(await ev(()=>window.__app('doc').audio.fadeOut===.5),'typing 0,5 in Kapanış sets the fade-out');
  await p.keyboard.press('Escape');await wait(100);
  ok(await ev(()=>!document.querySelector('.audio-pop')),'Esc closes the popover');

  const exportAs=async fmt=>{const r=await ev(async f=>{const app=window.__app,X=app('videoOptions');Object.assign(X,{res:1080,fps:30,blur:false,format:f,quality:'fast',source:'board',audio:true});
      const blob=await app('renderVideo')(()=>{});const u=new Uint8Array(await blob.arrayBuffer());let s='';for(let i=0;i<u.length;i+=0x8000)s+=String.fromCharCode.apply(null,u.subarray(i,i+0x8000));return btoa(s);},fmt);
    const out='renders/muzik.'+fmt;fs.writeFileSync(out,Buffer.from(r,'base64'));return out;};
  for(const fmt of ['mp4','webm']){
    const f=await exportAs(fmt);
    if(!has('ffprobe')){console.log('  (ffprobe yok: '+f+' denetlenmedi)');continue;}
    const s=execFileSync('ffprobe',['-v','error','-show_entries','stream=codec_type,codec_name,duration:format=duration','-of','json',f]).toString(),j=JSON.parse(s);
    const au=j.streams.find(x=>x.codec_type==='audio'),dur=+j.format.duration;
    ok(!!au&&Math.abs(dur-3)<.15,fmt+': audio track '+(au?au.codec_name:'none')+', '+dur.toFixed(2)+' s ('+f+')');
    // the level in the middle (looped tone) and in the last 0.2 s (inside the 0.5 s fade-out, quieter)
    const lvl=(ss,t)=>String(spawnSync('ffmpeg',['-v','info','-ss',String(ss),'-t',String(t),'-i',f,'-af','volumedetect','-vn','-f','null','-']).stderr||'');  // volumedetect writes to stderr
    const mean=o=>{const m=/mean_volume:\s*(-?[\d.]+)/.exec(o);return m?+m[1]:null;};
    const mid=mean(lvl(1.6,.4)),end=mean(lvl(2.8,.2));
    ok(mid!==null&&mid>-30&&end!==null&&end<mid-3,fmt+': the loop sounds past the file\'s 1,5 s ('+mid+' dB) and fades out at the end ('+end+' dB)');
  }
  // project file round trip and undo
  const rt=await ev(async()=>{const app=window.__app;const {blob,zip}=await app('toProjectFile')(app('docSnapshot')());const d=await app('fromProjectFile')(blob);
    return {zip,name:d.audio&&d.audio.name,has:!!(d.audio&&d.assetImages[d.audio.media]&&d.assetImages[d.audio.media].isAudio)};});
  ok(rt.zip&&rt.name==='ton'&&rt.has,'the project file is a .mockup.zip carrying the music ('+JSON.stringify(rt)+')');
  for(let i=0;i<6&&await ev(()=>!!window.__app('doc').audio);i++){await ev(()=>window.__app('undo')());await wait(250);}
  ok(await ev(()=>!window.__app('doc').audio),'undo takes the music away');
  ok(!errs.length,'no page errors'+(errs.length?': '+errs.slice(0,3).join(' | '):''));
}finally{await b.close();}
console.log(fails?'\n'+fails+' failed':'\nall passed');process.exit(fails?1:0);
