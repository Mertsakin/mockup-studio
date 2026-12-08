import * as THREE from 'three';
import {RectAreaLightUniformsLib} from 'three/examples/jsm/lights/RectAreaLightUniformsLib.js';

/* Area lights in the raster view (the live view, the fast exports): a softbox, a strip box or a window is a rectangle,
   and its highlight on a glossy surface (a phone's back, a laptop lid) should be that rectangle, sharp or soft with the
   surface's roughness. The light that casts the shadow (a spot or a directional, lights/runtime.js) adds a point-like
   highlight instead, and the environment (environment.js) only an approximate, prefiltered one.
   So each rectangular source gets a RectAreaLight twin (LTC: the analytic highlight of a rectangle) that gives the
   highlight alone, while the shadow-casting light keeps the diffuse light and the shadow and gives up its highlight:
   - lights_physical_pars_fragment: a rect area light adds no diffuse (the twin's job is the highlight);
   - lights_fragment_begin: the specular a spot or directional light adds is scaled by 1 - its uSpotSpecOff /
     uDirSpecOff entry (0 by default: materials that miss the uniform keep their highlights), set per light index in
     three's own order (lights/runtime.js specOff: shadow casters first);
   - environment.js leaves the twinned sources out of the reflection environment (the highlight would count twice).
   Applied once at start-up (renderer.js), like the PCSS patch; three upgrades that move these lines stop with an error. */
const MAX=8;
const spotOffU={value:new Float32Array(MAX)},dirOffU={value:new Float32Array(MAX)};
function patchAreaLights(){
  RectAreaLightUniformsLib.init();
  const C=THREE.ShaderChunk;
  const diffuseLine='reflectedLight.directDiffuse += lightColor * material.diffuseContribution * LTC_Evaluate( normal, viewDir, position, mat3( 1.0 ), rectCoords );';
  if(!C.lights_physical_pars_fragment.includes(diffuseLine))throw new Error('arealights: the rect area light\'s diffuse line was not found (three upgrade?)');
  C.lights_physical_pars_fragment=C.lights_physical_pars_fragment.replace(diffuseLine,'// (area lights: highlight only, render/arealights.js)');
  C.lights_pars_begin+='\nuniform float uSpotSpecOff[ '+MAX+' ];\nuniform float uDirSpecOff[ '+MAX+' ];\n';
  // the RE_Direct call of the spot and directional loops: keep the specular it adds, scaled
  const call='RE_Direct( directLight, geometryPosition, geometryNormal, geometryViewDir, geometryClearcoatNormal, material, reflectedLight );';
  const wrap=u=>'{ vec3 s0 = reflectedLight.directSpecular;\n#ifdef USE_CLEARCOAT\nvec3 c0 = clearcoatSpecularDirect;\n#endif\n'+call+
    '\nfloat keep = 1.0 - '+u+'[ i ];\nreflectedLight.directSpecular = s0 + ( reflectedLight.directSpecular - s0 ) * keep;\n#ifdef USE_CLEARCOAT\nclearcoatSpecularDirect = c0 + ( clearcoatSpecularDirect - c0 ) * keep;\n#endif\n}';
  let src=C.lights_fragment_begin;
  const spot=src.indexOf('#if ( NUM_SPOT_LIGHTS > 0 ) && defined( RE_Direct )'),dir=src.indexOf('#if ( NUM_DIR_LIGHTS > 0 ) && defined( RE_Direct )');
  if(spot<0||dir<0)throw new Error('arealights: the light loops were not found (three upgrade?)');
  const at=(s,from)=>{const i=s.indexOf(call,from);if(i<0)throw new Error('arealights: RE_Direct not found');return i;};
  // the directional loop first (later in the text), so the spot loop's offset stays valid
  let i=at(src,dir);src=src.slice(0,i)+wrap('uDirSpecOff')+src.slice(i+call.length);
  i=at(src,spot);src=src.slice(0,i)+wrap('uSpotSpecOff')+src.slice(i+call.length);
  C.lights_fragment_begin=src;
}
// every lit material gets the two arrays (render/accumulation.js hookSeed)
function areaUniforms(sh){sh.uniforms.uSpotSpecOff=spotOffU;sh.uniforms.uDirSpecOff=dirOffU;}

export {MAX as AREA_MAX,areaUniforms,dirOffU,patchAreaLights,spotOffU};
