import * as THREE from 'three';
import {camera,renderer,scene} from './renderer.js';
import {ground,lightRoot,wall} from './stage.js';
import {state,view} from '../state/state.js';

/* The glossy floor (state.floorGloss on/off, state.floorReflect 0..1 its opacity, state.floorBlur 0..1): the devices mirrored in the floor, as on a polished
   table. A plane just under the shadow catcher draws the scene as seen from the camera mirrored in the floor (rendered
   into a target with its depth), and fades and blurs each reflected point by its height above the floor: the contact
   is crisp and strong, higher parts soft and faint (the mip level and the falloff come from the height, rebuilt from
   the target's depth). Stronger at grazing angles (Fresnel). It sits on layer 1: the main camera sees it, the mirror
   camera does not (a mirror does not reflect itself). The floor, the wall, the light spheres and the contact-shadow
   planes stay out of the mirror pass.
   The path tracer cannot draw this (its floor is a calibrated shadow catcher): reflectionLayer() renders the plane
   alone, behind the devices' depth, and pathtrace.js lays it over the finished picture. */
const LAYER=1;
const target=new THREE.WebGLRenderTarget(1,1,{generateMipmaps:true,minFilter:THREE.LinearMipmapLinearFilter,magFilter:THREE.LinearFilter,
  colorSpace:THREE.SRGBColorSpace,internalFormat:'RGBA8',depthBuffer:true,depthTexture:new THREE.DepthTexture(1,1,THREE.UnsignedIntType)});
target.isXRRenderTarget=true;  // tone mapped and sRGB like the frames it is composited into (accumulation.js)
const mirrorCam=new THREE.PerspectiveCamera();mirrorCam.layers.set(0);
const textureMatrix=new THREE.Matrix4();
const uniforms={tMirror:{value:target.texture},tDepth:{value:target.depthTexture},textureMatrix:{value:textureMatrix},
  uProjInv:{value:new THREE.Matrix4()},uCamWorld:{value:new THREE.Matrix4()},uPlane:{value:new THREE.Vector4(0,1,0,0)},
  uStrength:{value:0},uBlur:{value:.5},uFade:{value:10},uMaxLod:{value:6}};
const material=new THREE.ShaderMaterial({uniforms,transparent:true,depthWrite:false,toneMapped:false,
  vertexShader:`uniform mat4 textureMatrix;varying vec4 vUv4;varying vec3 vWorld;
    void main(){vUv4=textureMatrix*vec4(position,1.0);vec4 w=modelMatrix*vec4(position,1.0);vWorld=w.xyz;gl_Position=projectionMatrix*viewMatrix*w;}`,
  fragmentShader:`uniform sampler2D tMirror;uniform sampler2D tDepth;uniform mat4 uProjInv;uniform mat4 uCamWorld;uniform vec4 uPlane;
    uniform float uStrength;uniform float uBlur;uniform float uFade;uniform float uMaxLod;varying vec4 vUv4;varying vec3 vWorld;
    void main(){
      vec2 uv=vUv4.xy/vUv4.w;
      float d=texture2D(tDepth,uv).x;
      if(d>=1.0){gl_FragColor=vec4(0.0);return;}
      vec4 p=uProjInv*vec4(uv*2.0-1.0,d*2.0-1.0,1.0);p/=p.w;vec3 P=(uCamWorld*p).xyz;
      float h=max(0.0,dot(uPlane.xyz,P)+uPlane.w);                    // the reflected point's height above the floor
      float lod=clamp(uBlur*h/uFade*uMaxLod,0.0,uMaxLod);
      vec4 c=textureLod(tMirror,uv,lod);
      float fall=exp(-2.2*h/uFade);
      vec3 V=normalize(cameraPosition-vWorld);float ct=abs(dot(V,uPlane.xyz));float F=0.04+0.96*pow(1.0-ct,5.0);
      float a=c.a*uStrength*fall*mix(0.55,1.0,F);
      gl_FragColor=vec4(c.rgb/max(c.a,1e-3),a);
    }`});
const plane=new THREE.Mesh(new THREE.PlaneGeometry(4000,4000),material);
plane.rotation.x=-Math.PI/2;plane.renderOrder=-1;plane.layers.set(LAYER);plane.frustumCulled=false;scene.add(plane);
camera.layers.enable(LAYER);

