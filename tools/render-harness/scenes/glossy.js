// The glossy floor (render/reflection.js): a laptop and a phone on a light studio floor. Env: REFLECT (0..1, default
// .45), BLUR (0..1), BG (solid colour; default the studio gradient), C (composition index, default 1), PRESET.
module.exports=async(app,{env})=>{
  const st=app('state');
  app('applyComp')(app('COMPS')[+(env.C||1)]);
  if(env.PRESET)app('applyLightPreset')(app('LIGHT_PRESETS')[+env.PRESET]);
  if(env.BG){st.bg='solid';st.solid=env.BG;}
  st.floor=true;st.floorGloss=env.REFLECT!=='0';st.floorReflect=+(env.REFLECT??.45);st.floorBlur=+(env.BLUR??.5);
  st.scene.rx=+(env.RX||-8);
  st.ratio='4:5';app('layout')();app('applyTransform')();
};
