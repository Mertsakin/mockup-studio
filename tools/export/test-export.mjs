/* The export menu end to end: sizes as they come out, file names, a ZIP of boards with different settings, WebP, the
   clipboard, 2x custom boards; and a batch that goes on while the studio's tab is in the background (a real hidden
   tab: Chromium without Playwright's switches, over CDP).
   node tools/export/test-export.mjs [http://localhost:5173/]   (GPU=1: the graphics card) */
import {spawn} from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import JSZip from 'jszip';
import {createRequire} from 'node:module';
import {chromium} from 'playwright';

const {ws:WebSocket}=createRequire(import.meta.url)('playwright-core/lib/utilsBundle');

const URL0=process.argv[2]||'http://localhost:5173/',GL=process.env.GPU?['--use-angle=metal']:['--use-angle=swiftshader','--enable-unsafe-swiftshader'],SLOW=process.env.GPU?1:4;
let bad=0;const ok=(c,m)=>{console.log((c?'ok    ':'FAIL  ')+m);if(!c)bad++;};
const tmp=fs.mkdtempSync(path.join(os.tmpdir(),'export-test-'));

async function menu(){
  const browser=await chromium.launch({args:GL}),ctx=await browser.newContext({locale:'tr-TR',viewport:{width:1280,height:800},acceptDownloads:true,permissions:['clipboard-read','clipboard-write']}),page=await ctx.newPage(),errors=[];
  page.setDefaultTimeout(60000*SLOW);page.on('pageerror',e=>errors.push(e.message));
  try{
    await page.addInitScript(()=>{window.__noPhotoPreview=true;});await page.goto(URL0);
    await page.waitForFunction(()=>window.__app&&!document.documentElement.classList.contains('booting'));
    await page.evaluate(async()=>{const a=window.__app,B=n=>a('ui/boards.js:'+n);if(!B('hasBoard')())B('addBoard')();
      a('applyComp')({n:'x',items:[{type:'phone'}],scene:{rx:-6,ry:26,rz:0}});Object.assign(a('state'),{bg:'transparent',ratio:'1:1',size:1080,format:'png'});
      B('addBoard')();Object.assign(a('state'),{ratio:'1:1',size:1920,format:'jpg'});B('renameBoard')(a('doc').boards[1].id,'Kış Açılışı');
      B('addBoard')();Object.assign(a('state'),{ratio:'custom',customW:600,customH:315,format:'png24'});
      B('activate')(a('doc').boards[0].id);a('syncAll')();});
    const open=async()=>{await page.waitForFunction(()=>!document.querySelector('.scrim.busy:not([hidden])'));await page.click('#exportMenuBtn');};
    const get=async sel=>{const [d]=await Promise.all([page.waitForEvent('download'),page.click(sel)]),f=path.join(tmp,'f');await d.saveAs(f);return [d.suggestedFilename(),fs.readFileSync(f)];};
    const kind=b=>b[0]===137?'png':b.toString('ascii',8,12)==='WEBP'?'webp':'jpg';
    const look=b=>page.evaluate(async([u,k])=>{const i=await createImageBitmap(await (await fetch(u)).blob()),c=new OffscreenCanvas(i.width,i.height),g=c.getContext('2d');g.drawImage(i,0,0);return k+' '+i.width+'×'+i.height+(g.getImageData(0,0,1,1).data[3]?'':' transparent');},['data:image/x;base64,'+b.toString('base64'),kind(b)]);
    await open();
    ok((await page.$$eval('#size option',o=>o.map(x=>x.textContent).join())).includes('3840 × 3840'),'the size list names the pixels of the file');
    await page.selectOption('#format','webp');
    let [n,b]=await get('#export');ok(n==='artboard-1.webp'&&await look(b)==='webp 1080×1080 transparent','one board: '+n+', '+await look(b));
    const kept=()=>page.evaluate(()=>{const a=window.__app;a('storeActive')();return JSON.stringify(a('doc').boards.map(x=>[x.snap.state.size,x.snap.state.format]));}),before=await kept();
    await open();[n,b]=await get('#exportBoards');
    const z=await JSZip.loadAsync(b),got={};for(const k of Object.keys(z.files))got[k]=await look(await z.files[k].async('nodebuffer'));
    ok(n==='artboardlar.zip'&&got['artboard-1.webp']==='webp 1080×1080 transparent'&&(got['kis-acilisi.webp']||'').startsWith('webp 1080×1080')&&got['artboard-3.png']==='png 600×315','every board with the menu\'s size and format, a store board its own: '+JSON.stringify(got));
    await open();ok(await kept()===before,'the boards keep their own settings');
    await page.click('#exportCopy');await page.waitForFunction(()=>/panoya/.test(document.querySelector('#toast').textContent));
    const clip=await page.evaluate(async()=>{const i=await navigator.clipboard.read(),m=await createImageBitmap(await i[0].getType('image/png'));return m.width+'×'+m.height;}).catch(e=>e.message);ok(clip==='1080×1080','the clipboard has the picture ('+clip+')');
    await page.evaluate(()=>{const a=window.__app;a('ui/boards.js:activate')(a('doc').boards[2].id);navigator.clipboard.write=()=>Promise.reject(new Error('refused'));});
    await open();await page.selectOption('#artScale','2');[n,b]=await get('#export');ok(n==='artboard-3@2x.png'&&await look(b)==='png 1200×630','a custom board at 2x: '+n+', '+await look(b));
    await open();[n]=await get('#exportCopy');ok(n==='artboard-3.png','a refused clipboard gives a download');
    ok(!errors.length,'no page errors '+errors.slice(0,3).join(' | '));
  }finally{await browser.close();}
}

