import {RT} from '../devices/rt.js';
import {screenPixelWidth,setCoverTexture,setScreenTexture,updateChrome} from '../devices/screen.js';
import {state} from '../state/state.js';
import {onSyncUI,syncAll} from './sync.js';
import {toast} from './toast.js';
import {t} from '../lang.js';
import {$,$$} from '../util.js';

/* "Web sitesinden": captures a URL at a device's own viewport (responsive layout) through the dev server's
   /api/capture (tools/capture/vite-plugin.mjs) and puts the full-page shot on its screen, scrolled to the top.
   Each device keeps its own address (siteUrl); "Tüm cihazlara" uses one address for all of them, and devices that
   need the same viewport share one capture. The device scale factor is chosen so the shot is at least as wide as the
   device's screen texture (4096 px long edge, i.e. sharp at the 3840 px export): a phone at 390 CSS px needs ~5×,
   a laptop at 1440 ~3×. The server caps the page height in device pixels (MAX_PX_H), so a sharper shot reaches
   fewer screens down the page. */
const WIDTH={phone:390,foldable:720,widefold:840,tablet:820,laptop:1440,monitor:1920,browser:1440},DPR_MAX=8;
/* A foldable's cover screen can be the capture's target instead of its inner screen (Hedef in the Screen section;
   editor state, not the document's): the site is shot at a phone's viewport in the cover's shape and goes to d.coverImg */
let toCover=false;
const coverTarget=d=>{const o=RT.get(d.id);return toCover&&!!o&&!!o.cover;};
function setCapScreen(v){toCover=v==='cover';$$('#capScreen button').forEach(b=>b.setAttribute('aria-pressed',String(b.dataset.v===v)));}
$$('#capScreen button').forEach(b=>b.addEventListener('click',()=>setCapScreen(b.dataset.v)));
function viewport(d){
  const o=RT.get(d.id);if(!o||(o.model&&!o.screen))return null;  // an imported model: only with a marked screen
  if(coverTarget(d)){const a=o.cw/o.ch,width=390,tw=Math.round(2048*Math.min(1,a));
    return {width,height:Math.round(width/a),mobile:true,dpr:Math.min(DPR_MAX,Math.max(1,Math.ceil(tw/width*4)/4)),cover:true};}
  let a;  // screen width / height as displayed
  if(o.custom){if(!d.screenRect||!d.frameImg)return null;a=(d.screenRect.w*d.frameImg.naturalWidth)/(d.screenRect.h*d.frameImg.naturalHeight);}
  else{a=o.sw/o.sh;if(o.rotatable&&d.landscape)a=1/a;}
  const portrait=a<1,mobile=d.type==='phone'||d.type==='foldable'||d.type==='widefold'||d.type==='tablet'||((d.type==='page'||d.type==='custom'||d.type==='model')&&portrait);
  let width=WIDTH[d.type]||(portrait?390:1440);
  if(d.type==='phone'&&!portrait)width=844;else if(d.type==='tablet'&&!portrait)width=1180;
  // scale so the capture is at least as wide as the screen texture (quarter steps keep equal devices sharing one shot)
  const dpr=Math.min(DPR_MAX,Math.max(1,Math.ceil(screenPixelWidth(d)/width*4)/4));
  return {width,height:Math.round(width/a),mobile,dpr};
}
// no scheme: assume https; other schemes go to the server, which refuses them
const normalizeUrl=raw=>/^[a-z][a-z0-9+.-]*:\/\//i.test(raw)?raw:'https://'+raw;
const siteName=url=>new URL(url).hostname.replace(/^www\./,'');
// an error whose message is meant for the user as it is (e.user)
const userError=m=>Object.assign(new Error(m),{user:true});
/* One request to the dev server's endpoint: a full-page shot per target ({id, width, height, mobile, dpr}) ->
   {shots: {id: data URL}, finalUrl}. Shared by this panel and the welcome card (welcome.js), which sends one request
   per viewport to show each device's progress. */
// the endpoint: the dev server's own, or in a build the capture service (services/capture/) when the build was given
// its address (VITE_CAPTURE_URL, e.g. https://capture.example.com; docs/lansman.md). No address: no capture in the build.
const SERVICE=(import.meta.env.VITE_CAPTURE_URL||'').replace(/\/+$/,'');
const ENDPOINT=import.meta.env.DEV&&!SERVICE?'/api/capture':SERVICE+'/capture';
// opts: {wait, dark, selector} (the capture options; defaults: none)
async function captureShots(url,targets,opts={}){
  let r;
  try{r=await fetch(ENDPOINT,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(Object.assign({url,targets},opts))});}
  // no answer at all: the dev server has stopped (or the page was opened from the build / a file)
  catch(e){throw userError(t(SERVICE?'Yakalama servisine ulaşılamadı. Biraz sonra yeniden dene ya da ekran görüntüsü yükle.':'Yakalama sunucusuna ulaşılamadı. Geliştirme sunucusunu başlat (npm run dev) ve sayfayı yenile.'));}
  // a static deployment has no capture endpoint: 404, or an HTML fallback page instead of JSON
  if(r.status===404||!(r.headers.get('content-type')||'').includes('application/json'))throw userError(t('Web sitesinden yakalama yalnızca yerel geliştirme sunucusunda çalışır (npm run dev).'));
  const res=await r.json();if(r.status===429)throw userError(res.error);if(!r.ok)throw userError(t('Yakalanamadı: {m}',{m:res.error||r.statusText}));
  return res;
}
// the capture options in the Ekran section (editor settings, not part of the document)
const captureOpts=()=>({wait:+$('#capWait').value||0,dark:$('#capDark').checked,selector:$('#capSel').value.trim()});
// whether this page can capture at all: the dev server's endpoint or the configured service (a build without one never
// asks, so no 404 is logged)
let avail=null;
const captureAvailable=()=>avail||(avail=!import.meta.env.DEV&&!SERVICE?Promise.resolve(false)
  :fetch(ENDPOINT+'/ping').then(r=>r.ok&&(r.headers.get('content-type')||'').includes('application/json')).catch(()=>false));
