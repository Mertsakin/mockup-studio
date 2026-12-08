import * as THREE from 'three';
import {lightTan} from './mods.js';
import {scheduleEnv} from '../render/environment.js';
import {AREA_MAX,dirOffU,spotOffU} from '../render/arealights.js';
import {LIGHT_SCALE,req,scene} from '../render/renderer.js';
import {ambU,hemi,lightRoot,pivot} from '../render/stage.js';
import {state,view} from '../state/state.js';
import {D2R,V3} from '../util.js';

const LRT=new Map();
const selLight=()=>state.lights.find(l=>l.id===state.selLight)||state.lights[0]||null;
function buildLight(L){
  let l;
  // decay 0: no distance falloff, as r128 did with distance=0
  if(L.type==='spot'){l=new THREE.SpotLight();l.distance=0;l.decay=0;}
  else if(L.type==='point'){l=new THREE.PointLight();l.distance=0;l.decay=0;}
  else l=new THREE.DirectionalLight();
  lightRoot.add(l);if(l.target)lightRoot.add(l.target);
  // a rectangular source's highlight (render/arealights.js): a RectAreaLight twin, placed and sized by updateLights
  const area=new THREE.RectAreaLight(0xffffff,0,1,1);area.visible=false;lightRoot.add(area);
  const marker=new THREE.Mesh(new THREE.SphereGeometry(1,18,12),new THREE.MeshBasicMaterial({color:0xffffff,toneMapped:false}));
  marker.castShadow=false;marker.receiveShadow=false;lightRoot.add(marker);
  LRT.set(L.id,{light:l,marker,area});
}
function disposeLight(id){
  const o=LRT.get(id);if(!o)return;
  lightRoot.remove(o.light);if(o.light.target)lightRoot.remove(o.light.target);lightRoot.remove(o.marker);if(o.area){lightRoot.remove(o.area);o.area.dispose();}
  if(o.light.shadow&&o.light.shadow.map){o.light.shadow.map.dispose();o.light.shadow.map=null;}
  if(o.light.dispose)o.light.dispose();
  o.marker.geometry.dispose();o.marker.material.dispose();LRT.delete(id);
}
function applyAmbient(){
  hemi.intensity=.2*state.ambient*LIGHT_SCALE;ambU.value=.6*state.ambient*LIGHT_SCALE;scheduleEnv();req();
}
// UI (light map, shadow description) refreshes after every light update
const uiHooks=[];
function onLightsUpdated(fn){uiHooks.push(fn);}
const dir=new V3();
function updateLights(){
  scheduleEnv();
  // the reflections (environment) turn with the lights
  if(state.worldLights)scene.environmentRotation.copy(pivot.rotation);else scene.environmentRotation.set(0,0,0);
  const R=view.fitRadius,c=new V3(pivot.position.x,pivot.position.y,0);
  state.lights.forEach(L=>{
    const o=LRT.get(L.id);if(!o)return;const l=o.light;
    const az=L.az*D2R,el=L.el*D2R,d=R*L.dist;
    // az / el are taken from the camera (studio lights), or from the scene's own front when the lights turn with it
    dir.set(Math.cos(el)*Math.sin(az),Math.sin(el),Math.cos(el)*Math.cos(az));if(state.worldLights)dir.applyQuaternion(pivot.quaternion);
    l.position.set(c.x+d*dir.x,c.y+d*dir.y,c.z+d*dir.z);
    if(l.target){l.target.position.copy(c);l.target.updateMatrixWorld();}
    l.color.set(L.color);l.intensity=L.intensity*LIGHT_SCALE;
    if(L.type==='spot'){l.angle=L.angle*D2R;l.penumbra=L.penumbra;}
    l.castShadow=L.shadow;
    if(L.shadow){
      const sh=l.shadow,size=L.type==='point'?1024:2048;
      if(sh.mapSize.x!==size){sh.mapSize.set(size,size);if(sh.map){sh.map.dispose();sh.map=null;}}
      sh.bias=-.0004;if('normalBias' in sh)sh.normalBias=R*.0025;
      const cam=sh.camera,tan=lightTan(L),S=tan*d;
      if(L.type==='directional'){
        cam.left=-R*1.7;cam.right=R*1.7;cam.top=R*1.7;cam.bottom=-R*1.7;cam.near=.1;cam.far=d+R*3;
        sh.radius=Math.max(.5,(cam.far-cam.near)*tan/(3.4*R)*1000);
      } else if(L.type==='spot'){
        cam.far=d+R*2.5;cam.near=cam.far/10;
        // the shadow frustum covers the composition, not the whole beam: a wide spot (softbox, umbrella, octa: 65-85°)
        // spread its map over a cone mostly outside the frame. Half-angle = the beam's, or what 1.7 framing radii
        // (where the floor shadows fall, as the sun's frustum) plus twice the source's size (a big source's soft
        // shadow reaches further; cut short, the frustum's edge drew a hard ring on the floor) need from here;
        // three's fov is 2 * angle * focus.
        // The PCSS spot parameter uses the same half-angle (render/pcss.js: the frustum's width at near).
        const beam=Math.min(L.angle,85)*D2R,half=Math.min(beam,Math.atan((1.7*R+2*S)/d));sh.focus=half/(L.angle*D2R);
        sh.radius=-Math.max(.5,S/(cam.near*2*Math.tan(half))*1000);
      } else {
        cam.near=Math.max(.1,d-R*1.8);cam.far=d+R*3;
        sh.radius=Math.max(.5,S*100);
      }
      cam.updateProjectionMatrix();
    }
    // the twin: the rectangle as the reflection environment draws it (environment.js), facing the composition, with the
    // same radiance (env panel value × colour), so the highlight matches what the environment showed before
    const sh=AREA_SHAPES[L.mod],a=o.area;
    if(sh&&L.intensity>0&&!window.__noAreaLights){
      const S=Math.max(lightTan(L)*d,R*.02);a.width=S*sh[0];a.height=S*sh[1];a.position.copy(l.position);a.lookAt(c);
      a.color.set(L.color);a.intensity=sh[2]*L.intensity;a.visible=true;
    }else a.visible=false;
    o.marker.position.copy(l.position);o.marker.scale.setScalar(R*.045);
    o.marker.material.color.set(L.color);o.marker.visible=state.markers&&markerShown(L.id);
  });
  specOff();
  uiHooks.forEach(f=>f());
}
/* Which spot / directional lights give up their highlight to an area twin, by their index in three's light arrays:
   the visible lights in scene order, shadow casters first (three's shadowCastingAndTexturingLightsFirst, a stable sort). */
