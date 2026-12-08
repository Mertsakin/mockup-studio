// Embed drivers (state/anim.js DRIVES, embed/player.js): per layer, what plays its animation in a web embed. A board
// with a turning camera set to "scroll" and a text with a looping effect set to "time" is opened in the player in
// 'still' mode (which plays nothing by itself): scrolling the page must turn the camera, the clock must move the
// text, and a third layer without a driver must stay as designed. Also the timeline's driver button and menu.
// node tools/embed/test-drivers.mjs [studio URL]   (a plain `npm run dev` on 5173; the dev server builds the player)
import {chromium} from 'playwright';

const STUDIO=process.argv[2]||'http://localhost:5173/';
let fails=0;const ok=(c,m)=>{console.log((c?'  ok   ':'  FAIL ')+m);if(!c)fails++;};
const b=await chromium.launch({args:process.env.GPU?['--use-angle=metal','--enable-gpu']:[]});
const errs=[];
try{
  const ctx=await b.newContext({locale:'tr-TR',viewport:{width:1440,height:900}}),p=await ctx.newPage();
  p.on('pageerror',e=>errs.push(String(e)));p.on('console',m=>{if(m.type()==='error')errs.push(m.text());});
  await p.addInitScript(()=>{window.__noPhotoPreview=true;});
  await p.goto(STUDIO+'?lang=tr');
  await p.waitForFunction(()=>!document.documentElement.classList.contains('booting')&&window.__app,null,{timeout:60000});
  await p.evaluate(async()=>{const app=window.__app;app('addBoard')();await new Promise(r=>setTimeout(r,500));});

  // the timeline: camera turning, a text with a wave loop, a second text with a fade-in (no driver)
  await p.evaluate(async()=>{
    const app=window.__app,st=app('state');
    st.scene.tracks={ry:[{t:0,v:-40,ease:'linear'},{t:5,v:40,ease:'linear'}]};st.scene.ry=-40;
    app('addText')({text:'Dalga',x:.5,y:.1,size:.1,fx:{loop:{type:'wave',amp:1,speed:1}}});
    app('addText')({text:'Sabit',x:.5,y:.9,size:.06,fx:{in:{type:'fade',t:0,dur:1,split:'words',stagger:.3,order:'start',ease:'out'}}});
    app('applyTransform')();
  });
  // the driver button sits on animated rows; its menu sets the driver
  await p.evaluate(()=>window.__app('ui/animate.js:setMode')('animate'));
  await p.waitForTimeout(500);
  const btns=await p.$$eval('.tl-name .drv',bs=>bs.length);
  ok(btns>=3,'driver buttons on the animated rows ('+btns+')');
  await p.evaluate(()=>{const n=[...document.querySelectorAll('.tl-name')].find(x=>x.dataset.ref==='cam');n.querySelector('.drv').click();});
  await p.waitForTimeout(200);
  const items=await p.$$eval('.menu.ctx .mi span',s=>s.map(x=>x.textContent));
  ok(items.includes('Kaydırmayla oynar')&&items.includes('Zamanla oynar'),'menu: '+items.join(' / '));
  await p.evaluate(()=>[...document.querySelectorAll('.menu.ctx .mi')].find(b=>b.textContent.includes('Kaydırmayla')).click());
  const set=await p.evaluate(()=>{const app=window.__app,st=app('state');const t=st.items.find(i=>i.text==='Dalga');t.drive='time';
    return {cam:st.scene.drive,on:!!document.querySelector('.tl-name[data-ref="cam"] .drv.on')};});
  await p.waitForTimeout(200);await p.locator('.tl-names').screenshot({path:'renders/embed-drivers-timeline.png'});
  ok(set.cam==='scroll'&&set.on,'camera set to scroll, its button shows it');

  // the board as a project file, opened by the player in an iframe ('still': nothing plays by itself)
  const url=await p.evaluate(async()=>{const app=window.__app;app('storeActive')();
    const {blob}=await app('toProjectFile')(app('docSnapshot')());return URL.createObjectURL(blob);});
  const pp=await ctx.newPage();pp.on('pageerror',e=>errs.push('player: '+e));
  await pp.setViewportSize({width:600,height:750});
  await pp.goto(new URL('player/embed.html?mode=still&src='+encodeURIComponent(url),STUDIO).href);
  await pp.waitForFunction(()=>document.querySelector('#itemsFront')&&!document.querySelector('#itemsFront').hidden,null,{timeout:60000});
  await pp.waitForTimeout(1500);
  // hashes of the 3D view and of each text's strip on the front canvas
  const look=()=>pp.evaluate(()=>{
    const hash=(c,y0,y1)=>{const t=document.createElement('canvas');t.width=c.width;t.height=Math.round((y1-y0)*c.height);
      t.getContext('2d').drawImage(c,0,-Math.round(y0*c.height));const d=t.getContext('2d').getImageData(0,0,t.width,t.height).data;let h=0;for(let i=0;i<d.length;i+=7)h=(h*31+d[i])>>>0;return h;};
    const gl=document.querySelector('canvas:not(#itemsBack):not(#itemsFront)'),f=document.querySelector('#itemsFront');
    return {view:hash(gl,.3,.7),wave:hash(f,0,.25),still:hash(f,.8,1)};});
  const send=p=>pp.evaluate(v=>window.postMessage({mockup:'scroll',p:v},'*'),p);
  await send(0);await pp.waitForTimeout(800);const a=await look();
  await pp.waitForTimeout(400);const a2=await look();
  ok(a.wave!==a2.wave,'the time-driven text moves on the clock');
  ok(a.view===a2.view,'the scroll-driven camera holds still while the page does not scroll');
  await send(1);await pp.waitForTimeout(1200);const c=await look();
  ok(c.view!==a.view,'scrolling the page turns the camera');
  ok(c.still===a.still,'the layer without a driver stays as designed in still mode');
  ok(!errs.length,'no page errors'+(errs.length?': '+errs.slice(0,3).join(' | '):''));
}finally{await b.close();}
console.log(fails?'\n'+fails+' failed':'\nall passed');process.exit(fails?1:0);
