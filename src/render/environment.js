import * as THREE from 'three';
import {glareU} from '../devices/materials.js';
import {lightTan} from '../lights/mods.js';
import {renderer,req,scene} from './renderer.js';
import {roomTexture} from './room.js';
import {state} from '../state/state.js';
import {D2R,V3,mkCanvas} from '../util.js';

/* ---------- studio environment (reflections) ---------- */
const pmrem=new THREE.PMREMGenerator(renderer);
const envScene=new THREE.Scene();
// the room (render/room.js) on a sphere, sampled by direction: with the fill lights for the devices, plain for the glass
const roomU={map:{value:null},k:{value:1}},ROOMS={full:roomTexture(true),plain:roomTexture(false)};
const roomMat=new THREE.ShaderMaterial({side:THREE.BackSide,uniforms:roomU,
  vertexShader:'varying vec3 vDir;void main(){vDir=position;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.0);}',
  fragmentShader:`uniform sampler2D map;uniform float k;varying vec3 vDir;
    void main(){vec3 d=normalize(vDir);vec2 uv=vec2(atan(d.z,d.x)*0.15915494+0.5,asin(clamp(d.y,-1.0,1.0))*0.31830989+0.5);
      gl_FragColor=vec4(textureLod(map,uv,0.0).rgb*k,1.0);}`});
envScene.add(new THREE.Mesh(new THREE.SphereGeometry(10,48,24),roomMat));
// black flag on the right: a dark reflection that gives metal edges contrast
const flag=new THREE.Mesh(new THREE.PlaneGeometry(6,9),new THREE.MeshBasicMaterial({color:0x111111,side:THREE.DoubleSide}));
flag.position.set(8.4,1,-1.5);flag.lookAt(0,0,0);envScene.add(flag);
const envLights=new THREE.Group();envScene.add(envLights);
function panelTex(kind){
  const c=mkCanvas(256,256),g=c.getContext('2d');
  if(kind==='window'){g.fillStyle='#fff';g.fillRect(0,0,256,256);g.fillStyle='#222';g.fillRect(122,0,12,256);g.fillRect(0,122,256,12);
    g.fillRect(0,0,256,8);g.fillRect(0,248,256,8);g.fillRect(0,0,8,256);g.fillRect(248,0,8,256);}
  else{const rad=kind==='soft';const gr=rad?g.createRadialGradient(128,128,10,128,128,128):g.createRadialGradient(128,128,0,128,128,128);
    if(rad){gr.addColorStop(0,'#ffffff');gr.addColorStop(.7,'#e8e8e8');gr.addColorStop(.92,'#bdbdbd');gr.addColorStop(1,'#000');}
    else{gr.addColorStop(0,'#fff');gr.addColorStop(.5,'#fff');gr.addColorStop(1,'#000');}
    g.fillStyle=gr;g.fillRect(0,0,256,256);}
  const t=new THREE.CanvasTexture(c);t.colorSpace=THREE.SRGBColorSpace;return t;
}
const PANEL_TEX={soft:panelTex('soft'),hot:panelTex('hot'),window:panelTex('window')};
let envSig='',envTimer=null,envRT=null,glassRT=null;
function envSignature(){return state.ambient.toFixed(2)+'|'+state.lights.map(L=>[L.mod,L.type,L.az,L.el,L.dist,L.size,L.intensity,L.color].join(',')).join(';');}
const AREA_MODS=new Set(['softbox','strip','window']);
function rebuildEnv(){
  envLights.children.slice().forEach(m=>{envLights.remove(m);m.geometry.dispose();m.material.dispose();});
  roomU.k.value=glareU.room.value=.25+.75*state.ambient;
  state.lights.forEach(L=>{
    // a softbox, strip box or window has an area light twin for its highlight (render/arealights.js): not here as well
    if(AREA_MODS.has(L.mod)&&L.intensity>0&&!window.__noAreaLights)return;
    const az=L.az*D2R,el=L.el*D2R,dir=new V3(Math.cos(el)*Math.sin(az),Math.sin(el),Math.cos(el)*Math.cos(az)),dist=8.5;
    const tan=lightTan(L),w=Math.max(.3,Math.min(14,dist*tan));let geo,kind='soft',val=3.2*L.intensity;
    switch(L.mod){
      case 'sun':geo=new THREE.CircleGeometry(.35,24);kind='hot';val=26*L.intensity;break;
      case 'overcast':geo=new THREE.CircleGeometry(Math.min(9,w/2),40);val=1.6*L.intensity;break;
      case 'window':geo=new THREE.PlaneGeometry(w,w*1.3);kind='window';val=2.6*L.intensity;break;
      case 'strip':geo=new THREE.PlaneGeometry(w*.3,w*1.5);break;
      case 'softbox':geo=new THREE.PlaneGeometry(w*1.25,w*.85);break;
      case 'octa':geo=new THREE.CircleGeometry(w/2,8);break;
      case 'umbrella':geo=new THREE.CircleGeometry(w/2,16);val=2.6*L.intensity;break;
      case 'flash':case 'reflector':case 'bulb':geo=new THREE.CircleGeometry(Math.max(.25,w/2),24);kind='hot';val=10*L.intensity;break;
      case 'dish':geo=new THREE.CircleGeometry(w/2,32);val=4.5*L.intensity;break;
      default:geo=new THREE.PlaneGeometry(w,w);
    }
    const mat=new THREE.MeshBasicMaterial({map:PANEL_TEX[kind],side:THREE.DoubleSide});
    mat.color.set(L.color).multiplyScalar(val);
    const p=new THREE.Mesh(geo,mat);p.position.copy(dir.multiplyScalar(dist));p.lookAt(0,0,0);envLights.add(p);
  });
  const old=envRT,old2=glassRT,bake=map=>{roomU.map.value=map;return pmrem.fromScene(envScene,0.02,.1,50);};
  envRT=bake(ROOMS.full);scene.environment=envRT.texture;glassRT=bake(ROOMS.plain);glareU.env.value=glassRT.texture;
  if(old)old.dispose();if(old2)old2.dispose();
  envSig=envSignature();req();
}
function scheduleEnv(now){
  if(envSignature()===envSig)return;
  clearTimeout(envTimer);if(now)rebuildEnv();else envTimer=setTimeout(rebuildEnv,140);
}

export {scheduleEnv};