async function background(){
  const p=spawn(chromium.executablePath(),['--headless=new','--remote-debugging-port=0','--user-data-dir='+path.join(tmp,'profile'),'--no-first-run','--no-sandbox','--window-size=1200,800',...GL,URL0],{stdio:['ignore','ignore','pipe']});
  try{
    const port=await new Promise((r,f)=>{let s='';p.stderr.on('data',d=>{s+=d;const m=s.match(/DevTools listening on ws:\/\/[^:]+:(\d+)/);if(m)r(m[1]);});setTimeout(()=>f(new Error('Chromium did not start')),20000);});
    const J=async(u,method='GET')=>(await fetch('http://127.0.0.1:'+port+u,{method})).json(),wait=ms=>new Promise(r=>setTimeout(r,ms));
    let t=null;for(let i=0;i<80&&!t;i++){t=(await J('/json/list')).find(x=>x.type==='page'&&x.url.startsWith(URL0));if(!t)await wait(250);}
    const ws=new WebSocket(t.webSocketDebuggerUrl);await new Promise(r=>{ws.onopen=r;});let id=0;const pend={};ws.onmessage=e=>{const d=JSON.parse(e.data);if(pend[d.id])pend[d.id](d.result);};
    const ev=async s=>{const r=await new Promise(r=>{pend[++id]=r;ws.send(JSON.stringify({id,method:'Runtime.evaluate',params:{expression:s,awaitPromise:true,returnByValue:true}}));});if(r.exceptionDetails)throw new Error(r.exceptionDetails.exception.description);return r.result.value;};
    const until=async(s,ms)=>{const e=Date.now()+ms;while(Date.now()<e){if(await ev(s))return true;await wait(200);}return false;};
    await until("!!window.__app&&!document.documentElement.classList.contains('booting')",60000);
    await ev("(async()=>{window.__noPhotoPreview=true;const a=__app,B=n=>a('ui/boards.js:'+n);if(!B('hasBoard')())B('addBoard')();for(let i=0;i<3;i++){if(i)B('addBoard')();Object.assign(a('state'),{ratio:'custom',customW:480,customH:480});}HTMLAnchorElement.prototype.click=function(){window.got=this.download;};await new Promise(r=>setTimeout(r,500));})()");
    const n=await J('/json/new?about:blank','PUT');await fetch('http://127.0.0.1:'+port+'/json/activate/'+n.id);
    ok(await until("document.visibilityState==='hidden'",10000),'the studio\'s tab is in the background');
    const t0=Date.now();await ev("document.querySelector('#exportBoards').click()");
    ok(await until("window.got==='artboards.zip'||window.got==='artboardlar.zip'",25000*SLOW),'a batch of three finishes there ('+((Date.now()-t0)/1000).toFixed(1)+' s)');
    // the timers' own pace: twenty short waits, a second each when the tab is held back
    const ms=await ev("(async()=>{const s=__app('keepAwake')(),t=performance.now();for(let i=0;i<20;i++)await new Promise(r=>setTimeout(r,0));const d=performance.now()-t;s();return d;})()");
    ok(ms<2000,'twenty short waits take '+Math.round(ms)+' ms');ok(await ev("/native code/.test(setTimeout.toString())"),'the page\'s own timers are back afterwards');
    ws.close();
  }finally{const gone=new Promise(r=>p.on('exit',r));p.kill();await gone;}
}
try{for(const f of [menu,background])try{await f();}catch(e){ok(false,f.name+': '+e.message.split('\n')[0]);}}
finally{fs.rmSync(tmp,{recursive:true,force:true,maxRetries:5,retryDelay:200});}
process.exit(bad?1:0);