const N=new THREE.Vector3(),P0=new THREE.Vector3(),C=new THREE.Vector3(),L=new THREE.Vector3(),T=new THREE.Vector3(),R=new THREE.Matrix4();
const clip=new THREE.Plane(),q=new THREE.Vector4(),clipV=new THREE.Vector4();
// studio only; independent of the floor's shadow switch
const reflectOn=()=>state.env!=='space'&&!!state.floorGloss&&(state.floorReflect||0)>0;
// keeps the plane under the floor (transform.js calls this after it places the floor)
function placeReflection(){
  plane.visible=reflectOn();if(!plane.visible)return;
  plane.position.copy(ground.position);plane.position.y-=.002;plane.updateMatrixWorld();
  const R0=view.fitRadius;uniforms.uStrength.value=Math.min(1,state.floorReflect);uniforms.uBlur.value=state.floorBlur??.5;uniforms.uFade.value=R0*.38;
}
// what the mirror must not see: the floor and wall themselves, the light spheres, the contact-shadow planes
function hideForMirror(){
  const off=[];const h=o=>{if(o.visible){o.visible=false;off.push(o);}};
  h(ground);h(wall);lightRoot.children.forEach(o=>{if(o.isMesh)h(o);});
  scene.traverse(o=>{if(o.userData&&o.userData.ao)h(o);});
  return ()=>off.forEach(o=>{o.visible=true;});
}
// the mirror pass, before the plane is drawn (three's Reflector, with the depth kept and the scene given explicitly)
plane.onBeforeRender=(r,s,cam)=>{
  P0.setFromMatrixPosition(plane.matrixWorld);C.setFromMatrixPosition(cam.matrixWorld);
  R.extractRotation(plane.matrixWorld);N.set(0,0,1).applyMatrix4(R);
  T.subVectors(P0,C);if(T.dot(N)>0)return;  // the camera is under the floor
  T.reflect(N).negate().add(P0);
  R.extractRotation(cam.matrixWorld);L.set(0,0,-1).applyMatrix4(R).add(C);
  const look=new THREE.Vector3().subVectors(P0,L).reflect(N).negate().add(P0);
  mirrorCam.position.copy(T);mirrorCam.up.set(0,1,0).applyMatrix4(R).reflect(N);mirrorCam.lookAt(look);
  mirrorCam.far=cam.far;mirrorCam.updateMatrixWorld();mirrorCam.projectionMatrix.copy(cam.projectionMatrix);
  textureMatrix.set(.5,0,0,.5,0,.5,0,.5,0,0,.5,.5,0,0,0,1).multiply(mirrorCam.projectionMatrix).multiply(mirrorCam.matrixWorldInverse).multiply(plane.matrixWorld);
  // oblique near plane at the floor: nothing under the floor is mirrored up
  clip.setFromNormalAndCoplanarPoint(N,P0).applyMatrix4(mirrorCam.matrixWorldInverse);
  clipV.set(clip.normal.x,clip.normal.y,clip.normal.z,clip.constant);
  const pm=mirrorCam.projectionMatrix,e=pm.elements;
  q.x=(Math.sign(clipV.x)+e[8])/e[0];q.y=(Math.sign(clipV.y)+e[9])/e[5];q.z=-1;q.w=(1+e[10])/e[14];
  clipV.multiplyScalar(2/clipV.dot(q));e[2]=clipV.x;e[6]=clipV.y;e[10]=clipV.z+1;e[14]=clipV.w;
  uniforms.uProjInv.value.copy(mirrorCam.projectionMatrix).invert();uniforms.uCamWorld.value.copy(mirrorCam.matrixWorld);
  uniforms.uPlane.value.set(0,1,0,-P0.y);
  // the target follows the frame's size (half of it: the reflection is soft, and the mirror costs a whole pass)
  const sz=r.getDrawingBufferSize(new THREE.Vector2()),cur=r.getRenderTarget(),w=Math.max(1,Math.round((cur?cur.width:sz.x)/2)),hh=Math.max(1,Math.round((cur?cur.height:sz.y)/2));
  if(target.width!==w||target.height!==hh)target.setSize(w,hh);
  const show=hideForMirror(),xr=r.xr.enabled,auto=r.shadowMap.autoUpdate,clear=r.getClearAlpha(),cc=r.getClearColor(new THREE.Color());
  r.xr.enabled=false;r.shadowMap.autoUpdate=false;plane.visible=false;
  r.setRenderTarget(target);r.setClearColor(0x000000,0);r.state.buffers.depth.setMask(true);r.clear();r.render(scene,mirrorCam);
  r.setRenderTarget(cur);r.setClearColor(cc,clear);r.xr.enabled=xr;r.shadowMap.autoUpdate=auto;plane.visible=true;show();
  const vp=r.getCurrentViewport(new THREE.Vector4());if(vp)r.state.viewport(vp);
};

/* The reflection alone (W x H, transparent), behind the devices: their depth first (no colour), then the plane.
   For the path tracer's picture (pathtrace.js); null when there is no glossy floor. */
function reflectionLayer(W,H){
  if(!reflectOn())return null;
  const rt=new THREE.WebGLRenderTarget(W,H,{samples:4,colorSpace:THREE.SRGBColorSpace,internalFormat:'RGBA8'});rt.isXRRenderTarget=true;
  const depthOnly=new THREE.MeshBasicMaterial({colorWrite:false});
  const cur=renderer.getRenderTarget(),clear=renderer.getClearAlpha(),cc=renderer.getClearColor(new THREE.Color()),auto=renderer.autoClear;
  renderer.setRenderTarget(rt);renderer.setClearColor(0x000000,0);renderer.clear();
  const show=hideForMirror();plane.visible=false;scene.overrideMaterial=depthOnly;
  renderer.render(scene,camera);
  scene.overrideMaterial=null;show();plane.visible=true;
  const layers=camera.layers.mask;camera.layers.set(LAYER);renderer.autoClear=false;
  renderer.render(scene,camera);
  camera.layers.mask=layers;renderer.autoClear=auto;
  const px=new Uint8Array(W*H*4);renderer.readRenderTargetPixels(rt,0,0,W,H,px);
  renderer.setRenderTarget(cur);renderer.setClearColor(cc,clear);rt.dispose();depthOnly.dispose();
  const c=document.createElement('canvas');c.width=W;c.height=H;const g=c.getContext('2d'),img=g.createImageData(W,H);
  for(let y=0;y<H;y++)img.data.set(px.subarray((H-1-y)*W*4,(H-y)*W*4),y*W*4);
  g.putImageData(img,0,0);return c;
}

export {placeReflection,plane as reflectionPlane,reflectOn,reflectionLayer};
