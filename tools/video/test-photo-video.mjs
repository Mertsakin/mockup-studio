// Photo-quality video (export/video.js + render/pathtrace.js): a short export of a turning phone (and, with LAPTOP=1,
// the laptop composition) at 1080 px; prints the time per frame and the path tracer's own breakdown (preparation:
// studio set-up, BVH, floor calibration; samples; OIDN) from its console lines, and writes the frames to a sheet.
// Env: SEC (seconds, default 1), FPS (default 10), BLUR=1 (motion blur), OUT (file stem, default renders/foto-video).
// node tools/video/test-photo-video.mjs [studio URL]   (a plain `npm run dev` on 5173; GPU=1 for the real GPU)
import {chromium} from 'playwright';
import {execFileSync} from 'child_process';
import fs from 'fs';
import path from 'path';

const STUDIO=process.argv[2]||'http://localhost:5173/',SEC=+(process.env.SEC||1),FPS=+(process.env.FPS||10),OUT=process.env.OUT||'renders/foto-video';
const b=await chromium.launch({args:process.env.GPU?['--use-angle=metal','--enable-gpu']:[]});
const logs=[];let fails=0;
try{
  const p=await (await b.newContext({locale:'tr-TR',viewport:{width:1280,height:800}})).newPage();
  p.on('console',m=>{const s=m.text();if(/Yol izleme|OIDN|Yardımcı|Hazırlık|oturum|bulanıklık/.test(s))logs.push(s);if(m.type()==='error'){console.log('error:',s);fails++;}});
  p.on('pageerror',e=>{console.log('page error:',String(e));fails++;});
  await p.addInitScript(f=>{window.__noPhotoPreview=true;window.__ptDebug=true;Object.assign(window,f);},JSON.parse(process.env.FLAGS||'{}'));
  await p.goto(STUDIO);await p.waitForFunction(()=>!document.documentElement.classList.contains('booting')&&window.__app,null,{timeout:60000});
  await p.evaluate(({SEC,laptop})=>{const app=window.__app,state=app('state');app('resetDocument')();app('addBoard')();state.anim.dur=SEC;
    if(laptop)app('applyComp')(app('COMPS')[1]);
    state.bg='solid';state.solid='#e8e6f2';app('bgCss')();
    state.scene.tracks={ry:[{t:0,v:-25,ease:'linear'},{t:SEC,v:25,ease:'linear'}]};app('applyTransform')();},{SEC,laptop:!!process.env.LAPTOP});
  await p.waitForTimeout(500);
  const t0=Date.now();
  const r=await p.evaluate(async({FPS,blur})=>{const app=window.__app,X=app('videoOptions');Object.assign(X,{res:1080,fps:FPS,blur,format:'mp4',quality:'photo',source:'board',audio:false});
    const blob=await app('renderVideo')(()=>{});const u=new Uint8Array(await blob.arrayBuffer());let s='';for(let i=0;i<u.length;i+=0x8000)s+=String.fromCharCode.apply(null,u.subarray(i,i+0x8000));return btoa(s);},{FPS,blur:!!process.env.BLUR});
  const sec=(Date.now()-t0)/1000,n=Math.round(SEC*FPS);
  fs.mkdirSync(path.dirname(OUT),{recursive:true});fs.writeFileSync(OUT+'.mp4',Buffer.from(r,'base64'));
  const prep=logs.map(s=>/hazırlık (\d+) ms/.exec(s)).filter(Boolean).map(m=>+m[1]),oidn=logs.map(s=>/^OIDN (\d+) ms/.exec(s)).filter(Boolean).map(m=>+m[1]);
  const per=logs.map(s=>/(\d+) ms\/örnek/.exec(s)).filter(Boolean).map(m=>+m[1]);
  const avg=a=>a.length?Math.round(a.reduce((x,y)=>x+y,0)/a.length):0;
  console.log(`${n} kare, ${sec.toFixed(1)} sn → ${(sec/n).toFixed(2)} sn/kare; hazırlık ort. ${avg(prep)} ms (ilk ${prep[0]||0}), örnek ${avg(per)} ms, OIDN ort. ${avg(oidn)} ms`);
  logs.filter(s=>/oturum|bulanıklık|Hazırlık:/.test(s)).slice(0,16).forEach(s=>console.log('  '+s));
  try{const files=[];for(const t of [0,SEC/2,SEC-1/FPS]){const f=OUT+'-'+t.toFixed(2).replace('.','_')+'.png';execFileSync('ffmpeg',['-v','error','-y','-ss',String(t),'-i',OUT+'.mp4','-frames:v','1',f]);files.push(f);}
    execFileSync('node',[path.resolve('tools/render-harness/sheet.js'),OUT+'-frames.png','3','360',...files]);console.log('kareler: '+OUT+'-frames.png');}catch(e){console.log('(ffmpeg yok)');}
}finally{await b.close();}
process.exit(fails?1:0);
