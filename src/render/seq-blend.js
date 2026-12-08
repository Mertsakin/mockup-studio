import {DIRS} from '../state/sequence.js';

/* A transition frame in 2D (state/sequence.js KINDS): the outgoing frame A and the incoming frame B drawn into the
   rectangle (x, y, w, h) of g at progress e (eased, 0..1). The live sequence playback (ui/sequence.js, over the live
   board) and the video export (export/video.js) both draw with this, so what plays is what is exported.
   B may be null for the kinds that only lay A over B (dissolve, flight, fade before half way): the caller has B
   under the drawing already. needsB(kind) says which kinds draw B themselves. */
const SELF_B=new Set(['slide','zoom','wipe','blur']);
const needsB=kind=>SELF_B.has(kind);
let tmp=null;
function scratch(w,h){
  if(!tmp)tmp=document.createElement('canvas');
  if(tmp.width!==w||tmp.height!==h){tmp.width=w;tmp.height=h;}
  const t=tmp.getContext('2d');t.setTransform(1,0,0,1,0,0);t.globalAlpha=1;t.globalCompositeOperation='source-over';t.filter='none';t.clearRect(0,0,w,h);return t;
}
// draws c scaled by s about the rectangle's centre
function scaled(g,c,x,y,w,h,s){const W=w*s,H=h*s;g.drawImage(c,x+(w-W)/2,y+(h-H)/2,W,H);}
function blendFrames(g,x,y,w,h,A,B,tr,e){
  const k=tr.kind;
  if(k==='fade'){
    if(e<.5)g.drawImage(A,x,y,w,h);else if(B)g.drawImage(B,x,y,w,h);
    g.fillStyle=tr.color||'#000000';g.globalAlpha=1-Math.abs(2*e-1);g.fillRect(x,y,w,h);g.globalAlpha=1;return;
  }
  if(k==='slide'){
    const [dx,dy]=DIRS[tr.dir]||DIRS.left;
    g.drawImage(A,Math.round(x+dx*e*w),Math.round(y+dy*e*h),w,h);g.drawImage(B,Math.round(x+dx*(e-1)*w),Math.round(y+dy*(e-1)*h),w,h);return;
  }
  if(k==='zoom'){
    // through the frame: the outgoing one grows and fades, the incoming one settles from a little larger
    scaled(g,B,x,y,w,h,1.18-.18*e);
    g.globalAlpha=Math.max(0,1-e*1.25);scaled(g,A,x,y,w,h,1+.35*e);g.globalAlpha=1;return;
  }
  if(k==='wipe'){
    // the incoming frame is revealed behind a soft edge running across in the direction
    g.drawImage(A,x,y,w,h);
    const W=Math.max(1,Math.round(w)),H=Math.max(1,Math.round(h)),t=scratch(W,H),[dx,dy]=DIRS[tr.dir]||DIRS.left;
    t.drawImage(B,0,0,W,H);
    const soft=.12,p=e*(1+soft)-soft;  // the edge's leading side, from just before the start to the far side
    // along the direction of travel: revealed behind the edge (where the edge has passed)
    const gx0=dx<0?W:dx>0?0:0,gy0=dy<0?H:dy>0?0:0,gx1=dx<0?0:dx>0?W:0,gy1=dy<0?0:dy>0?H:0;
    const gr=t.createLinearGradient(gx0,gy0,dx||dy?gx1:W,dx||dy?gy1:0);
    const a=Math.max(0,Math.min(1,p)),b=Math.max(0,Math.min(1,p+soft));
    gr.addColorStop(0,'rgba(0,0,0,1)');gr.addColorStop(a,'rgba(0,0,0,1)');gr.addColorStop(b,'rgba(0,0,0,0)');gr.addColorStop(1,'rgba(0,0,0,0)');
    t.globalCompositeOperation='destination-in';t.fillStyle=gr;t.fillRect(0,0,W,H);t.globalCompositeOperation='source-over';
    g.drawImage(tmp,x,y,w,h);return;
  }
  if(k==='blur'){
    // the outgoing frame blurs away while the incoming one comes into focus
    const r=Math.min(w,h)*.03,ba=r*Math.min(1,e*2),bb=r*Math.min(1,(1-e)*2);
    g.save();g.filter=bb>.3?'blur('+bb.toFixed(1)+'px)':'none';g.drawImage(B,x,y,w,h);
    g.filter=ba>.3?'blur('+ba.toFixed(1)+'px)':'none';g.globalAlpha=1-e;g.drawImage(A,x,y,w,h);g.restore();return;
  }
  // dissolve (and the flight): A over B
  if(B)g.drawImage(B,x,y,w,h);
  g.globalAlpha=1-e;g.drawImage(A,x,y,w,h);g.globalAlpha=1;
}

export {blendFrames,needsB};
