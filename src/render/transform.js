import * as THREE from 'three';
import {RT,setHolder} from '../devices/rt.js';
import {updateLights} from '../lights/runtime.js';
import {updateFocus} from './lens.js';
import {placeReflection} from './reflection.js';
import {camera,req,scene,shift} from './renderer.js';
import {comp,ground,groundMat,pivot,wall} from './stage.js';
import {byId,floorOn,standing,state,view} from '../state/state.js';
import {ZOOM_MAX,ZOOM_MIN} from '../state/constants.js';
import {D2R,V3,clamp,wrap} from '../util.js';

const eu=new THREE.Euler(),tmpV=new V3();
/* ---------- transforms ---------- */
function refit(){
  const pr=pivot.rotation.clone(),pp=pivot.position.clone();
  pivot.rotation.set(0,0,0);pivot.position.set(0,0,0);comp.position.set(0,0,0);
  RT.forEach((o,id)=>setHolder(o,byId(id)));scene.updateMatrixWorld(true);
  const box=new THREE.Box3();RT.forEach(o=>o.holder.traverse(x=>{if(x.isMesh&&(!x.userData.ao||x.userData.fit))box.expandByObject(x);}));  // contact shadows don't count
  if(!box.isEmpty()){
    view.fitBox=box.clone();comp.position.copy(box.getCenter(new V3())).negate();
    view.fitRadius=Math.max(1,box.getSize(new V3()).length()/2);
  }
  pivot.rotation.copy(pr);pivot.position.copy(pp);
}
/* Fills the board with the devices as they are seen from this angle: Yakınlık is set so that they reach FILL of the way
   from the centre to the frame's edge (FILL_X across: wide devices need less air at their sides). The framing itself (fitRadius) goes by a sphere around the composition, which
   leaves wide devices small; it stays, since the lights and the floor measure by it. Only where a new framing is asked
   for: compositions, a lone device's type, "Kadraja sığdır". */
const FILL=.84,FILL_X=.9;
function reach(){
  let m=0;const at=(p,i,mw)=>{tmpV.fromArray(p,i).applyMatrix4(mw).project(camera);m=Math.max(m,Math.abs(tmpV.x)/FILL_X,Math.abs(tmpV.y)/FILL);};
  const w=camera.view,on=w&&w.enabled;if(on){w.enabled=false;camera.updateProjectionMatrix();}  // the whole frame, not the part on screen
  RT.forEach(o=>{
    if(o.model){const p=o.asset.pts,mw=o.fit.matrixWorld;for(let i=0;i<p.length;i+=3)at(p,i,mw);return;}
    o.holder.traverse(x=>{if(!x.isMesh||!x.visible||x.material.userData.glare||x.userData.ao||x.userData.inner)return;
      const a=x.geometry.attributes.position;for(let i=0;i<a.count;i++){tmpV.fromBufferAttribute(a,i).applyMatrix4(x.matrixWorld).project(camera);m=Math.max(m,Math.abs(tmpV.x)/FILL_X,Math.abs(tmpV.y)/FILL);}});
  });
  if(on){w.enabled=true;camera.updateProjectionMatrix();}
  return m;
}
function fillFrame(){
  const S=state.scene;
  for(let i=0;i<4;i++){applyTransform();const m=reach();if(!(m>0)||Math.abs(m-1)<.01)break;S.zoom=+clamp(S.zoom/m,ZOOM_MIN,ZOOM_MAX).toFixed(3);}
  applyTransform();
}
// Re-framing recentres and rescales the whole composition, so with several devices it would visibly move the ones
// the user already placed. Edits re-frame only a lone device; "Kadraja sığdır", compositions and templates always do.
function autoRefit(){if(state.devices.length<2)refit();}
// Current bounding box of the devices in composition space (their real positions, not the last framing).
// compBox(id) skips that device; deviceBox(id) measures only it.
const compBox=exceptId=>boxOf(id=>id!==exceptId),deviceBox=onlyId=>boxOf(id=>id===onlyId);
function boxOf(include){
  const pr=pivot.rotation.clone(),pp=pivot.position.clone(),cp=comp.position.clone();
  pivot.rotation.set(0,0,0);pivot.position.set(0,0,0);comp.position.set(0,0,0);
  RT.forEach((o,id)=>{const d=byId(id);if(d)setHolder(o,d);});scene.updateMatrixWorld(true);
  const box=new THREE.Box3();
  RT.forEach((o,id)=>{if(include(id))o.holder.traverse(x=>{if(x.isMesh&&!x.userData.ao)box.expandByObject(x);});});
  pivot.rotation.copy(pr);pivot.position.copy(pp);comp.position.copy(cp);scene.updateMatrixWorld(true);
  return box;
}
function extents(){
  let minY=Infinity,minZ=Infinity;
  RT.forEach(o=>{
    // an imported model: its precomputed extreme points (devices/model.js), not every vertex of the file
    if(o.model){const p=o.asset.pts,mw=o.fit.matrixWorld;for(let i=0;i<p.length;i+=3){tmpV.set(p[i],p[i+1],p[i+2]).applyMatrix4(mw);if(tmpV.y<minY)minY=tmpV.y;if(tmpV.z<minZ)minZ=tmpV.z;}return;}
    o.holder.traverse(x=>{
    if(!x.isMesh||!x.visible||x.material.userData.glare||x.userData.ao||x.userData.inner)return;
    const p=x.geometry.attributes.position,mw=x.matrixWorld;
    for(let i=0;i<p.count;i++){tmpV.fromBufferAttribute(p,i).applyMatrix4(mw);if(tmpV.y<minY)minY=tmpV.y;if(tmpV.z<minZ)minZ=tmpV.z;}
  });});
  return {y:isFinite(minY)?minY:0,z:isFinite(minZ)?minZ:0};
}
// a panorama set frames the whole set (n boards side by side), not one board
const frameAspect=()=>view.aspect*(state.pano?state.pano.n:1);
function camDist(){
  const S=state.scene,v=S.fov*D2R,h=2*Math.atan(Math.tan(v/2)*frameAspect()),eff=Math.min(v,h);
  return view.fitRadius/Math.sin(eff/2)*.9/S.zoom;
}
/* The view when the devices stand on the floor (state.stand, state.js standing()): Dönüş turns them on a turntable and
   Eğim raises or lowers the CAMERA, as in a studio, so the floor, the wall and the lights keep their place around the
   devices. (Documents from before tilt the devices themselves in front of a level camera: a tilted device touched the
   floor with one corner.) The picture of the devices is R = Rx(Eğim) Ry(Dönüş) Rz(Yatış) either way it is split:
   the devices get the pose P in the studio, the camera the inverse of R P⁻¹.
   P is upright as long as the camera stays above the floor. Below that (a negative Eğim: the device leans away) flat
   devices lie down on their backs step by step while the camera rises (at LIE degrees further they lie flat, seen from
   above: the isometric view); anything else leans back just enough to keep the camera a little above the floor. P's heading keeps the camera at azimuth 0, so the
   lights' directions stay relative to the camera and their height is measured from the floor. */
