/* Text effects end where the settled text stands (kerning, whole-pixel baselines) and a slowing line follows its curve
   instead of going in whole-pixel steps.   node tools/text/test-text-fx.mjs [http://localhost:5173/] */
import {chromium} from 'playwright';

const STUDIO=process.argv[2]||'http://localhost:5173/';let bad=0;const ok=(c,m)=>{console.log((c?'ok    ':'FAIL  ')+m);if(!c)bad++;};
const b=await chromium.launch(),p=await b.newPage();
try{
  await p.goto(new URL('landing/index.html',STUDIO).href);  // any page of the server: the two modules need no studio
  const r=await p.evaluate(async()=>{
    const T=await import('/src/render/text.js'),F=await import('/src/render/text-fx.js');
    const f=await (await fetch('/tools/brand/InterTight-SemiBold.ttf')).blob(),data=await new Promise(r=>{const d=new FileReader();d.onload=()=>r(d.result);d.readAsDataURL(f);});
    T.addFontFace('Test',data);await T.fontsReady([]);
    const W=1080,px=68,out=[];
    const run=(text,fx)=>{
      const it={id:9,kind:'text',text,font:'Test',weight:400,size:px/W,color:'#fff',fill:'solid',align:'left',lh:1.4,ls:0,wrap:0,shadow:0,fx:{in:Object.assign({t:0,dur:1,order:'start',ease:'out'},fx)}};
      const bx=T.textBox(it,W),w=Math.ceil(bx.w+160),h=Math.ceil(bx.h+200),c=document.createElement('canvas');c.width=w;c.height=h;const g=c.getContext('2d',{willReadFrequently:true});
      const at=t=>{g.setTransform(1,0,0,1,0,0);g.clearRect(0,0,w,h);g.setTransform(1,0,0,1,w/2+.3,h/2+.37);F.drawTextAt(g,it,px,t);return g.getImageData(0,0,w,h).data;};
      const y=t=>{const d=at(t);let a=0,s=0;for(let i=3;i<d.length;i+=4){a+=d[i];s+=d[i]*Math.floor(i/4/w);}return s/a;};
      return {at,y};
    };
    for(const [type,split,stagger] of [['mask','lines',.4],['rise','words',.4],['slide','chars',.12],['pop','words',.4]]){
      const {at}=run('AVATAR Tov Wy\nTemposunda',{type,split,stagger}),a=at(null),e=at(.99999);let d=0,n=0;for(let i=3;i<a.length;i+=4){d+=Math.abs(a[i]-e[i]);n+=a[i];}out.push([type,d/n*100]);
    }
    const {y}=run('uygulama',{type:'mask',split:'lines',stagger:0,ease:'expo'}),end=y(null);let off=0;
    for(let k=12;k<30;k++)off=Math.max(off,Math.abs(y(k/30)-end-1.25*px*Math.pow(2,-10*k/30)));
    return {out,off};
  });
  for(const [t,d] of r.out)ok(d<2,t+': the last frame is the settled text ('+d.toFixed(1)+' % of the ink differs)');
  ok(r.off<.35,'a slowing line follows its curve (within '+r.off.toFixed(2)+' px)');
}finally{await b.close();}
process.exit(bad?1:0);
