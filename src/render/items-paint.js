import {resolve} from './item-layout.js';
import {drawTextAt} from './text-fx.js';
import {state} from '../state/state.js';
import {roundRect} from '../util.js';

/* A frame's stroke and drop shadow (Figma's): it.strokeOn, stroke (colour), strokeW (fraction of the board width),
   drawn inside the edge; it.shadowOn, shadowColor, shadowOpacity (0-1), shadowX, shadowY, shadowBlur (fractions of the
   board width), outside the frame only (like CSS box-shadow, which the live canvas uses: frameCss). */
const FRAME_LOOK={stroke:'#000000',strokeW:1/1080,shadowColor:'#000000',shadowOpacity:.25,shadowX:0,shadowY:4/1080,shadowBlur:4/1080};
const look=(it,k)=>it[k]??FRAME_LOOK[k];
function rgba(hex,a){const v=parseInt(String(hex).replace('#','').padEnd(6,'0').slice(0,6),16);return 'rgba('+(v>>16&255)+','+(v>>8&255)+','+(v&255)+','+a+')';}
function strokeWidth(it,W,n){return it.strokeOn?Math.min(look(it,'strokeW')*W,n.w/2,n.h/2):0;}
// the live element's CSS for the same look (an inset box-shadow is the inside stroke)
function frameCss(it,W,n){
  const sh=[];
  if(it.shadowOn)sh.push(look(it,'shadowX')*W+'px '+look(it,'shadowY')*W+'px '+look(it,'shadowBlur')*W+'px '+rgba(look(it,'shadowColor'),look(it,'shadowOpacity')));
  const sw=strokeWidth(it,W,n);if(sw>0)sh.push('inset 0 0 0 '+sw+'px '+look(it,'stroke'));
  return sh.length?';box-shadow:'+sh.join(','):'';
}
// the drop shadow on a canvas: a copy of the frame far off to the side casts it back into place (canvas shadows ignore
// the transform, so the offset and blur are mapped through it), clipped to outside the frame
function frameShadow(g,n,r,it,W){
  const m=g.getTransform(),s=Math.hypot(m.a,m.b),FAR=1e5,BIG=1e6;
  const dx=-FAR+look(it,'shadowX')*W,dy=look(it,'shadowY')*W;
  g.save();
  roundRect(g,-n.w/2,-n.h/2,n.w,n.h,r);g.rect(-BIG,-BIG,2*BIG,2*BIG);g.clip('evenodd');  // (roundRect begins the path)
  g.shadowColor=rgba(look(it,'shadowColor'),look(it,'shadowOpacity'));g.shadowBlur=look(it,'shadowBlur')*W*s;
  g.shadowOffsetX=m.a*dx+m.c*dy;g.shadowOffsetY=m.b*dx+m.d*dy;
  g.beginPath();roundRect(g,-n.w/2+FAR,-n.h/2,n.w,n.h,r);g.fillStyle='#000';g.fill();
  g.restore();
}

/* The artboard's 2D items (images, text, frames with their children) painted onto a 2D context of the board's size
   W x H, the ones behind the devices (front false) or in front of them. t: the time for text effects (null: the
   text as laid out). Shared by the export and thumbnails (ui/layout.js) and the embed player. */
function paintItems(g,W,H,front,t){
  const {nodes,roots}=resolve(state.items,W,H);
  const paint=id=>{
    const n=nodes.get(id);if(!n)return;const it=n.it;
    if(it.kind!=='text'&&it.kind!=='frame'&&!(it.img&&it.img.complete))return;
    g.save();g.globalAlpha*=it.opacity??1;g.translate(n.x+n.w/2,n.y+n.h/2);g.rotate(n.rot*Math.PI/180);
    if(it.kind==='text')drawTextAt(g,n.view,(it.size||.06)*W,(typeof t==='function'?t(it):t)??null);
    else if(it.kind==='frame'){
      const r=Math.min((it.radius||0)*W,n.w/2,n.h/2);
      if(it.shadowOn)frameShadow(g,n,r,it,W);
      g.beginPath();roundRect(g,-n.w/2,-n.h/2,n.w,n.h,r);
      if(it.fillOn!==false&&it.fill){g.fillStyle=it.fill;g.fill();}
      const sw=strokeWidth(it,W,n);
      if(sw>0){g.save();g.beginPath();roundRect(g,-n.w/2+sw/2,-n.h/2+sw/2,n.w-sw,n.h-sw,Math.max(0,r-sw/2));
        g.lineWidth=sw;g.strokeStyle=look(it,'stroke');g.stroke();g.restore();
        g.beginPath();roundRect(g,-n.w/2,-n.h/2,n.w,n.h,r);}
      if(it.clip)g.clip();
      g.translate(-n.w/2,-n.h/2);n.kids.forEach(paint);
    }
    else g.drawImage(it.img,-n.w/2,-n.h/2,n.w,n.h);
    g.restore();
  };
  roots.forEach(id=>{if(!!nodes.get(id).it.front===front)paint(id);});
}

export {FRAME_LOOK,frameCss,paintItems};
