// An imported model with a screen: a GLB made in the page (a body, a stand and a mesh named "Screen", tilted back a
// little, with a rotated node above it) goes through the real import path; the screen is found by its name
// (devices/model.js findScreen) and shows a test image (arrow up, "TOP" at the top, "L" at the left: orientation).
// Env: RY (scene turn), PRESET, MANUAL=1 (no name: the screen is marked by its path instead), NONE=1 (no screen),
// CURVED=1 (a curved screen with its own UVs, glTF convention: v down), UV=file (use them; default: the planar projection),
// SHADOW=0 (the model casts none), CONTACT=0 (no contact shadow).
module.exports=async(app,{env})=>{
  const st=app('state'),THREE=app('THREE');
  const {GLTFExporter}=await import('/node_modules/three/examples/jsm/exporters/GLTFExporter.js');
  const g=new THREE.Group(),dark=new THREE.MeshStandardMaterial({color:0x2a2d33,roughness:.45,metalness:.6});
  const head=new THREE.Group();head.rotation.x=-.12;head.position.y=.25;g.add(head);
  const body=new THREE.Mesh(new THREE.BoxGeometry(.6,.36,.03),dark);body.name='Body';head.add(body);
  let sg=new THREE.PlaneGeometry(.56,.32);
  if(env.CURVED){
    // a strongly curved band (a 0.25 radius arc) bulging towards the viewer, UVs along the arc with v flipped to glTF's
    const R=.25,T=.56/R;sg=new THREE.CylinderGeometry(R,R,.32,48,1,true,-T/2,T);
    const uv=sg.attributes.uv;for(let i=0;i<uv.count;i++)uv.setY(i,1-uv.getY(i));
    sg.translate(0,0,.0151-R+.05);
  }
  const scr=new THREE.Mesh(sg,new THREE.MeshStandardMaterial({color:0x000000,roughness:.2}));
  scr.name=env.MANUAL?'Part_7':'Screen';scr.position.z=.0151;head.add(scr);
  const stand=new THREE.Mesh(new THREE.BoxGeometry(.06,.25,.04),dark);stand.position.set(0,.06,-.03);g.add(stand);
  const base=new THREE.Mesh(new THREE.BoxGeometry(.24,.015,.16),dark);base.position.y=-.06;g.add(base);
  const buf=await new GLTFExporter().parseAsync(g,{binary:true});
  const a=await app('loadModelFile')(new File([buf],'monitor.glb',{type:'model/gltf-binary'}));
  const d=app('addModel')(a);d.modelSize=40;
  if(env.MANUAL){d.modelScreen=app('pathOf')(a.scene,a.scene.getObjectByName('Part_7'));}
  if(env.NONE)d.modelScreen=null;
  if(env.UV)d.modelScreenUV=env.UV;if(env.SHADOW==='0')d.modelShadow=false;if(env.CONTACT==='0')d.modelContact=false;
  app('rebuild')(d,true);
  const c=document.createElement('canvas');c.width=1600;c.height=900;const x=c.getContext('2d');
  const gr=x.createLinearGradient(0,0,1600,900);gr.addColorStop(0,'#3a5bff');gr.addColorStop(1,'#b45cff');x.fillStyle=gr;x.fillRect(0,0,1600,900);
  x.fillStyle='#fff';x.font='bold 120px sans-serif';x.textAlign='center';x.fillText('TOP',800,150);x.textAlign='left';x.fillText('L',60,480);
  x.beginPath();x.moveTo(800,300);x.lineTo(900,520);x.lineTo(700,520);x.closePath();x.fill();x.fillRect(770,520,60,200);
  d.img=c;d.fit='cover';app('setScreenTexture')(d);
  st.scene.ry=+(env.RY||-20);st.scene.rx=-6;if(env.PRESET)app('applyLightPreset')(app('LIGHT_PRESETS')[+env.PRESET]);
  app('refit')();st.scene.zoom=1;st.ratio='4:5';app('layout')();app('applyTransform')();
  console.log('SCREEN path='+d.modelScreen+' sw/sh='+(app('RT').get(d.id).sw/app('RT').get(d.id).sh).toFixed(3));
};
