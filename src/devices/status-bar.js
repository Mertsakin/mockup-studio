/* The status bar on a phone's or tablet's screen: the time on the left, signal, Wi-Fi and battery on the right, drawn
   generic (no brand's own glyphs; the time is the user's, 12:30 by default). d.statusBar (true on new phones and
   tablets; older documents without the field keep their screens as they were), d.statusTime, d.statusStyle:
   'auto' (the bar takes the colour of the content's top edge, icons dark or light against it) | 'light' (white bar,
   dark icons) | 'dark' (black bar, light icons) | 'clear' (no bar of its own: the content runs to the top and the
   icons sit on it, dark or light against what is under them) | 'custom' (the user's colours: statusBg for the bar,
   statusInk for the time and icons). Except when clear, the bar sits above the content as on
   a real phone: the screenshot starts below it (contentTop), so a captured web page keeps its header in view.
   A native screenshot already has its own bar: image-input.js turns ours off when the image has the screen's exact
   shape (nativeShot). */
import {RT} from './rt.js';

const STATUS_DEFAULT={statusBar:true,statusTime:'12:30',statusStyle:'auto',statusBg:'#ffffff',statusInk:'#0b0b0d'};
const statusFor=type=>type==='phone'||type==='tablet'||type==='foldable'||type==='widefold';
const statusOn=d=>!!d.statusBar&&statusFor(d.type);
// the bar's height in canvas px: a share of the screen's long side (phone 5.6 % upright, 4 % on its side; tablet 3 %)
function statusHeight(d,cw,ch){
  if(!statusOn(d))return 0;
  return Math.round(Math.max(cw,ch)*(d.type!=='phone'?.03:cw>ch?.04:.056));
}
// where the content starts: below the bar, or at the top under a clear one
const contentTop=(d,cw,ch)=>statusOn(d)&&d.statusStyle!=='clear'?statusHeight(d,cw,ch):0;
// the average colour of a strip of the canvas (the content's top edge)
function edgeColor(g,cw,y){
  try{const h=Math.max(1,Math.round(cw*.004)),px=g.getImageData(0,y,cw,h).data;let r=0,gg=0,b=0,n=0;
    for(let i=0;i<px.length;i+=16){r+=px[i];gg+=px[i+1];b+=px[i+2];n++;}return [r/n,gg/n,b/n];}
  catch(e){return [255,255,255];}
}
const lum=([r,g,b])=>(.2126*r+.7152*g+.0722*b)/255;
const hexRgb=h=>{const v=parseInt(String(h).replace('#','').padEnd(6,'0').slice(0,6),16);return [v>>16&255,v>>8&255,v&255];};
// draws the bar over the top `h` px of a cw x ch screen canvas, after the content was drawn below it
function drawStatusBar(g,d,cw,ch,h){
  if(!h)return;
  const style=d.statusStyle||'auto';
  let bg,ink;
  if(style==='light'){bg=[255,255,255];ink='#0b0b0d';}
  else if(style==='dark'){bg=[0,0,0];ink='#ffffff';}
  else if(style==='custom'){bg=hexRgb(d.statusBg||STATUS_DEFAULT.statusBg);ink=d.statusInk||STATUS_DEFAULT.statusInk;}
  else if(style==='clear'){bg=null;ink=lum(edgeColor(g,cw,Math.round(h*.45)))>.6?'#0b0b0d':'#ffffff';}
  else{bg=edgeColor(g,cw,Math.min(ch-1,h+1));ink=lum(bg)>.6?'#0b0b0d':'#ffffff';}
  g.save();
  if(bg){g.fillStyle='rgb('+bg.map(Math.round).join(',')+')';g.fillRect(0,0,cw,h);}
  const tablet=d.type!=='phone',land=cw>ch;
  // margins: a phone's corners are round and its camera sits in the middle; a tablet's bar runs wider
  const m=cw*(tablet?.03:land?.05:.09),cy=h*(tablet?.52:land?.5:.56),u=h*(tablet?.4:land?.36:.32);  // u: the icons' height
  g.fillStyle=ink;g.strokeStyle=ink;g.textBaseline='middle';
  g.font='600 '+Math.round(u*1.25)+'px "Inter", system-ui, -apple-system, sans-serif';
  g.textAlign='left';g.fillText(String(d.statusTime||STATUS_DEFAULT.statusTime).slice(0,8),m,cy+u*.04);
  // right to left: battery, Wi-Fi, signal
  let x=cw-m;
  const bw=u*2.05,bh=u*.98,br=bh*.28,lw=Math.max(1,u*.09);
  const bx=x-bw,by=cy-bh/2;
  g.lineWidth=lw;g.globalAlpha=.45;roundRectPath(g,bx+lw/2,by+lw/2,bw-lw-u*.16,bh-lw,br);g.stroke();
  g.fillRect(bx+bw-u*.13,cy-bh*.17,u*.13,bh*.34);g.globalAlpha=1;
  const pad=lw*1.6;roundRectPath(g,bx+pad,by+pad,(bw-u*.16-2*pad)*.8,bh-2*pad,br*.6);g.fill();
  x=bx-u*.42;
  // Wi-Fi: three arcs and a dot, a quarter-circle fan opening upwards
  const wr=u*1.02,wx=x-wr,wy=cy+u*.42;
  g.lineCap='round';g.lineWidth=u*.17;
  [1,.66].forEach(k=>{g.beginPath();g.arc(wx,wy,wr*k,-Math.PI*.75,-Math.PI*.25);g.stroke();});
  g.beginPath();g.arc(wx,wy,wr*.26,-Math.PI*.75,-Math.PI*.25);g.lineTo(wx,wy);g.closePath();g.fill();
  x=wx-wr-u*.45;
  // signal: four bars rising to the right
  const sbw=u*.27,sgap=u*.14;
  for(let i=3;i>=0;i--){const hh=u*(.35+.22*i),sx=x-(3-i)*(sbw+sgap)-sbw;roundRectPath(g,sx,cy+u*.5-hh,sbw,hh,sbw*.3);g.fill();}
  g.restore();
}
function roundRectPath(g,x,y,w,h,r){r=Math.min(r,w/2,h/2);g.beginPath();g.moveTo(x+r,y);g.arcTo(x+w,y,x+w,y+h,r);g.arcTo(x+w,y+h,x,y+h,r);g.arcTo(x,y+h,x,y,r);g.arcTo(x,y,x+w,y,r);g.closePath();}
// an image with the screen's own shape (±2.5 %) is a full-screen screenshot from a device: it carries its own bar
function nativeShot(img,screenAspect){
  const w=img.naturalWidth||img.videoWidth||img.width,h=img.naturalHeight||img.videoHeight||img.height;if(!w||!h)return false;
  const a=Math.max(w,h)/Math.min(w,h),s=Math.max(screenAspect,1/screenAspect);
  return Math.abs(a/s-1)<.025;
}

/* A screenshot put on a device: one taken on a device (the screen's exact shape) has its own bar, so ours goes off.
   Never turns it on (the user may have switched it off). Returns true when it switched it off. Call once the device
   is built (it needs the screen's shape). */
function fitStatus(d,img){
  const o=RT.get(d.id);
  if(!img||!o||!o.sw||!statusOn(d)||!nativeShot(img,o.sw/o.sh))return false;
  d.statusBar=false;return true;
}

export {STATUS_DEFAULT,contentTop,fitStatus,drawStatusBar,nativeShot,statusFor,statusHeight,statusOn};
