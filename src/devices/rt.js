import {DEFAULT_MODEL_CM} from '../state/constants.js';
import {D2R} from '../util.js';

// Runtime objects per device id: mesh group, materials, size, screen mesh…
const RT=new Map();
function setHolder(o,d){
  o.holder.position.set(d.px,d.py,d.pz);
  o.holder.rotation.set(d.rx*D2R,d.ry*D2R,d.rz*D2R,'YXZ');
  o.holder.scale.setScalar(d.scale);
  o.orient.rotation.z=(o.rotatable&&d.landscape)?Math.PI/2:0;
  if(o.lid)o.lid.rotation.x=-(d.lidAngle-90)*D2R;
  if(o.fold)o.fold(d.foldAngle??180);
  if(o.model)fitModel(o,d);
}
// an imported model (devices/model.js): d.modelSize cm on its longest edge, its bounding box centre at the origin
// its contact shadow at the lowest of its extreme points (the floor is placed by the same points), a little larger
// than its footprint; off when d.modelContact is (userData.off: applyTransform leaves it hidden)
function fitModel(o,d){
  const s=(d.modelSize>0?d.modelSize:DEFAULT_MODEL_CM)/o.asset.long;
  o.fit.scale.setScalar(s);o.fit.position.copy(o.asset.center).multiplyScalar(-s);
  if(o.ao&&o.asset.pts){
    // what touches the floor: the extreme points within 4 % of the height of the lowest (a monitor's base, not its panel)
    if(!o.asset.foot){const p=o.asset.pts;let y0=Infinity,y1=-Infinity;for(let i=1;i<p.length;i+=3){y0=Math.min(y0,p[i]);y1=Math.max(y1,p[i]);}
      const lim=y0+(y1-y0)*.04;let x0=Infinity,x1=-Infinity,z0=Infinity,z1=-Infinity;
      for(let i=0;i<p.length;i+=3){if(p[i+1]>lim)continue;x0=Math.min(x0,p[i]);x1=Math.max(x1,p[i]);z0=Math.min(z0,p[i+2]);z1=Math.max(z1,p[i+2]);}
      o.asset.foot={y0,cx:(x0+x1)/2,cz:(z0+z1)/2,w:Math.max(x1-x0,(y1-y0)*.02),d:Math.max(z1-z0,(y1-y0)*.02)};}
    const f=o.asset.foot,c=o.asset.center;
    o.ao.scale.set(Math.max(.01,f.w*s*1.15),Math.max(.01,f.d*s*1.15),1);o.ao.position.set((f.cx-c.x)*s,(f.y0-c.y)*s+.02,(f.cz-c.z)*s);
    o.ao.userData.off=!d.modelContact;if(!d.modelContact)o.ao.visible=false;
  }
}

// the cover glass reflection's amount (0-1.5; 1 = the studio's look; older documents: glare false = 0)
const glareAmt=d=>d.glareAmt??(d.glare===false?0:1);

export {RT,fitModel,setHolder,glareAmt};
