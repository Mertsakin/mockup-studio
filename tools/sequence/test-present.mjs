// The sequence in the presentation (ui/present.js + ui/sequence.js): entered from the timeline's Sıra view, the
// presentation plays the whole sequence in a loop, the boards change at their clips, ← / → jump between clips, S
// switches to the boards one by one and back, Esc leaves with the document unchanged and no history step.
// node tools/sequence/test-present.mjs [studio URL]   (a plain `npm run dev` on 5173) -> renders/sira-sunum.png
import {chromium} from 'playwright';

const STUDIO=process.argv[2]||'http://localhost:5173/';
let fails=0;const ok=(c,m)=>{console.log((c?'  ok   ':'  FAIL ')+m);if(!c)fails++;};
const b=await chromium.launch({args:process.env.GPU?['--use-angle=metal','--enable-gpu']:[]});
const errs=[];
try{
  const p=await (await b.newContext({locale:'tr-TR',viewport:{width:1280,height:800}})).newPage();
  p.on('pageerror',e=>errs.push(String(e)));p.on('console',m=>{if(m.type()==='error')errs.push(m.text());});
  await p.addInitScript(()=>{window.__noPhotoPreview=true;});
  await p.goto(STUDIO);await p.waitForFunction(()=>!document.documentElement.classList.contains('booting')&&window.__app,null,{timeout:60000});
  const ev=(fn,a)=>p.evaluate(fn,a),wait=ms=>p.waitForTimeout(ms);
  await ev(()=>{const app=window.__app,state=app('state');app('resetDocument')();
    for(const [bg,ry] of [['#e9e4ff',-30],['#ffe4d6',20],['#1b1d24',0]]){app('addBoard')();state.anim.dur=3;state.bg='solid';state.solid=bg;state.scene.ry=ry;app('applyTransform')();app('bgCss')();}
    app('ui/animate.js:setMode')('animate');});
  await wait(500);
  await ev(()=>document.querySelector('#tlTabs [data-view="seq"]').click());await wait(200);
  await ev(()=>document.querySelector('#seqAddAll').click());await wait(600);
  const sig0=await ev(()=>{const app=window.__app;return app('docSignature')(app('docSnapshot')());}),past0=await ev(()=>window.__app('historyInfo')().past.length);
  const ids=await ev(()=>window.__app('doc').boards.map(x=>x.id));

  await ev(()=>window.__app('present')());await wait(400);
  const st=()=>ev(()=>({present:document.documentElement.classList.contains('present'),seq:document.querySelector('.present-bar [data-act="seq"]').getAttribute('aria-pressed'),
    seqShown:!document.querySelector('.present-bar [data-act="seq"]').hidden,playing:window.__app('SEQ').playing(),active:window.__app('doc').active,n:document.querySelector('.present-bar [data-f="n"]').textContent}));
  let s=await st();
  ok(s.present&&s.seqShown&&s.seq==='true'&&s.playing,'from the Sıra view the presentation plays the sequence ('+JSON.stringify(s)+')');
  ok(/Sıra · 1 \/ 3/.test(s.n),'the bar says "Sıra · 1 / 3"');
  const seen=new Set([s.active]);
  for(let i=0;i<30;i++){await wait(150);seen.add((await st()).active);if(i===9)await p.screenshot({path:'renders/sira-sunum.png'});}
  ok(seen.size>=2,'the boards change as the sequence plays ('+[...seen].join(', ')+')');
  ok(await ev(()=>!document.querySelector('.panel-right,#insp')||getComputedStyle(document.querySelector('#timeline')).display==='none'),'the timeline is hidden in the presentation');
  // ← / →: the clips. The playhead follows the clock, so on a busy machine it can move on by a clip between two steps of
  // this test: the key and what it did are read in one go, and the bar and the board are looked at with playback stopped
  const press=(key,from)=>ev(([key,from])=>{const S=window.__app('SEQ');if(from!=null)S.seek(from);if(!S.playing())S.play();
    window.dispatchEvent(new KeyboardEvent('keydown',{key,code:key,bubbles:true,cancelable:true}));const r={i:S.clipNow().i,playing:S.playing()};S.stop();return r;},[key,from]);
  const shown=async re=>{for(let i=0;i<40;i++){s=await st();if(re.test(s.n))break;await wait(100);}};
  let j=await press('ArrowRight',0);await shown(/2 \/ 3/);
  ok(j.i===1&&j.playing&&s.active===ids[1]&&/2 \/ 3/.test(s.n),'→ jumps to the second clip and keeps playing ('+s.n+')');
  await press('ArrowLeft');j=await press('ArrowLeft');await shown(/3 \/ 3/);
  ok(j.i===2&&j.playing&&s.active===ids[2]&&/3 \/ 3/.test(s.n),'← twice wraps to the last clip ('+s.n+')');
  await ev(()=>window.__app('SEQ').play());
  // S: the boards one by one, and back
  await p.keyboard.press('s');await wait(300);s=await st();
  ok(s.seq==='false'&&!s.playing&&/^\d \/ 3$/.test(s.n),'S: the boards one by one ('+s.n+')');
  await p.keyboard.press('s');await wait(300);s=await st();
  ok(s.seq==='true'&&s.playing,'S again: the sequence');
  // Esc: out, nothing changed
  await p.keyboard.press('Escape');await wait(600);s=await st();
  ok(!s.present&&!s.playing,'Esc leaves the presentation and stops the sequence');
  await wait(500);
  const sig1=await ev(()=>{const app=window.__app;return app('docSignature')(app('docSnapshot')());}),past1=await ev(()=>window.__app('historyInfo')().past.length);
  ok(sig1===sig0,'the document is unchanged');ok(past1===past0,'no history step ('+past0+' → '+past1+')');
  ok(await ev(()=>!window.__app('A').mute),'the recorder is unmuted');
  ok(!errs.length,'no page errors'+(errs.length?': '+errs.slice(0,3).join(' | '):''));
}finally{await b.close();}
console.log(fails?'\n'+fails+' failed':'\nall passed');process.exit(fails?1:0);
