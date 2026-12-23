import * as THREE from 'three';
import {DEFAULT_MODEL_CM} from './constants.js';
import {V3} from '../util.js';

let uid=0;
// restored projects carry their own ids: new devices must continue after them
const reserveDeviceIds=max=>{uid=Math.max(uid,max);};
function newDevice(type,o){
  return Object.assign({id:++uid,type,landscape:false,notch:'hole',backFinish:'matte',lidAngle:112,foldAngle:180,colorKey:'graphite',custom:'#7a5cff',
    fit:'cover',screenBg:'#000000',glare:true,finish:null,px:0,py:0,pz:0,rx:0,ry:0,rz:0,scale:1,
    img:null,imgName:'',video:null,videoName:'',videoT0:0,videoLoop:true,videoPoster:null,scroll:0,tracks:{},designT:0,siteUrl:'',frameImg:null,frameName:'',coverImg:null,coverImgName:'',screenRect:null,url:'example.com',theme:'light',winRatio:'16:10',pageRatio:'3:4',
    // type 'model': the loaded GLB (devices/model.js), its file name and its size in cm on the longest edge
    // modelScreenUV: 'plane' (a projection onto the screen mesh's plane) | 'file' (the file's own UVs: curved screens);
    // modelShadow: casts shadows, modelContact: the contact shadow under it
    model:null,modelName:'',modelSize:DEFAULT_MODEL_CM,modelScreen:null,modelScreenUV:'plane',modelShadow:true,modelContact:true,
    kb:'us',  // the laptop's key legends: 'us' | 'tr' (Turkish Q)
    // the status bar on a phone's / tablet's screen (devices/status-bar.js): on for new devices
    statusBar:true,statusTime:'12:30',statusStyle:'auto',statusBg:'#ffffff',statusInk:'#0b0b0d'},o||{});
}
const state={
  // the camera: view angles, Yakınlık, lens (fov: vertical angle), shift; fnum and focusDist (cm) belong to the depth of
  // field (render/lens.js) and animate like the rest
  scene:{rx:6,ry:26,rz:0,zoom:1,fov:28,panX:0,panY:0,fnum:2.8,focusDist:60},
  devices:[],selected:null,mode:'rotate',gizmo:'translate',
  bg:'gradient',solid:'#eef1f4',bg1:'#dfe6ff',bg2:'#f4dcea',
  gradType:'linear',gradAngle:135,  // gradient: linear at gradAngle (CSS degrees: 0 = upwards, clockwise) or radial from the centre
  // bg 'image': bgImg (HTMLImageElement) placed by bgFit (cover | contain) x bgScale, shifted by bgX / bgY (fractions of the board)
  bgImg:null,bgImgName:'',bgFit:'cover',bgScale:1,bgX:0,bgY:0,
  // 2D items (PNG / SVG) over or under the 3D scene: {id,name,img,x,y (centre, fractions of the board),w (fraction of the
  // board width; height from the image's aspect),rot (deg),opacity,front}. Paint order = array order within each layer.
  items:[],selItem:null,
  // animation timing of this artboard (keys live on the devices: d.tracks, see state/anim.js)
  anim:{dur:5,fps:30,loop:true},
  // panorama set (ui/store.js): {g (set id), i (this board), n (boards)}; the boards share one scene, each shows its slice
  pano:null,
  // env 'space' (Uzay): no floor, wall or contact shadows, free orbit over the top (render/transform.js orbit);
  // worldLights: the lights turn with the scene instead of staying with the camera
  // glossy floor (render/reflection.js): on/off, the reflection's opacity, and how soft it gets with height
  floorGloss:false,floorReflect:.45,floorBlur:.5,
  // the board's music layers (state/music.js, ui/music.js)
  music:[],
  // stand: the devices stand on the floor and Eğim moves the camera (render/transform.js standView); off in documents
  // from before, where Eğim tilts the devices
  env:'studio',stand:true,worldLights:false,
  // depth of field (render/lens.js): null = off; {on, f, focus, blades, bg}
  dof:null,
  floor:true,wall:false,wallGap:.35,selfShadow:true,shadowColor:'#000000',shadowOpacity:.55,ambient:1,exposure:1,markers:true,showDome:true,lights:[],selLight:null,
  ratio:'4:5',customW:1920,customH:1080,artScale:1,size:3840,format:'png',quality:'fast',photoPreview:false
};
state.devices=[newDevice('phone')];state.selected=state.devices[0].id;
let itemUid=0;
const reserveItemIds=max=>{itemUid=Math.max(itemUid,max);};
const nextItemId=()=>++itemUid;
const byId=id=>state.devices.find(d=>d.id===id);
const selItem=()=>state.items.find(i=>i.id===state.selItem)||null;
const sel=()=>byId(state.selected)||state.devices[0];
// the floor (and the shadows it catches) is there: switched on, and not in space
const floorOn=()=>state.floor&&state.env!=='space';
// Eğim is the camera's height (the devices stand on the floor); not in space. The angles' order differs (Euler)
const standing=()=>!!state.stand&&state.env!=='space',viewOrder=()=>standing()?'XYZ':'YXZ';
// Framing shared by transforms, lights, layout and export (reassigned, so kept on an object).
const view={fitRadius:10,fitBox:new THREE.Box3(new V3(-5,-5,-5),new V3(5,5,5)),aspect:1};

export {byId,floorOn,newDevice,nextItemId,reserveDeviceIds,reserveItemIds,sel,selItem,standing,state,view,viewOrder};