function specOff(){
  const spots=[],dirs=[],twin=new Set();LRT.forEach(o=>{if(o.area&&o.area.visible)twin.add(o.light);});
  scene.traverseVisible(x=>{if(x.isSpotLight)spots.push(x);else if(x.isDirectionalLight)dirs.push(x);});
  const order=a=>a.map((x,i)=>[x,i]).sort((p,q)=>((q[0].castShadow?2:0)+(q[0].map?1:0))-((p[0].castShadow?2:0)+(p[0].map?1:0))||p[1]-q[1]).map(p=>p[0]);
  spotOffU.value.fill(0);dirOffU.value.fill(0);
  order(spots).forEach((x,i)=>{if(i<AREA_MAX&&twin.has(x))spotOffU.value[i]=1;});
  order(dirs).forEach((x,i)=>{if(i<AREA_MAX&&twin.has(x))dirOffU.value[i]=1;});
}
// the rectangular sources (width and height × the source size, radiance as environment.js's panels)
const AREA_SHAPES={softbox:[1.25,.85,3.2],strip:[.3,1.5,3.2],window:[1,1.3,2.6]};

/* The light spheres in the live view are an editing aid: the UI decides when they show (ui/lights-panel.js: while a
   light is selected); exports and thumbnails hide them anyway. */
let markerShown=()=>true;
const setMarkerFilter=f=>{markerShown=f;};
const showMarkers=()=>LRT.forEach((o,id)=>{o.marker.visible=state.markers&&markerShown(id);});

export {LRT,applyAmbient,buildLight,disposeLight,onLightsUpdated,selLight,setMarkerFilter,showMarkers,updateLights};
