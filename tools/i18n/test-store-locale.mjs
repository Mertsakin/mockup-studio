// Store localisation (ui/i18n.js, render/text.js), end to end in headless Chromium: a document in Turkish, English,
// Japanese and Arabic; screens per language loaded from file names onto two boards; switching languages swaps the
// texts and the screens (live board and the other one), Japanese gets a Noto fallback font, Arabic runs right to left
// with left / right alignment mirrored, a per-language font replaces the texts' own, and the screens survive a
// project file round trip. Exports renders/store-locale-<lang>.png for a look.
// node tools/i18n/test-store-locale.mjs [studio URL]   (a plain `npm run dev` on 5173)
import {chromium} from 'playwright';
import fs from 'fs';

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
  await p.waitForTimeout(500);

  // two boards with a phone each, a left-aligned title on the first; four languages
  const setup=await p.evaluate(async()=>{
    const app=window.__app,doc=app('doc');
    app('addBoard')();await new Promise(r=>setTimeout(r,600));app('addBoard')();await new Promise(r=>setTimeout(r,600));app('activate')(doc.boards[0].id);await new Promise(r=>setTimeout(r,300));
    const it=app('addText')({text:'Merhaba dünya',align:'left',x:.5,y:.12,size:.08});
    it.loc={en:'Hello world',ja:'こんにちは世界',ar:'مرحبا بالعالم'};
    doc.langs=['tr','en','ja','ar'];doc.lang='tr';
    // screens: a coloured image per file, named with the language code
    const file=(name,color)=>new Promise(res=>{const c=document.createElement('canvas');c.width=390;c.height=844;const g=c.getContext('2d');
      g.fillStyle=color;g.fillRect(0,0,390,844);g.fillStyle='#fff';g.font='bold 60px sans-serif';g.fillText(name,30,420);
      c.toBlob(bl=>res(new File([bl],name,{type:'image/png'})),'image/png');});
    const files=[await file('01.en.png','#2f6fde'),await file('02.en.png','#1d4aa8'),await file('01_ja.png','#d0342c'),await file('02_ja.png','#8f1d17'),
      await file('ar-01.png','#1f8a4c'),await file('notes.png','#777')];
    await app('importScreens')(files);
    const devs=()=>doc.boards.map(bd=>bd.id===doc.active?app('state').devices:bd.snap.devices);
    return {boards:doc.boards.length,locs:devs().map(ds=>ds.map(d=>Object.keys(d.loc||{}).sort().join(','))),langs:doc.langs.join(',')};
  });
  ok(setup.boards===2,'two boards');
  ok(setup.locs[0][0]==='ar,en,ja'&&setup.locs[1][0]==='en,ja','screens filed per language and board ('+JSON.stringify(setup.locs)+')');

  const state=lang=>p.evaluate(async l=>{
    const app=window.__app,doc=app('doc'),st=app('state');app('ui/i18n.js:setLang')(l);
    // the other boards' thumbnails are redrawn by switching to them for a frame: wait until the first board is back
    for(let i=0;i<200&&(doc.boards.some(bd=>!bd.thumb&&bd.id!==doc.active)||doc.active!==doc.boards[0].id);i++)await new Promise(r=>setTimeout(r,25));
    const it=st.items.find(x=>x.kind==='text');await app('fontsReady')(st.items);
    const other=doc.boards.find(bd=>bd.id!==doc.active).snap.devices[0];
    return {lang:doc.lang,text:it.text,align:app('alignOf')(it),dir:app('dirOf')(it),family:app('familyOf')(it),
      live:st.devices[0].imgName||null,other:other.imgName||null,
      noto:[...document.fonts].filter(f=>/Noto/.test(f.family)&&f.status==='loaded').map(f=>f.family).filter((v,i,a)=>a.indexOf(v)===i)};
  },lang);
  const shot=async lang=>{const data=await p.evaluate(async()=>{const app=window.__app,st=app('state');st.size=1080;st.format='png';
    const bl=await app('renderExport')(()=>{});const r=new FileReader();return new Promise(res=>{r.onload=()=>res(r.result);r.readAsDataURL(bl);});});
    fs.mkdirSync('renders',{recursive:true});fs.writeFileSync('renders/store-locale-'+lang+'.png',Buffer.from(data.split(',')[1],'base64'));};

  let s=await state('en');
  ok(s.text==='Hello world'&&s.live==='01.en.png'&&s.other==='02.en.png','English: text and both boards screens '+JSON.stringify(s));
  ok(s.align==='left'&&s.dir==='ltr','English: left aligned, left to right');
  s=await state('ja');await shot('ja');
  ok(s.text==='こんにちは世界'&&s.live==='01_ja.png'&&s.other==='02_ja.png','Japanese: text and screens');
  ok(s.noto.includes('Noto Sans JP'),'Japanese: Noto Sans JP loaded as the fallback ('+s.noto.join(', ')+')');
  s=await state('ar');await shot('ar');
  ok(s.text==='مرحبا بالعالم'&&s.live==='ar-01.png','Arabic: text and its own screen');
  ok(s.other===null,'Arabic: the board without an Arabic screen shows the base\'s (none)');
  ok(s.align==='right'&&s.dir==='rtl','Arabic: right to left, left alignment mirrored to the right');
  ok(s.noto.includes('Noto Sans Arabic'),'Arabic: Noto Sans Arabic loaded');
  s=await state('tr');
  ok(s.text==='Merhaba dünya'&&s.live===null&&s.other===null&&s.align==='left','back to Turkish: text, no screens, left aligned');

  // a font for one language replaces the texts' own while it is shown
  const f=await p.evaluate(async()=>{const app=window.__app,doc=app('doc'),st=app('state');doc.langFonts={en:'Playfair Display'};
    const settle=async()=>{for(let i=0;i<200&&(doc.boards.some(bd=>!bd.thumb&&bd.id!==doc.active)||doc.active!==doc.boards[0].id);i++)await new Promise(r=>setTimeout(r,25));};
    app('ui/i18n.js:setLang')('en');await settle();const it=st.items.find(x=>x.kind==='text'),a=app('familyOf')(it);app('ui/i18n.js:setLang')('tr');await settle();return [a,app('familyOf')(st.items.find(x=>x.kind==='text'))];});
  ok(f[0]==='Playfair Display'&&f[1]==='Inter','per-language font: '+f.join(' → '));

  // the screens survive a project file (images inlined, keys resolved back)
  const rt=await p.evaluate(async()=>{const app=window.__app,doc0=()=>app('doc');
    const {blob}=await app('toProjectFile')(app('docSnapshot')());const d=await app('fromProjectFile')(blob);
    app('applyDoc')(d);await new Promise(r=>setTimeout(r,300));app('ui/i18n.js:setLang')('ja');
    for(let i=0;i<200&&(doc0().boards.some(bd=>!bd.thumb&&bd.id!==doc0().active)||doc0().active!==doc0().boards[0].id);i++)await new Promise(r=>setTimeout(r,25));
    const st=app('state'),doc=app('doc');const r={live:st.devices[0].imgName,fonts:JSON.stringify(doc.langFonts)};app('ui/i18n.js:setLang')('tr');return r;});
  ok(rt.live==='01_ja.png'&&rt.fonts==='{"en":"Playfair Display"}','project file round trip keeps screens and fonts ('+JSON.stringify(rt)+')');
  ok(!errs.length,'no page errors'+(errs.length?': '+errs.slice(0,3).join(' | '):''));
}finally{await b.close();}
console.log(fails?'\n'+fails+' failed':'\nall passed');process.exit(fails?1:0);
