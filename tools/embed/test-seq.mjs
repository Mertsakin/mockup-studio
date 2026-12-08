// The sequence in the embed player (embed/player.js seq=1, export/embed.js source "Sıra"): three boards with their
// own backgrounds joined by a wipe and a camera flight. On the clock (mode loop) the boards come up in turn and a
// transition shows the blend canvas over the live view; with mode scroll the page's scroll picks the board (start:
// the first, end: the last). Also the export's Source row. Writes renders/embed-seq.png (a frame in the wipe).
// node tools/embed/test-seq.mjs [studio URL]   (a plain `npm run dev` on 5173; the dev server builds the player)
import {chromium} from 'playwright';

const STUDIO=process.argv[2]||'http://localhost:5173/';
let fails=0;const ok=(c,m)=>{console.log((c?'  ok   ':'  FAIL ')+m);if(!c)fails++;};
const b=await chromium.launch({args:process.env.GPU?['--use-angle=metal','--enable-gpu']:[]});
const errs=[];
try{
  const ctx=await b.newContext({locale:'tr-TR',viewport:{width:1280,height:800}}),p=await ctx.newPage();
  p.on('pageerror',e=>errs.push(String(e)));p.on('console',m=>{if(m.type()==='error')errs.push(m.text());});
  await p.addInitScript(()=>{window.__noPhotoPreview=true;});
  await p.goto(STUDIO);await p.waitForFunction(()=>!document.documentElement.classList.contains('booting')&&window.__app,null,{timeout:60000});
  const COLORS=['rgb(233, 228, 255)','rgb(255, 228, 214)','rgb(214, 245, 226)'];
  const url=await p.evaluate(async()=>{const app=window.__app,state=app('state');app('resetDocument')();
    for(const [bg,ry] of [['#e9e4ff',-30],['#ffe4d6',25],['#d6f5e2',0]]){app('addBoard')();state.anim.dur=1.5;state.bg='solid';state.solid=bg;state.scene.ry=ry;app('applyTransform')();app('bgCss')();}
    const doc=app('doc');doc.sequence={loop:true,clips:doc.boards.map(x=>({board:x.id})),transitions:[{kind:'wipe',dur:.6,ease:'smooth',dir:'left'},{kind:'fly',dur:.6,ease:'smooth'}]};app('emitBoards')();
    await new Promise(r=>setTimeout(r,300));
    app('storeActive')();const d=app('docSnapshot')();const {blob}=await app('toProjectFile')(d);return URL.createObjectURL(blob);});
  ok(await p.evaluate(()=>!document.querySelector('#embSrcRow').hidden),'the export\'s Source row shows with a sequence');

  const open=async mode=>{const pp=await ctx.newPage();pp.on('pageerror',e=>errs.push('player: '+e));await pp.setViewportSize({width:500,height:625});
    await pp.goto(new URL('player/embed.html?seq=1&mode='+mode+'&src='+encodeURIComponent(url),STUDIO).href);
    await pp.waitForFunction(()=>getComputedStyle(document.getElementById('bg')).backgroundColor!=='rgba(0, 0, 0, 0)',null,{timeout:60000});return pp;};
  // on the clock: sample the background and the blend canvas for one pass (total 1.5 × 3 − 1.2 = 3.3 s)
  const pp=await open('loop');
  const seen=new Set();let over=0,shot=false;
  for(let i=0;i<50;i++){await pp.waitForTimeout(80);
    const s=await pp.evaluate(()=>({bg:getComputedStyle(document.getElementById('bg')).backgroundColor,over:!!document.getElementById('seqOver')&&!document.getElementById('seqOver').hidden}));
    seen.add(s.bg);if(s.over){over++;if(!shot){await pp.screenshot({path:'renders/embed-seq.png'});shot=true;}}}
  ok(COLORS.every(c=>seen.has(c)),'on the clock the three boards come up in turn ('+[...seen].join(' / ')+')');
  ok(over>2,'transitions draw the blend canvas ('+over+' samples)');
  await pp.close();
  // scroll: the start shows the first board, the end the last
  const ps=await open('scroll');
  await ps.evaluate(()=>window.postMessage({mockup:'scroll',p:0},'*'));await ps.waitForTimeout(500);
  const s0=await ps.evaluate(()=>getComputedStyle(document.getElementById('bg')).backgroundColor);
  await ps.evaluate(()=>window.postMessage({mockup:'scroll',p:1},'*'));await ps.waitForTimeout(800);
  const s1=await ps.evaluate(()=>getComputedStyle(document.getElementById('bg')).backgroundColor);
  ok(s0===COLORS[0]&&s1===COLORS[2],'scroll: start '+s0+', end '+s1);
  ok(!errs.length,'no page errors'+(errs.length?': '+errs.slice(0,3).join(' | '):''));
}finally{await b.close();}
console.log(fails?'\n'+fails+' failed':'\nall passed');process.exit(fails?1:0);
