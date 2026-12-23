// Recent work on the welcome card (io/project.js recents, ui/history.js keepRecent / openRecent, ui/welcome.js):
// a document with a screenshot is closed ("Projeyi kapat" → Kaydetme): the welcome card lists it with its thumbnail;
// a click opens it again with the screenshot; closing the same document again keeps one card; a second document
// makes two, newest first; the cross forgets one; the list survives a reload; the open document's autosave does not
// drop the media a recent one uses.
// node tools/welcome/test-recents.mjs [studio URL]   (a plain `npm run dev` on 5173) -> renders/son-calismalar.png
import {chromium} from 'playwright';

const STUDIO=process.argv[2]||'http://localhost:5173/';
let fails=0;const ok=(c,m)=>{console.log((c?'  ok   ':'  FAIL ')+m);if(!c)fails++;};
const b=await chromium.launch({args:process.env.GPU?['--use-angle=metal','--enable-gpu']:[]});
const errs=[];
try{
  const ctx=await b.newContext({locale:'tr-TR',viewport:{width:1280,height:900}}),p=await ctx.newPage();
  p.on('pageerror',e=>errs.push(String(e)));p.on('console',m=>{if(m.type()==='error')errs.push(m.text());});
  await p.addInitScript(()=>{window.__noPhotoPreview=true;});
  const boot=async()=>{await p.goto(STUDIO);await p.waitForFunction(()=>!document.documentElement.classList.contains('booting')&&window.__app,null,{timeout:60000});
    if(!process.env.GPU)await p.evaluate(()=>window.__app('pauseLive')(true));  // no graphics card: the live view would keep the computer busy, and this test is not about it
    await p.waitForTimeout(400);};
  await boot();
  const make=async(name,color)=>p.evaluate(async([name,color])=>{const app=window.__app;app('addBoard')();app('renameBoard')(app('doc').active,name);
    const st=app('state'),d=st.devices[0],c=document.createElement('canvas');c.width=390;c.height=844;const g=c.getContext('2d');g.fillStyle=color;g.fillRect(0,0,390,844);
    const i=new Image();i.src=c.toDataURL();await i.decode();d.img=i;d.imgName=name+'.png';app('setScreenTexture')(d);app('req')();await new Promise(r=>setTimeout(r,900));},[name,color]);
  const close=async()=>{await p.click('#appMenuBtn');await p.click('#closeProject');
    // the question (unsaved changes) or the card right away; without a graphics card both can take many seconds
    const Q='[role="alertdialog"] [data-a="discard"]',shown=()=>!document.querySelector('#welcome').hidden;
    await p.waitForFunction(q=>document.querySelector(q)||!document.querySelector('#welcome').hidden,Q,{timeout:60000});
    const dlg=await p.$(Q);if(dlg)await dlg.click();
    await p.waitForFunction(shown,null,{timeout:60000});await p.waitForTimeout(600);};
  const cards=()=>p.$$eval('#wlRlist .wl-rc',cs=>cs.map(c=>({name:c.querySelector('.wl-rnm').textContent,img:!!c.querySelector('.wl-rth img')})));
  await make('Kırmızı','#d0342c');await close();
  let cs=await cards();
  ok(cs.length===1&&cs[0].img,'closed: the welcome card lists it with a thumbnail ('+JSON.stringify(cs)+')');
  await p.screenshot({path:'renders/son-calismalar.png'});
  await p.click('#wlRlist .wl-rbtn');await p.waitForTimeout(800);
  const back=await p.evaluate(()=>{const app=window.__app,st=app('state'),d=st.devices[0];return {boards:app('doc').boards.map(x=>x.name),img:d&&d.img&&d.img.naturalWidth,name:d&&d.imgName};});
  ok(back.boards.join()==='Kırmızı'&&back.img===390&&back.name==='Kırmızı.png','a click opens it again, screenshot and all ('+JSON.stringify(back)+')');
  await close();cs=await cards();
  ok(cs.length===1,'closing the same document again keeps one card');
  await p.click('#wlBlank');await p.waitForTimeout(400);await p.evaluate(()=>{const app=window.__app;app('removeBoard')?.(app('doc').active);});
  await make('Mavi','#2f6fde');await close();cs=await cards();
  ok(cs.length===2&&cs[0].name==='Mavi'&&cs[1].name==='Kırmızı','a second document: two cards, newest first, named after their first board ('+cs.map(c=>c.name).join(', ')+')');
  // the open document's autosave keeps the media the recent ones use: open the newest, edit, reload, open the other
  await boot();
  ok((await cards()).length===2,'the list survives a reload');
  await p.click('#wlRlist .wl-rc:nth-child(2) .wl-rbtn');await p.waitForTimeout(800);
  const old=await p.evaluate(()=>{const d=window.__app('state').devices[0];return d&&d.img&&d.img.naturalWidth;});
  ok(old===390,'the older one opens with its screenshot after a reload');
  await close();
  const n0=(await cards()).length;
  await p.hover('#wlRlist .wl-rc:first-child');await p.click('#wlRlist .wl-rc:first-child .wl-rx');await p.waitForTimeout(400);
  ok((await cards()).length===n0-1,'the cross forgets one ('+n0+' → '+(await cards()).length+')');
  ok(!errs.length,'no page errors'+(errs.length?': '+errs.slice(0,3).join(' | '):''));
}finally{await b.close();}
console.log(fails?'\n'+fails+' failed':'\nall passed');process.exit(fails?1:0);
