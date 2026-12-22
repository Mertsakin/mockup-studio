import * as THREE from 'three';
import {aoLying,aoPlane,flatRR,innerRadii,lens,mesh,rrShape} from './geometry.js';
import {M} from './materials.js';
import {D2R} from '../util.js';

/* A generic book-style foldable phone (cm). Two halves on a hinge along the vertical centre line; the large inner
   screen runs across both (one mesh, folded with them), a cover screen on the right half's back, the camera on the
   left half's back, a hinge spine that shows on the closed device's edge and turns away as it opens.
   d.foldAngle: 180 flat open .. 0 closed (the screen inside). Generic on purpose: no brand's camera layout, hinge
   look or proportions. */
/* Two sizes (HW a half's width, H the height, D a half's thickness, R the outer corner radius, BZ / CBZ the inner and
   the cover screen's bezels, cam the camera module: size, lens offset, place from the outer top corner, flash):
   TALL (type 'foldable'): a tall, narrow book foldable, closed like a regular phone.
   WIDE (type 'widefold'): sized like the current wide book-style foldables: open 164.6 x 117.8 mm (each half ~5.2 mm
   thick, ~11 mm folded), closed 84.1 x 117.8 mm; inner screen 7.6" at 1878 x 2670 (landscape when open), cover screen
   5.4" at 1398 x 2034; the bezels give those screens' diagonals and aspect ratios.
   On both, as on book-style foldables, the left half folds over: the cover screen is on its back, the camera on the
   right half's back (S.moves 1 would mirror that). */
const TALL={HW:6.9,H:15.2,D:.56,R:1.0,BZ:.22,CBZ:.25,cam:{w:1.7,h:3.6,r:.85,ly:.82,x:1.5,y:2.4,fx:2.85,fy:1.3}};
const WIDE={HW:8.23,H:11.78,D:.54,R:.95,BZ:.34,CBZ:.214,cam:{w:1.6,h:3.2,r:.8,ly:.72,x:1.4,y:2.1,fx:2.7,fy:1.1}};
const NX=48,ARC=10;  // inner screen columns per half (the fold runs along a column edge), samples per rounded corner

