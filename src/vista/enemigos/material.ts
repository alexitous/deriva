// Material único del reptador: PBR con el atlas (color, normales, ORM, emisivo) y dos atributos por
// instancia que comparten las 23 mallas (un solo programa, ningún material por dron):
// - `aLuz` (vec4): rgb = tinte de la luz de la zona (multiplica la luz indirecta y los reflejos de
//   la sonda, como en el arma); w = multiplicador del emisivo (el ojo, o el testigo en su malla).
// - `aDestello` (float): destello blanco al recibir daño y chispazos al morir.
import * as THREE from 'three';
import type { DatosReptador } from './datos';
import type { TexturasReptador } from './carga';

export interface UniformesReptador {
  /** Fuerza de los reflejos de la sonda. */
  uEspecular: { value: number };
  /** Luz ambiente extra (sin sonda, en calidad baja), radiancia lineal. */
  uAmbiente: { value: THREE.Color };
  /** Fuerza de la luz difusa indirecta (sonda × tinte). */
  uDifuso: { value: number };
}

const PARS_V = /* glsl */ `
attribute vec4 aLuz;
attribute float aDestello;
varying vec4 vLuz;
varying float vDestello;
`;

const PARS_F = /* glsl */ `
uniform float uEspecular;
uniform float uDifuso;
uniform vec3 uAmbiente;
varying vec4 vLuz;
varying float vDestello;
`;

const EMISIVO = /* glsl */ `
#include <emissivemap_fragment>
totalEmissiveRadiance *= vLuz.w;
totalEmissiveRadiance += ( diffuseColor.rgb * 3.0 + vec3( 0.6, 0.5, 0.4 ) ) * vDestello;
`;

const TINTE = /* glsl */ `
#include <lights_fragment_maps>
irradiance *= vLuz.rgb * uDifuso;
iblIrradiance *= vLuz.rgb * uDifuso;
radiance *= vLuz.rgb * uEspecular;
irradiance += uAmbiente * vLuz.rgb;
`;

export function crearUniformes(): UniformesReptador {
  return { uEspecular: { value: 0.6 }, uDifuso: { value: 0.7 }, uAmbiente: { value: new THREE.Color(0, 0, 0) } };
}

export function materialReptador(datos: DatosReptador, tex: TexturasReptador, u: UniformesReptador): THREE.MeshStandardMaterial {
  const m = new THREE.MeshStandardMaterial({
    name: 'reptador',
    map: tex.color,
    // la pintura amarilla del atlas, bajo la linterna y con AgX, se lavaba hasta el crema
    color: new THREE.Color(0.8, 0.8, 0.8),
    normalMap: tex.normal,
    aoMap: tex.orm,
    aoMapIntensity: 1,
    roughnessMap: tex.orm,
    metalnessMap: tex.orm,
    roughness: 1,
    metalness: 1,
    emissive: new THREE.Color(1, 1, 1),
    emissiveMap: tex.emisivo,
    emissiveIntensity: datos.materiales.reptador.intensidad_emisiva,
    envMapIntensity: 1,
    side: THREE.DoubleSide,
  });
  m.onBeforeCompile = (sh) => {
    Object.assign(sh.uniforms, u);
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', '#include <common>\n' + PARS_V)
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvLuz = aLuz;\nvDestello = aDestello;');
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', '#include <common>\n' + PARS_F)
      .replace('#include <emissivemap_fragment>', EMISIVO)
      .replace('#include <lights_fragment_maps>', TINTE);
  };
  m.customProgramCacheKey = () => 'deriva-reptador-1';
  return m;
}
