// Music layers (state/music.js, ui/music.js, export/audio.js), end to end in headless Chromium:
// - a board gets two layers (440 Hz and 880 Hz tones, WAVs made in the page): two timeline rows with their bars, the
//   inspector; the first loops and has volume keys (100 % at 0 s, 0 % at 2.5 s, Canlandır); an MP4 / WebM of the
//   3 s board carries one audio track, loud at the start and quiet at the end (ffmpeg volumedetect);
// - the sequence gets a layer of its own (a lane under the clips); its MP4 has sound over the whole sequence;
// - a .mockup.zip keeps the board's layers (with their keys) and the sequence's; undo takes a layer away;
// - a document from the single-music days (doc.audio) opens with that music as the sequence's first layer.
// node tools/video/test-audio.mjs [studio URL]   (a plain `npm run dev` on 5173; ffprobe / ffmpeg for the checks)
import {chromium} from 'playwright';
import {execFileSync,spawnSync} from 'child_process';
import fs from 'fs';

const STUDIO=process.argv[2]||'http://localhost:5173/';
let fails=0;const ok=(c,m)=>{console.log((c?'  ok   ':'  FAIL ')+m);if(!c)fails++;};
const b=await chromium.launch({args:process.env.GPU?['--use-angle=metal','--enable-gpu']:[]});
const errs=[];
const has=cmd=>{try{execFileSync(cmd,['-version'],{stdio:'ignore'});return true;}catch(e){return false;}};
const level=(f,ss,t)=>{const m=/mean_volume:\s*(-?[\d.]+)/.exec(String(spawnSync('ffmpeg',['-v','info','-ss',String(ss),'-t',String(t),'-i',f,'-af','volumedetect','-vn','-f','null','-']).stderr||''));return m?+m[1]:null;};
const probe=f=>{const j=JSON.parse(execFileSync('ffprobe',['-v','error','-show_entries','stream=codec_type,codec_name:format=duration','-of','json',f]).toString());return {audio:j.streams.find(x=>x.codec_type==='audio'),dur:+j.format.duration};};
try{
  const p=await (await b.newContext({locale:'tr-TR',viewport:{width:1280,height:860}})).newPage();
  p.on('pageerror',e=>errs.push(String(e)));p.on('console',m=>{if(m.type()==='error')errs.push(m.text());});
  await p.addInitScript(()=>{window.__noPhotoPreview=true;
    // a tone as a WAV file (16-bit stereo, 44.1 kHz)
    window.__tone=(hz,sec,name)=>{const R=44100,N=Math.round(R*sec),buf=new ArrayBuffer(44+N*4),v=new DataView(buf),w=(o,s)=>[...s].forEach((c,i)=>v.setUint8(o+i,c.charCodeAt(0)));
      w(0,'RIFF');v.setUint32(4,36+N*4,true);w(8,'WAVE');w(12,'fmt ');v.setUint32(16,16,true);v.setUint16(20,1,true);v.setUint16(22,2,true);v.setUint32(24,R,true);v.setUint32(28,R*4,true);v.setUint16(32,4,true);v.setUint16(34,16,true);w(36,'data');v.setUint32(40,N*4,true);
      for(let i=0;i<N;i++){const s=Math.round(Math.sin(2*Math.PI*hz*i/R)*12000);v.setInt16(44+i*4,s,true);v.setInt16(46+i*4,s,true);}
      return new File([buf],name,{type:'audio/wav'});};});
  await p.goto(STUDIO);await p.waitForFunction(()=>!document.documentElement.classList.contains('booting')&&window.__app,null,{timeout:60000});
  const ev=(fn,a)=>p.evaluate(fn,a),wait=ms=>p.waitForTimeout(ms);
  const exportAs=async(fmt,source,name)=>{const r=await ev(async([f,src])=>{const app=window.__app,X=app('videoOptions');Object.assign(X,{res:1080,fps:30,blur:false,format:f,quality:'fast',source:src,audio:true});
      const blob=await app('renderVideo')(()=>{});const u=new Uint8Array(await blob.arrayBuffer());let s='';for(let i=0;i<u.length;i+=0x8000)s+=String.fromCharCode.apply(null,u.subarray(i,i+0x8000));return btoa(s);},[fmt,source]);
    const out='renders/'+name;fs.writeFileSync(out,Buffer.from(r,'base64'));return out;};

  console.log('board layers');
  await ev(async()=>{const app=window.__app,state=app('state');app('resetDocument')();app('addBoard')();state.anim.dur=3;app('applyPreset')('float',state.devices[0]);
    await app('addMusicFiles')([window.__tone(440,1.5,'la.wav'),window.__tone(880,1,'la-tiz.wav')],false);});
  await wait(500);
  const rows=await ev(()=>[...document.querySelectorAll('#tlNames .tl-name:not(.subrow) .nm')].map(x=>x.textContent));
  ok(rows.includes('la')&&rows.includes('la-tiz'),'two music rows in the timeline ('+rows.join(', ')+')');
  ok(await ev(()=>document.querySelectorAll('#tlLanes .mu-bar').length===2),'each with its bar');
  ok(await ev(()=>!document.querySelector('#inspMusic').hidden&&document.querySelector('#musicName').value==='la-tiz'),'the last one added is selected in the inspector');
  // the first: looped, volume keys 100 % → 0 % (Canlandır), the second muted
  await ev(()=>{const app=window.__app,st=app('state'),[a,c]=st.music;a.loop=true;c.mute=true;
    app('ui/ui-state.js:setUi')({kind:'music',music:a.id,musicSeq:false});app('ui/animate.js:setMode')('animate');
    app('ui/animate.js:seek')(0);a.vol=1;app('keyProp')(a,'vol');app('ui/animate.js:seek')(2.5);a.vol=0;app('keyProp')(a,'vol');app('ui/animate.js:seek')(0);app('musicChanged')();});
  await wait(500);
  const keys=await ev(()=>JSON.stringify(window.__app('state').music[0].tracks.vol.map(k=>[k.t,k.v])));
  ok(keys==='[[0,1],[2.5,0]]','volume keys on the first layer: '+keys);
  ok(await ev(()=>document.querySelectorAll('#tlLanes .lane .kf').length>=2),'its keys show on its row');
  if(has('ffprobe'))for(const fmt of ['mp4','webm']){
    const f=await exportAs(fmt,'board','muzik.'+fmt),pr=probe(f),hi=level(f,.2,.4),lo=level(f,2.5,.4);
    ok(!!pr.audio&&Math.abs(pr.dur-3)<.15,fmt+': one audio track ('+(pr.audio&&pr.audio.codec_name)+'), '+pr.dur.toFixed(2)+' s');
    ok(hi!==null&&hi>-30&&(lo===null||lo<hi-15),fmt+': loud at the start ('+hi+' dB), the keys bring it down ('+lo+' dB)');
  }

  console.log('sequence layer');
  await ev(async()=>{const app=window.__app,state=app('state');app('addBoard')();state.anim.dur=2;
    document.querySelector('#tlTabs [data-view="seq"]').click();await new Promise(r=>setTimeout(r,200));document.querySelector('#seqAddAll').click();await new Promise(r=>setTimeout(r,300));
    await app('addMusicFiles')([window.__tone(330,6,'sira.wav')],true);});
  await wait(600);
  ok(await ev(()=>document.querySelectorAll('#seqView .seq-mlane .mu-bar').length===1&&window.__app('doc').music.length===1),'the sequence has its layer, a lane under the clips');
  ok(await ev(()=>document.querySelector('#musicHint').textContent.includes('Sıra')),'the inspector speaks of the sequence');
  if(has('ffprobe')){const f=await exportAs('mp4','seq','muzik-sira.mp4'),pr=probe(f),mid=level(f,3,.5);
    ok(!!pr.audio&&mid!==null&&mid>-30,'the sequence MP4 has sound in its middle ('+mid+' dB, '+pr.dur.toFixed(2)+' s)');}

  console.log('file and undo');
  const rt=await ev(async()=>{const app=window.__app;const {blob,zip}=await app('toProjectFile')(app('docSnapshot')());const d=await app('fromProjectFile')(blob);
    const bm=d.boards.map(x=>(x.snap.state.music||[]).length),first=d.boards[0].snap.state.music[0];
    return {zip,bm,keys:first&&first.tracks&&first.tracks.vol&&first.tracks.vol.length,seq:(d.music||[]).length,ok:!!(d.assetImages&&d.music[0]&&d.assetImages[d.music[0].asset])};});
  ok(rt.zip&&rt.bm[0]===2&&rt.keys===2&&rt.seq===1&&rt.ok,'the .mockup.zip keeps the board\'s layers with their keys and the sequence\'s ('+JSON.stringify(rt)+')');
  const n0=await ev(()=>window.__app('doc').music.length);
  await wait(400);let undos=0;for(;undos<6&&await ev(()=>window.__app('doc').music.length)>=n0;undos++){await ev(()=>window.__app('undo')());await wait(300);}
  ok(await ev(()=>window.__app('doc').music.length)===n0-1&&undos===1,'one undo takes the sequence layer away ('+undos+' step(s))');

  console.log('old documents');
  const old=await ev(async()=>{const app=window.__app,d=app('docSnapshot')();const a=d.music&&d.music[0]?d.music[0]:null;
    const asset=await app('loadAudio')(window.__tone(220,1,'eski.wav'),'eski.wav'),k=app('imgKey')(asset);
    const legacy=Object.assign({},d,{music:undefined,audio:{name:'eski',media:k,vol:.8,start:.5,fadeIn:0,fadeOut:.5,loop:true},assetImages:Object.assign({},d.assetImages,{[k]:asset})});
    app('applyDoc')(legacy);return JSON.stringify(app('doc').music.map(m=>[m.name,m.in,m.vol,m.loop,!!m.asset]));});
  ok(old==='[["eski",0.5,0.8,true,true]]','a doc.audio document opens with it as the sequence\'s layer ('+old+')');
  ok(!errs.length,'no page errors'+(errs.length?': '+errs.slice(0,3).join(' | '):''));
}finally{await b.close();}
console.log(fails?'\n'+fails+' failed':'\nall passed');process.exit(fails?1:0);
