import * as THREE from 'three';

/* The tone curve of both qualities: Khronos PBR Neutral with two changes. Neutral subtracts up to .04 at the dark end
   (it assumes a 4 % reflection on everything) and ACES, which the live view used to have, crushes the darks further:
   dark metal and dark UI came out black, so there is no toe here: a colour is what it is up to KNEE. And Neutral's
   highlight roll-off starts at .76, which turned white into 236. In the shaders it stands in for three's
   CustomToneMapping (renderer.js); toneOf is the same curve on the CPU (pathtrace.js preTone inverts it). */
const KNEE=.92;
const chunk=THREE.ShaderChunk.tonemapping_pars_fragment,id='vec3 CustomToneMapping( vec3 color ) { return color; }';
if(!chunk.includes(id))console.warn('tone: CustomToneMapping not found (three upgrade?), no highlight roll-off');
THREE.ShaderChunk.tonemapping_pars_fragment=chunk.replace(id,`vec3 CustomToneMapping( vec3 color ) {
	color *= toneMappingExposure; float p = max( color.r, max( color.g, color.b ) ); if ( p < ${KNEE} ) return color;
	float d = 1.0 - ${KNEE}; float np = 1.0 - d * d / ( p + d - ${KNEE} ); color *= np / p;
	return mix( color, vec3( np ), 1.0 - 1.0 / ( 0.15 * ( p - np ) + 1.0 ) );
}`);
function toneOf(c,ex){
  let r=c.r*ex,g=c.g*ex,b=c.b*ex;const sc=KNEE,peak=Math.max(r,g,b);if(peak<sc)return [r,g,b];
  const d=1-sc,np=1-d*d/(peak+d-sc),k=np/peak,m=1-1/(.15*(peak-np)+1);
  return [r*k+(np-r*k)*m,g*k+(np-g*k)*m,b*k+(np-b*k)*m];
}

export {KNEE,toneOf};