const shotImage=src=>new Promise((ok,fail)=>{const img=new Image();img.onload=()=>ok(img);img.onerror=()=>fail(userError(t('Yakalanan görüntü açılamadı.')));img.src=src;});
// puts a captured page on a device's screen, scrolled to the top (siteUrl: the address as the user typed it)
function putShot(d,img,url,siteUrl){
  const final=new URL(url),name=siteName(url);
  if(coverTarget(d)){d.coverImg=img;d.coverImgName=name;d.siteUrl=siteUrl;setCoverTexture(d);return;}
  if(d.video){d.video.pause();d.video=null;d.videoName='';if(d.tracks)delete d.tracks.scroll;}  // a screen video gives way to the shot (one or the other)
  d.img=img;d.imgName=name;d.scroll=0;d.fit='cover';d.siteUrl=siteUrl;
  if(d.type==='browser'){d.url=name+(final.pathname!=='/'?final.pathname:'');updateChrome(d);}
  setScreenTexture(d);
}
const input=$('#captureUrl'),one=$('#captureBtn'),all=$('#captureAllBtn'),liveBtn=$('#liveBtn');
/* The live window (record.js, dev server only): "Siteyi aç…" (and Enter in the field) opens the site inside the studio;
   the screenshot (this device or all, visible area or full page) or the recording is taken from there, as the user
   left the page (logged in, banners closed). record.js registers it; without it (a build with the capture service)
   the direct Yakala / Tüm cihazlara buttons show instead. */
let live=null;
// Bekle (seconds after load) only applies to the direct capture: in the window the user waits for the page themselves
function setLiveCapture(fn){live=fn;$('#captureDirect').hidden=!!fn;liveBtn.hidden=$('#liveHint').hidden=!fn;$('#capWait').closest('.row').hidden=!!fn;}
liveBtn.addEventListener('click',()=>{const raw=input.value.trim();if(!raw){input.focus();return;}if(live)live(raw);});
// the viewport groups of the devices to shoot: [{target: {id, width, height, mobile, dpr}, devices}] (equal viewports share one shot)
function shotGroups(devices){
  const groups=new Map();
  devices.forEach(d=>{const v=viewport(d);if(!v)return;const id=[v.width,v.height,v.mobile?'m':'d',v.dpr,v.cover?'c':''].join('-');
    if(!groups.has(id))groups.set(id,{target:Object.assign({id},v),devices:[]});groups.get(id).devices.push(d);});
  return [...groups.values()];
}
// The field shows the selected device's own address; typing stores it on that device.
input.addEventListener('input',()=>{const d=state.devices.find(x=>x.id===state.selected);if(d)d.siteUrl=input.value.trim();});
onSyncUI(d=>{if(d&&document.activeElement!==input)input.value=d.siteUrl||'';});
// everyDevice=false: only the selected device; true: the same address on every device
async function capture(everyDevice){
  let raw=input.value.trim();if(!raw){input.focus();return;}
  if(live){live(raw);return;}
  raw=normalizeUrl(raw);
  const devices=everyDevice?state.devices:state.devices.filter(d=>d.id===state.selected);
  const groups=shotGroups(devices);
  if(!groups.length){toast(t('Yakalanacak ekran yok. Kendi çerçeven için önce bir çerçeve PNG\u2019si yükle.'));return;}
  const btn=everyDevice?all:one,label=btn.textContent;
  one.disabled=all.disabled=true;btn.textContent=t('Yakalanıyor…')+(groups.length>1?' '+t('({n} görünüm)',{n:groups.length}):'');
  try{
    const res=await captureShots(raw,groups.map(g=>g.target),captureOpts());
    const name=siteName(res.finalUrl||raw);
    for(const g of groups){const img=await shotImage(res.shots[g.target.id]);g.devices.forEach(d=>putShot(d,img,res.finalUrl||raw,input.value.trim()));}
    syncAll();toast(res.missing?t('Seçici sayfada bulunamadı: sayfa en üstten yakalandı.'):t(everyDevice?'{s} tüm cihazlara yerleştirildi.':'{s} bu cihaza yerleştirildi.',{s:name})+' '+t('Ekranın üzerinde tekerlekle kaydırabilirsin.'));
  }catch(e){toast(e.user?e.message:t('Yakalanamadı: {m}',{m:e.message||e}));}
  finally{one.disabled=all.disabled=false;btn.textContent=label;}
}
one.addEventListener('click',()=>capture(false));
all.addEventListener('click',()=>capture(true));
input.addEventListener('keydown',e=>{if(e.key==='Enter'){e.preventDefault();capture(false);}});
// a build without a capture service shows no address field
captureAvailable().then(ok=>{if(!ok)input.closest('.capture').style.display='none';});

// the screen recording (record.js) opens the site at the same viewport
export {coverTarget,captureAvailable,captureOpts,captureShots,setLiveCapture,shotGroups,shotImage,normalizeUrl,putShot,siteName,viewport};
