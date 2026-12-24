import * as THREE from 'three';
// Shared gummy / jelly toy material: glossy clearcoat on the outside, fake translucency inside.
// Instead of a transmission pass (expensive, and wrong for opaque squishy toys) the jelly look is
// painted in the fragment shader, all driven by the vertex colour:
//   (a) a view-dependent fresnel rim glow,
//   (b) a soft inner "candy glow" (emissive lift toward the base colour),
//   (c) subtle large-scale colour mottling.
// No textures and no extra render targets, so it stays cheap while geometry positions and normals
// are rewritten every frame by the soft-body skin (no skinning / bones involved).
const NOISE = /* glsl */ `
// tiny 3D value noise: one hash per lattice corner, two octaves per fragment
float jellyHash( vec3 p ) {
  p = fract( p * 0.3183099 + 0.1 );
  p *= 17.0;
  return fract( p.x * p.y * p.z * ( p.x + p.y + p.z ) );
}
float jellyNoise( vec3 p ) {
  vec3 i = floor( p ), f = fract( p );
  f = f * f * ( 3.0 - 2.0 * f );
  return mix(
    mix( mix( jellyHash( i ), jellyHash( i + vec3( 1, 0, 0 ) ), f.x ),
         mix( jellyHash( i + vec3( 0, 1, 0 ) ), jellyHash( i + vec3( 1, 1, 0 ) ), f.x ), f.y ),
    mix( mix( jellyHash( i + vec3( 0, 0, 1 ) ), jellyHash( i + vec3( 1, 0, 1 ) ), f.x ),
         mix( jellyHash( i + vec3( 0, 1, 1 ) ), jellyHash( i + vec3( 1, 1, 1 ) ), f.x ), f.y ),
    f.z );
}
`;
// Strengths of the two fake-translucency terms (linear, added on top of the lit surface).
const RIM_STRENGTH = '0.58';
const GLOW_STRENGTH = '0.17';
function injectJelly(shader) {
    shader.vertexShader = shader.vertexShader
        .replace('#include <common>', '#include <common>\nvarying vec3 vJellyPos;')
        // Object-space position of the vertex: sticks to the body as it wobbles, so no swimming noise.
        .replace('#include <begin_vertex>', '#include <begin_vertex>\nvJellyPos = position;');
    shader.fragmentShader = shader.fragmentShader
        .replace('#include <common>', `#include <common>\nvarying vec3 vJellyPos;\n#define JELLY_RIM ${RIM_STRENGTH}\n#define JELLY_GLOW ${GLOW_STRENGTH}\n${NOISE}`)
        // (c) large-scale colour mottling: two low-frequency octaves, subtle multiplicative lift/dip
        .replace('#include <color_fragment>', `#include <color_fragment>
float jellyMottle = jellyNoise( vJellyPos * 1.35 ) * 0.62 + jellyNoise( vJellyPos * 3.6 + 5.7 ) * 0.38;
diffuseColor.rgb *= 0.9 + 0.2 * jellyMottle;`)
        // let the same noise slightly vary gloss, so the surface reads hand-poured rather than uniform
        .replace('#include <roughnessmap_fragment>', '#include <roughnessmap_fragment>\nroughnessFactor *= 0.92 + 0.16 * jellyMottle;')
        // (a) fresnel rim + (b) inner candy glow. `normal` is the view-space normal from
        // normal_fragment_begin, vViewPosition points at the camera in view space.
        .replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>
{
  vec3 jellyView = normalize( vViewPosition );
  float jellyRim = pow( 1.0 - saturate( dot( normal, jellyView ) ), 3.0 );
  // rim tinted by the vertex colour, pushed toward white at grazing angles
  totalEmissiveRadiance += mix( diffuseColor.rgb, vec3( 1.0 ), 0.45 ) * ( jellyRim * JELLY_RIM );
  // inner glow: light "scattering" through the jelly keeps the shadowed side colourful
  totalEmissiveRadiance += diffuseColor.rgb * ( JELLY_GLOW * ( 0.8 + 0.4 * jellyMottle ) );
}`);
}
let shared = null;
// One shared instance for every jelly toy; colours come from the geometry's vertex colours.
export function jellyMaterial() {
    if (shared)
        return shared;
    const m = new THREE.MeshPhysicalMaterial({
        color: '#ffffff',
        vertexColors: true,
        roughness: 0.13,
        metalness: 0,
        clearcoat: 1.0,
        clearcoatRoughness: 0.035,
        ior: 1.46,
        sheen: 0.5,
        sheenColor: '#ffffff',
        sheenRoughness: 0.45,
        envMapIntensity: 1.45,
    });
    m.onBeforeCompile = injectJelly;
    m.customProgramCacheKey = () => 'jelly-gummy-v1';
    shared = m;
    return m;
}
const _hsl = { h: 0, s: 0, l: 0 };
// Candy-bright version of a toy colour (same hue, lighter and a little more saturated), for
// glow sprites, point lights or rim accents that should match the jelly inner glow.
export function jellyGlow(toyColor) {
    const c = new THREE.Color(toyColor);
    c.getHSL(_hsl, THREE.SRGBColorSpace);
    c.setHSL(_hsl.h, Math.min(1, _hsl.s * 1.1 + 0.06), Math.min(0.86, Math.max(0.64, _hsl.l + 0.16)), THREE.SRGBColorSpace);
    return c;
}