function foldableBuilder(S){
const {HW,H,D,R,BZ,CBZ,cam}=S,sm=S.moves||-1;  // sm: the side of the half that folds over (1 right, -1 left)
const SW=2*HW-2*BZ,SH=H-2*BZ,SR=innerRadii(R,BZ,BZ,BZ,BZ)[0];

// a half's body: a slab rounded on its outer corners only, square at the hinge side (side: -1 left, 1 right)
function halfBody(side,mat){
  const r=[side<0?R:.01,side<0?.01:R,side<0?.01:R,side<0?R:.01];  // tl, tr, br, bl
  const b=.12,g=new THREE.ExtrudeGeometry(rrShape(HW-2*b,H-2*b,r.map(v=>Math.max(.01,v-b))),{depth:D-2*b,bevelEnabled:true,bevelThickness:b,bevelSize:b,bevelSegments:4,curveSegments:24});
  g.translate(0,0,-(D-2*b)/2);return mesh(g,mat);
}
/* The inner screen as columns of quads (x samples include 0, so no triangle crosses the fold) clipped to the rounded
   rectangle; positions are rewritten when the device folds (foldScreen) */
function screenGeometry(){
  const xs=new Set();
  for(let i=0;i<=NX;i++){xs.add(-SW/2+SW/2*i/NX);xs.add(SW/2*i/NX);}
  const corner=t=>[ ...Array(ARC+1).keys()].map(k=>t+(k/ARC)*SR*Math.sign(-t));  // near the edges, denser
  corner(-SW/2).forEach(x=>xs.add(x));corner(SW/2).forEach(x=>xs.add(x));
  const X=[...xs].filter(x=>x>=-SW/2-1e-9&&x<=SW/2+1e-9).sort((a,b)=>a-b);
  const yTop=x=>{const e=Math.min(x+SW/2,SW/2-x);if(e>=SR)return SH/2;const dx=SR-e;return SH/2-SR+Math.sqrt(Math.max(0,SR*SR-dx*dx));};
  const pos=[],uv=[],idx=[];
  X.forEach((x,i)=>{const y=yTop(x);pos.push(x,y,0,x,-y,0);uv.push((x+SW/2)/SW,(y+SH/2)/SH,(x+SW/2)/SW,(-y+SH/2)/SH);
    if(i){const a=(i-1)*2;idx.push(a,a+1,a+2,a+2,a+1,a+3);}});
  const g=new THREE.BufferGeometry();g.setIndex(idx);g.setAttribute('position',new THREE.Float32BufferAttribute(pos,3));g.setAttribute('uv',new THREE.Float32BufferAttribute(uv,2));
  g.userData.flat=pos.slice();g.computeVertexNormals();return g;
}
// the moving half's part of a flat geometry turned about the hinge (x = 0, z = D/2) by th (radians, about y)
function foldGeometry(g,th,z0){
  const f=g.userData.flat,p=g.attributes.position,c=Math.cos(th),s=Math.sin(th);
  for(let i=0;i<p.count;i++){const x=f[i*3],y=f[i*3+1],z=z0;
    if(x*sm>1e-9){const lz=z-D/2;p.setXYZ(i,x*c+lz*s,y,-x*s+lz*c+D/2);}else p.setXYZ(i,x,y,z);}
  p.needsUpdate=true;g.computeVertexNormals();g.computeBoundingBox();g.computeBoundingSphere();
}

return function buildFoldable(m,d){
  const g=new THREE.Group();
  // one half stays, the other (side sm) turns on a pivot at the hinge line on the screen side
  const stay=new THREE.Group();g.add(stay);
  const sb=halfBody(-sm,m.frame);sb.position.x=-sm*HW/2;stay.add(sb);
  const pivot=new THREE.Group();pivot.position.set(0,0,D/2);g.add(pivot);
  const move=new THREE.Group();move.position.set(0,0,-D/2);pivot.add(move);
  const mb=halfBody(sm,m.frame);mb.position.x=sm*HW/2;move.add(mb);
  // the inner face of each half: a dark glass plate up to the screen's bezel
  [[stay,-sm],[move,sm]].forEach(([grp,side])=>{const r=[side<0?R-.05:0,side<0?0:R-.05,side<0?0:R-.05,side<0?R-.05:0];
    const pl=mesh(new THREE.ShapeGeometry(rrShape(HW-.1,H-.1,r.map(v=>Math.max(.005,v))),24),M.port);pl.position.set(side*(HW/2-.05+.05),0,D/2+.001);grp.add(pl);});
  // the inner screen and its glare, across the fold
  const sg=screenGeometry(),scr=mesh(sg,m.screen),gg=screenGeometry(),glare=mesh(gg,M.glare);g.add(scr,glare);
  // cover screen on the moving half's back (seen when closed), dark glass with a thin bezel
  // the cover screen on the chrome slot: unused otherwise, already an emissive screen when path traced
  const cw=HW-2*CBZ,ch=H-2*CBZ,cr=innerRadii(R,CBZ,CBZ,CBZ,CBZ)[0];
  const cover=mesh(flatRR(cw,ch,cr),m.chrome);
  cover.rotation.y=Math.PI;cover.position.set(sm*HW/2,0,-D/2-.002);move.add(cover);
  const cglare=mesh(flatRR(cw,ch,cr),M.glare);cglare.rotation.y=Math.PI;cglare.position.set(sm*HW/2,0,-D/2-.004);move.add(cglare);
  // camera on the staying half's back, near its outer top corner: a low rounded module with two lenses and a flash
  const cm=new THREE.Group();cm.add(mesh(new THREE.ExtrudeGeometry(rrShape(cam.w,cam.h,cam.r),{depth:.1,bevelEnabled:true,bevelThickness:.04,bevelSize:.04,bevelSegments:3,curveSegments:24}),m.frame));
  const l1=lens(.55,m.frame);l1.position.set(0,cam.ly,.12);const l2=lens(.55,m.frame);l2.position.set(0,-cam.ly,.12);cm.add(l1,l2);
  cm.rotation.y=Math.PI;cm.position.set(-sm*(HW-cam.x),H/2-cam.y,-D/2-.03);stay.add(cm);
  const fl=mesh(new THREE.CylinderGeometry(.14,.14,.03,24),M.flash);fl.rotation.x=Math.PI/2;fl.position.set(-sm*(HW-cam.fx),H/2-cam.fy,-D/2-.015);stay.add(fl);
  // the hinge spine: half a rounded bar on the hinge line, facing away from the hinge as the device closes
  const spineG=new THREE.Group();spineG.position.set(0,0,D/2);g.add(spineG);
  const sp=mesh(new THREE.CylinderGeometry(D*.98,D*.98,H-1.2,40,1,false,Math.PI/2,Math.PI),m.frame);spineG.add(sp);
  [1,-1].forEach(sy=>{const c=mesh(new THREE.SphereGeometry(D*.98,24,12,Math.PI,Math.PI,0,Math.PI),m.frame);c.scale.set(1,.55/(D*.98),1);c.position.y=sy*(H-1.2)/2;spineG.add(c);});
  // contact shadows: one under each half's bottom edge (the moving one turns with it), and one for lying flat, open
  [[stay,-sm],[move,sm]].forEach(([grp,side])=>{const ao=aoPlane(HW-1.2,D-.1,1.2,.8,-H/2+.003,{r:.1});ao.position.x=side*(HW/2-.05);grp.add(ao);});
  const lie=aoLying(2*HW,H,R,D/2+.22);g.add(lie);
  // everything sits in a body that slides sideways as the device folds, so it stays centred where it stands
  const body=new THREE.Group();[...g.children].forEach(c=>body.add(c));g.add(body);
  const o={group:g,screen:scr,glare,sw:SW,sh:SH,rotatable:false,cover,cw,ch};
  // the fold: the moving half, the spine and the screen's part on that side; 180 open .. 0 closed
  o.fold=a=>{
    const th=-sm*(180-Math.max(0,Math.min(180,a)))*D2R,ext=HW*Math.max(0,Math.cos(th)),c=sm*(ext-HW)/2;  // beyond the hinge on the moving side, the middle
    pivot.rotation.y=th;spineG.rotation.y=th/2;body.position.x=-c;
    lie.userData.off=a<176;
    foldGeometry(sg,th,D/2+.004);foldGeometry(gg,th,D/2+.006);
  };
  o.fold(d.foldAngle??180);
  return o;
};
}
const buildFoldable=foldableBuilder(TALL),buildWideFold=foldableBuilder(WIDE);

export {buildFoldable,buildWideFold};
