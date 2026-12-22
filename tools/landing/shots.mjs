// Landing page screen content: screenshots the sample app screens (tools/landing/screens/*.html) and the studio's own
// UI into tools/landing/src/, where the landing render scene picks them up as device screenshots.
// Usage: node tools/landing/shots.mjs [en]   (en: the same screens in English, into tools/landing/src/en/)
import {chromium} from 'playwright';
import {createServer} from 'vite';
import fs from 'node:fs';
import path from 'node:path';
import {fileURLToPath,pathToFileURL} from 'node:url';
const ROOT=path.resolve(path.dirname(fileURLToPath(import.meta.url)),'..','..'),EN=process.argv[2]==='en',SRC='/tools/landing/src/'+(EN?'en/':''),OUT=path.join(ROOT,SRC);
fs.mkdirSync(OUT,{recursive:true});
// the sample app's texts in English, by their Turkish source (whole text nodes)
const WORDS={'Geri':'Back','Fotoğraf kalitesi':'Photo quality','örnek':'samples','%72':'72%','Işık':'Light','İki softbox':'Two softboxes','Çözünürlük':'Resolution','Kadraj':'Framing',
  'Gürültü giderme':'Denoising','Açık':'On','PNG olarak kaydet':'Save as PNG','Şablonlar':'Templates','Tümü':'All','Kare':'Square','Sunum':'Slides','Lacivert dizüstü':'Navy laptop',
  'Story kahraman':'Story hero','Krem tablet':'Cream tablet','Banner masaüstü':'Desktop banner','Projeler':'Projects','Varlıklar':'Assets','Hesap':'Account','Günaydın, Deniz':'Good morning, Deniz',
  'Projelerin':'Your projects','mockup':'mockups','artboard':'artboards','dışa aktarım':'exports','Son çalışmalar':'Recent work','Uygulama tanıtımı':'App launch','2 sa önce':'2 h ago','Gece paneli':'Night dashboard','dün':'yesterday','3 gün önce':'3 days ago'};
const server=await createServer({root:ROOT,logLevel:'error',server:{port:0,strictPort:false,hmr:false}});
await server.listen();const url=server.resolvedUrls.local[0];
const browser=await chromium.launch({args:['--use-angle=metal']});
try{
  // phone screens
  for(const n of ['app-light','app-dark','app-gallery']){
    const ctx=await browser.newContext({viewport:{width:390,height:844},deviceScaleFactor:3});
    const p=await ctx.newPage();await p.goto(pathToFileURL(path.join(ROOT,'tools/landing/screens',n+'.html')).href);
    if(EN)await p.evaluate(W=>{const w=document.createTreeWalker(document.body,NodeFilter.SHOW_TEXT);let n;while((n=w.nextNode())){const k=n.data.trim();if(W[k])n.data=n.data.replace(k,W[k]);}},WORDS);
    await p.evaluate(()=>document.fonts.ready);await p.screenshot({path:path.join(OUT,n+'.png')});await ctx.close();console.log(n);
  }
  // the studio itself, with a template open (laptop / monitor screens)
  const studio=async(name,w,h,template)=>{
    const ctx=await browser.newContext({viewport:{width:w,height:h},deviceScaleFactor:2,locale:EN?'en-US':'tr-TR'});
    const p=await ctx.newPage();p.on('pageerror',e=>console.error('page error',e.message));
    await p.addInitScript(()=>{window.__noPhotoPreview=true;});
    await p.goto(url);await p.waitForFunction(()=>window.__app&&!document.documentElement.classList.contains('booting'),null,{timeout:60000});
    await p.evaluate(async ([id,SRC])=>{const app=window.__app;if(!app('hasBoard')())app('addBoard')();app('applyTemplate')(id);
      // give the template's devices screen content (the sample screens captured above)
      const load=src=>new Promise((res,rej)=>{const i=new Image();i.onload=()=>res(i);i.onerror=rej;i.src=src;});
      for(const d of app('state').devices){d.img=await load(SRC+(d.type==='phone'?'app-light.png':'app-gallery.png'));d.imgName='ekran.png';app('setScreenTexture')(d);}
      app('req')();},[template,SRC]);
    await p.evaluate(()=>new Promise(r=>setTimeout(r,2500)));
    await p.screenshot({path:path.join(OUT,name+'.png')});await ctx.close();console.log(name);
  };
  // the tablet's screen (showcases-tablet.png) stays as captured before the template gallery was removed
  // the studio with a laptop + phone and a desktop set-up open (inline scenes: the old templates are gone)
  await studio('studio-laptop',1440,900,{ratio:'1:1',bg:{bg:'pattern',pattern:'glow',pbase:'#0a0b10',paccent:'#3b2f8f'},lights:'İki softbox',scene:{rx:10,ry:-22,zoom:1.2,panY:.02},
    devices:[{type:'laptop',colorKey:'graphite',glare:false},{type:'phone',colorKey:'graphite',px:18,py:-4,pz:7,ry:-18,glare:false}]});
  await studio('studio-monitor',1920,1080,{ratio:'21:9',bg:{bg:'gradient',bg1:'#dfe6ff',bg2:'#f4dcea'},lights:'Yumuşak tavan',floor:true,settle:true,scene:{rx:8,ry:0,zoom:1.1},
    devices:[{type:'monitor'},{type:'laptop',px:-31,py:-10.25,pz:8,ry:22},{type:'tablet',colorKey:'white',px:30,pz:6,ry:-20,landscape:true}]});
}finally{await browser.close();await server.close();}