const LIE=46*D2R,FLAT=new Set(['phone','tablet','foldable','widefold','browser','page','custom']);
const qR=new THREE.Quaternion(),qP=new THREE.Quaternion(),qT=new THREE.Quaternion(),vC=new V3(),vU=new V3(),vA=new V3(),UP=new V3(0,1,0),RIGHT=new V3(1,0,0);
const smooth=t=>{t=clamp(t,0,1);return t*t*(3-2*t);};
function standView(dist,px,py){
  const S=state.scene;
  qR.setFromEuler(eu.set(S.rx*D2R,S.ry*D2R,S.rz*D2R,'XYZ')).invert();  // view -> devices
  vC.set(0,0,1).applyQuaternion(qR);                                    // towards the camera, from the devices
  const low=Math.asin(clamp((view.fitBox.min.y+comp.position.y+.05*view.fitRadius)/dist,-.9,.2)),e0=Math.asin(Math.sin(S.rx*D2R));
  const w=state.devices.length&&state.devices.every(d=>FLAT.has(d.type))?smooth((low-e0)/LIE)*smooth((Math.abs(vC.z)-.1)/.3):0;
  qP.setFromAxisAngle(RIGHT,-Math.PI/2*w*(vC.z<0?-1:1));
  vC.applyQuaternion(qP);
  const lim=low+(.09-low)*Math.max(w,smooth((low-e0)/(10*D2R))),e=Math.asin(clamp(vC.y,-1,1));
  if(e<lim){vA.crossVectors(vC,UP);if(vA.lengthSq()<1e-8)vA.copy(RIGHT);qT.setFromAxisAngle(vA.normalize(),lim-e);qP.premultiply(qT);vC.applyQuaternion(qT);}
  // the camera's heading (looking straight down, its up side tells it) turned to azimuth 0
  vU.set(0,1,0).applyQuaternion(qR).applyQuaternion(qP);
  qT.setFromAxisAngle(UP,-Math.atan2(vC.x-vC.y*vU.x,vC.z-vC.y*vU.z));qP.premultiply(qT);
  pivot.quaternion.copy(qP);pivot.position.set(0,0,0);
  camera.quaternion.copy(qP).multiply(qR);camera.position.set(-px,-py,dist).applyQuaternion(camera.quaternion);
}
// a vector of the view (x right, y up, z towards the camera) in composition space: what a drag on screen means there
const viewToComp=v=>v.applyQuaternion(camera.quaternion).applyQuaternion(qT.copy(pivot.quaternion).invert());
const aoUp=new THREE.Vector3(),aoN=new THREE.Vector3(),aoS=new THREE.Vector3(),aoP=new THREE.Vector3();
function applyTransform(){
  const S=state.scene;
  RT.forEach((o,id)=>{const d=byId(id);if(d)setHolder(o,d);});
  // camDist() is the effective distance (framing / zoom). The camera itself stops short of the composition
  // (1.2 radii) and a longer lens (camera.zoom) gives the rest, so high Yakınlık never puts it inside a device.
  const v=S.fov*D2R,eff=camDist(),dist=Math.max(eff,view.fitRadius*1.2);
  // the board's slice of a panorama: board i of n is shifted so the set's centre is the frame's centre
  shift.x=state.pano?-(2*state.pano.i+1-state.pano.n)/2:0;
  camera.fov=S.fov;camera.aspect=view.aspect;camera.zoom=dist/eff;
  // near at 6 % of the distance: the composition starts at 20 % (dist ≥ 1.2 radii), and depth precision is proportional
  // to near (3 % let the screen and its cover glass, 0.02 mm apart, fight at long lens + low Yakınlık)
  camera.near=Math.max(.05,dist*.06);camera.far=dist*5+2000;camera.updateProjectionMatrix();
  const vh=2*eff*Math.tan(v/2),vw=vh*view.aspect;  // visible size at the target plane
  if(standing())standView(dist,S.panX*vw,S.panY*vh);
  else{
    pivot.rotation.set(S.rx*D2R,S.ry*D2R,S.rz*D2R,'YXZ');pivot.position.set(S.panX*vw,S.panY*vh,0);
    camera.position.set(0,0,dist);camera.quaternion.identity();
  }
  camera.updateMatrixWorld();
  scene.updateMatrixWorld(true);
  const ex=extents(),R=view.fitRadius;
  // contact shadows: only while the floor is shown and the device stands on it the way the plane assumes: facing up,
  // and down at the floor (the floor is world-level under the lowest point; a strong roll stands a device on one corner,
  // which left its bottom edge's plane hanging in the air beside it). Allowed: the plane's middle within a third of its
  // half-diagonal above the floor (a laptop's base tilted 16° stays, a phone rolled 15° stays)
  aoUp.set(0,1,0);if(!standing())aoUp.transformDirection(comp.matrixWorld);
  RT.forEach(o=>o.holder.traverse(x=>{if(!x.userData.ao)return;
    let on=!x.userData.off&&floorOn()&&aoN.set(0,0,1).transformDirection(x.matrixWorld).dot(aoUp)>.97;
    if(on){const pr=x.geometry.parameters||{},sc=x.getWorldScale(aoS),half=Math.hypot((pr.width||0)*sc.x,(pr.height||0)*sc.y)/2;
      on=x.getWorldPosition(aoP).y-ex.y<=half/3;}
    x.visible=on;}));
  ground.position.set(pivot.position.x,ex.y-.004,0);ground.visible=floorOn();
  placeReflection();  // the glossy floor's mirror plane follows the floor (after the floor is placed)
  wall.position.set(pivot.position.x,ex.y-.004+2000,ex.z-state.wallGap*R);wall.visible=state.wall&&state.env!=='space';
  groundMat.opacity=state.shadowOpacity;groundMat.color.set(state.shadowColor);
  updateLights();
  updateFocus();  // depth of field in "Kadraj noktası" mode: what the frame point lands on now
  req();
}

