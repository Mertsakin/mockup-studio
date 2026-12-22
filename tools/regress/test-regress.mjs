// Guards the picture itself: the screenshot's colours in an export, the edges of a transparent PNG, GPU memory over
// rebuilds, and a set of reference scenes against tools/regress/ref/*.png. Software rendering (SwiftShader) by default,
// so the pictures are the same on every machine; small, and compared with a tolerance.
//   node tools/regress/test-regress.mjs [studio URL]   UPDATE=1 rewrites the references (look at them before committing)
//   GPU=1: colours and memory on the graphics card.  PHOTO=1: colours and edges in photo quality instead (path
//   tracing; needs a graphics card, about two minutes)
// Differing scenes leave renders/regress/<name>.png (reference | now | difference).
import fs from 'node:fs';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {chromium} from 'playwright';
import {PNG} from 'pngjs';

const HERE=path.dirname(fileURLToPath(import.meta.url)),REF=path.join(HERE,'ref'),OUT=path.join(HERE,'..','..','renders','regress');
const STUDIO=process.argv[2]||'http://localhost:5173/',UPDATE=!!process.env.UPDATE,PHOTO=!!process.env.PHOTO;
let fails=0;const ok=(c,m)=>{console.log((c?'  ok   ':'  FAIL ')+m);if(!c)fails++;};
// the pictures' width (small: software rendering), the width for colours and edges, and what counts as different: the
// mean difference, and the share of pixels off by more than 32
const W=300,SIZE=540,MEAN=1.6,SHARE=.012;
const SCENES=[
  {n:'phone',items:[{type:'phone'}],scene:{rx:8,ry:26}},
  {n:'phone-back',items:[{type:'phone',colorKey:'graphite'}],scene:{rx:6,ry:155}},
  {n:'phone-lying',items:[{type:'phone'}],scene:{rx:-52,ry:0,rz:38}},
  {n:'laptop',items:[{type:'laptop',colorKey:'graphite'}],scene:{rx:14,ry:-28}},
  {n:'laptop-back',items:[{type:'laptop',colorKey:'graphite'}],scene:{rx:10,ry:150}},
  {n:'monitor',items:[{type:'monitor'}],scene:{rx:6,ry:20}},
  {n:'tablet-silver',items:[{type:'tablet',colorKey:'silver'}],scene:{rx:8,ry:-24}},
  {n:'fold',items:[{type:'foldable',foldAngle:110}],scene:{rx:10,ry:20}},
  // a document from before "devices stand on the floor": the scene turns, the camera stays level
  {n:'old-document',items:[{type:'phone'}],scene:{rx:-8,ry:26},stand:false},
];
// the pictures always in software; colours and memory on the graphics card where there is one (GPU=1), several times faster
const SOFT=['--use-angle=swiftshader','--enable-unsafe-swiftshader'],CARD=['--use-angle=metal','--enable-gpu'],browsers=[];
const errs=[];
const open=async args=>{
  const b=await chromium.launch({args});browsers.push(b);
  const p=await (await b.newContext({locale:'en-US',viewport:{width:700,height:460}})).newPage();
  p.on('pageerror',e=>errs.push(String(e)));
  await p.addInitScript(()=>{window.__noPhotoPreview=true;});
  await p.goto(STUDIO);await p.waitForFunction(()=>window.__app&&!document.documentElement.classList.contains('booting'),null,{timeout:120000});
  await p.evaluate(async()=>{
    const app=window.__app,st=app('state');if(!app('hasBoard')())app('addBoard')();
    if(document.fonts)await document.fonts.ready;
    app('pauseLive')(true);  // only the exports render: the live view would keep a software renderer busy
    // the test screenshot: flat patches of known colours
    const PATCH=['#ffffff','#000000','#808080','#ff0000','#00c853','#0a66ff','#ffcc00','#f4f5f7','#1a1a2e','#e07a6a'];
    const chart=wide=>{const c=document.createElement('canvas');c.width=wide?1600:1170;c.height=wide?1000:2532;const g=c.getContext('2d');PATCH.forEach((k,i)=>{g.fillStyle=k;g.fillRect(0,c.height*i/PATCH.length,c.width,c.height/PATCH.length+1);});
      return new Promise(r=>{const i=new Image();i.onload=()=>r(i);i.src=c.toDataURL();});};
    const tall=await chart(false),wide=await chart(true);
    window.T={PATCH,
      setup(o){app('applyComp')({n:'x',items:o.items.map(i=>Object.assign({},i)),scene:Object.assign({rz:0},o.scene)});
        st.stand=o.stand!==false;st.ratio='4:5';Object.assign(st,{bg:'solid',solid:'#e6e8ec'},o.bg||{});
        st.devices.forEach(d=>{d.img=/laptop|monitor|browser/.test(d.type)?wide:tall;d.imgName='chart';d.statusBar=false;app('setScreenTexture')(d);});
        app('layout')();app('refit')();app('applyTransform')();app('scheduleEnv')(true);},
      async shot(o){Object.assign(st,{format:'png',quality:'fast'},o);const bm=await createImageBitmap(await app('renderExport')(()=>{}));const c=document.createElement('canvas');c.width=bm.width;c.height=bm.height;const g=c.getContext('2d',{willReadFrequently:true});g.drawImage(bm,0,0);return {c,g};}};
  });
  return p;
};
async function colours(p,quality){
  const bad=await p.evaluate(async({quality,SIZE})=>{const app=window.__app,V=app('THREE').Vector3,T=window.T,out=[];
    for(const ry of [0,32]){T.setup({items:[{type:'phone'}],scene:{rx:0,ry}});const {c,g}=await T.shot({size:SIZE,quality});
      const o=app('RT').get(app('state').devices[0].id),cam=app('camera');app('view').aspect=c.width/c.height;app('applyTransform')();
      T.PATCH.forEach((hex,i)=>{const v=new V(-o.sw*.25,o.sh*(.5-(i+.5)/10),0);o.screen.localToWorld(v);v.project(cam);
        const px=g.getImageData(Math.round((v.x+1)/2*c.width),Math.round((1-v.y)/2*c.height),1,1).data,want=[1,3,5].map(k=>parseInt(hex.slice(k,k+2),16));
        const d=Math.max(...want.map((w,k)=>Math.abs(w-px[k])));if(d>2)out.push(hex+' → '+[...px].slice(0,3).join(',')+' (yaw '+ry+')');});}
    return out;},{quality,SIZE});
  ok(!bad.length,quality+': the screenshot’s colours come out unchanged'+(bad.length?': '+bad.join('; '):''));
}
// a transparent PNG in photo quality: a pixel the device covers in part is as transparent as in fast quality (the grey
// floor the shadows are caught on used to fill it up: an opaque light fringe). The upper half: no shadow behind it there
async function edges(p){
  const r=await p.evaluate(async({SIZE})=>{const T=window.T;T.setup({items:[{type:'tablet',colorKey:'graphite'}],scene:{rx:14,ry:26},bg:{bg:'transparent'}});
    const get=async quality=>{const {c,g}=await T.shot({size:SIZE,quality});return {w:c.width,h:c.height,a:g.getImageData(0,0,c.width,c.height).data};};
    const f=await get('fast'),q=await get('photo');let edge=0,full=0;
    for(let i=0;i<f.w*Math.floor(f.h/2);i++){const A=f.a[i*4+3];if(A<40||A>170)continue;edge++;if(q.a[i*4+3]>A+30)full++;}
    return {edge,full};},{SIZE});
  ok(r.edge>200&&r.full/r.edge<.02,'photo: no light fringe on a transparent PNG ('+r.full+' of '+r.edge+' edge pixels too opaque)');
}
async function memory(p){
  const grown=await p.evaluate(async()=>{const app=window.__app,info=app('renderer').info,T=window.T,out=[];const frames=()=>new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r)));
    for(const type of ['phone','tablet','foldable','laptop','monitor','browser']){T.setup({items:[{type}],scene:{rx:6,ry:20}});const d=app('state').devices[0];
      const turn=async n=>{for(let i=0;i<n;i++){app('rebuild')(d);await frames();}};
      await turn(2);const a=[info.memory.textures,info.memory.geometries];await turn(4);const b=[info.memory.textures,info.memory.geometries];
      if(b[0]>a[0]||b[1]>a[1])out.push(type+' textures '+a[0]+' → '+b[0]+', geometries '+a[1]+' → '+b[1]);}
    return out;});
  ok(!grown.length,'rebuilding a device leaves nothing behind on the GPU'+(grown.length?': '+grown.join('; '):''));
}
async function scenes(p,list){
  for(const s of list){
    const url=await p.evaluate(async({s,W})=>{const T=window.T;T.setup(s);return (await T.shot({size:W})).c.toDataURL('image/png');},{s,W});
    const buf=Buffer.from(url.split(',')[1],'base64'),file=path.join(REF,s.n+'.png');
    if(UPDATE){fs.mkdirSync(REF,{recursive:true});fs.writeFileSync(file,buf);console.log('  wrote '+file);continue;}
    if(!fs.existsSync(file)){ok(false,s.n+': no reference (UPDATE=1 makes one)');continue;}
    const now=PNG.sync.read(buf),ref=PNG.sync.read(fs.readFileSync(file));
    if(now.width!==ref.width||now.height!==ref.height){ok(false,s.n+': size '+now.width+'×'+now.height+', reference '+ref.width+'×'+ref.height);continue;}
    let sum=0,off=0;const n=ref.width*ref.height,sheet=new PNG({width:ref.width*3,height:ref.height});
    for(let i=0;i<n;i++){let m=0;for(let k=0;k<3;k++){const d=Math.abs(now.data[i*4+k]-ref.data[i*4+k]);sum+=d;m=Math.max(m,d);}if(m>32)off++;
      const x=i%ref.width,y=(i-x)/ref.width,at=c=>(y*sheet.width+x+c*ref.width)*4;for(let k=0;k<3;k++){sheet.data[at(0)+k]=ref.data[i*4+k];sheet.data[at(1)+k]=now.data[i*4+k];sheet.data[at(2)+k]=Math.min(255,m*4);}for(let c=0;c<3;c++)sheet.data[at(c)+3]=255;}
    const mean=sum/n/3,share=off/n,good=mean<=MEAN&&share<=SHARE;
    if(!good){fs.mkdirSync(OUT,{recursive:true});fs.writeFileSync(path.join(OUT,s.n+'.png'),PNG.sync.write(sheet));}
    ok(good,'scene '+s.n+' looks like its reference (mean '+mean.toFixed(2)+', '+(share*100).toFixed(2)+'% of pixels off)'+(good?'':' → renders/regress/'+s.n+'.png'));
  }
}
try{
  if(PHOTO){const p=await open(CARD);await colours(p,'photo');await edges(p);}
  else if(UPDATE)await scenes(await open(SOFT),SCENES);
  else await Promise.all([open(process.env.GPU?CARD:SOFT).then(async p=>{await colours(p,'fast');await memory(p);}),open(SOFT).then(p=>scenes(p,SCENES))]);
  ok(!errs.length,'no page errors'+(errs.length?': '+errs.slice(0,3).join(' | '):''));
}finally{await Promise.all(browsers.map(b=>b.close()));}
console.log(fails?'\n'+fails+' failed':'\nall passed');process.exit(fails?1:0);