/* Orbit by a drag of (dx, dy) px, k degrees per px. Studio: a turntable (Dönüş around the vertical, Eğim held within
   ±90°: the floor stays below). Space (state.env): a trackball — the scene turns about the screen's own axes, so it
   goes over the top and upside down and a drag always moves the way the hand does; the result is written back as the
   scene's YXZ angles (Eğim / Dönüş / Yatış). */
const qa=new THREE.Quaternion(),qb=new THREE.Quaternion(),AX=new V3(1,0,0),AY=new V3(0,1,0);
function orbit(dx,dy,k){
  const S=state.scene;
  if(state.env!=='space'){S.ry=wrap(S.ry+dx*k);S.rx=clamp(S.rx+dy*k,-90,90);return;}
  qa.setFromEuler(eu.set(S.rx*D2R,S.ry*D2R,S.rz*D2R,'YXZ'));
  qb.setFromAxisAngle(AY,dx*k*D2R);qa.premultiply(qb);qb.setFromAxisAngle(AX,dy*k*D2R);qa.premultiply(qb);
  eu.setFromQuaternion(qa,'YXZ');S.rx=+(eu.x/D2R).toFixed(3);S.ry=+(eu.y/D2R).toFixed(3);S.rz=+(eu.z/D2R).toFixed(3);
}

// the scene's angles between the orders of the two views (viewOrder): the picture stays when the environment changes
function reorderView(from,to){if(from===to)return;const S=state.scene;
  qa.setFromEuler(eu.set(S.rx*D2R,S.ry*D2R,S.rz*D2R,from));eu.setFromQuaternion(qa,to);
  S.rx=+(eu.x/D2R).toFixed(3);S.ry=+(eu.y/D2R).toFixed(3);S.rz=+(eu.z/D2R).toFixed(3);}

export {applyTransform,orbit,reorderView,viewToComp,autoRefit,camDist,compBox,deviceBox,fillFrame,refit};
