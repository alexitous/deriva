// Material de los drones (reptador, escupidor, coloso): PBR con el atlas (color, normales, ORM,
// emisivo) y atributos por instancia que comparten todas las mallas de un tipo (un solo programa,
// ningún material por dron):
// - `aLuz` (vec4): rgb = tinte de la luz de la zona (multiplica la luz indirecta y los reflejos de
//   la sonda, como en el arma); w = multiplicador del emisivo (el ojo, o el testigo en su malla).
// - `aDestello` (float): destello blanco al recibir daño y chispazos al morir.
// Pintura: el amarillo del atlas se apaga y ensucia (menos saturación, más oscuro en las juntas) y la
// oclusión del ORM se aplica más marcada, también a la luz directa (la linterna no debe borrar las
// juntas: el dron de juguete salía de una pintura limpia y uniforme bajo el foco).
//
// Variante `fundido`: una sola malla con todas las partes del dron (completas o simplificadas, ver
// `fundido.ts`) y el índice de la parte en `aParte`; la matriz de cada parte de cada dron se lee de
// una textura (`uMatrices`, una fila por instancia, cuatro téxeles por parte), así que todos los
// drones de un tipo son una llamada. Cada parte elige en `aCanal` de qué atributo por instancia toma
// la luz y el emisivo: 0 = `aLuz` (ojo), 1 = `aLuzT` (testigo), 2 = `aLuzE` (depósito, núcleo), y
// este último además un color que multiplica el emisivo (`aEmiCol`: el núcleo pasa de azul a naranja).
import * as THREE from 'three';
import type { DatosReptador } from './datos';
import type { TexturasReptador } from './carga';

export type UniformeMatrices = { value: THREE.DataTexture | null };

export interface UniformesReptador {
  /** Fuerza de los reflejos de la sonda. */
  uEspecular: { value: number };
  /** Luz ambiente extra (sin sonda, en calidad baja), radiancia lineal. */
  uAmbiente: { value: THREE.Color };
  /** Fuerza de la luz difusa indirecta (sonda × tinte). */
  uDifuso: { value: number };
  /** Saturación de la pintura (1 = la del atlas). */
  uSaturacion: { value: number };
  /** Exponente de la oclusión del ORM (1 = la del atlas; más, juntas más hondas). */
  uOclusion: { value: number };
  /** Cuánto oscurece la oclusión la luz directa (0 = nada, como three; 1 = igual que la indirecta). */
  uOclusionDirecta: { value: number };
  /** Brillo especular de la luz directa (linterna, ojo): la pintura gastada apenas brilla. */
  uEspecularDirecto: { value: number };
  /** Multiplicador del emisivo (ojo y sensores). */
  uEmisivo: { value: number };
}

const PARS_V = /* glsl */ `
attribute vec4 aLuz;
attribute float aDestello;
varying vec4 vLuz;
varying float vDestello;
`;

const PARS_V_LOD = /* glsl */ `
attribute vec4 aLuzT;
attribute vec4 aLuzE;
attribute vec3 aEmiCol;
attribute float aCanal;
attribute float aParte;
varying vec3 vEmiCol;
uniform highp sampler2D uMatrices;
// la matriz de instancia de three se sustituye por la de la parte, leída de la textura
mat4 mParteDron;
#define instanceMatrix mParteDron
`;

const INICIO_LOD = /* glsl */ `
void main() {
  {
    int x = int( aParte + 0.5 ) * 4;
    int y = gl_InstanceID;
    mParteDron = mat4( texelFetch( uMatrices, ivec2( x, y ), 0 ), texelFetch( uMatrices, ivec2( x + 1, y ), 0 ),
      texelFetch( uMatrices, ivec2( x + 2, y ), 0 ), texelFetch( uMatrices, ivec2( x + 3, y ), 0 ) );
  }
`;

const PARS_F = /* glsl */ `
uniform float uEspecular;
uniform float uDifuso;
uniform vec3 uAmbiente;
uniform float uSaturacion;
uniform float uOclusion;
uniform float uOclusionDirecta;
uniform float uEmisivo;
uniform float uEspecularDirecto;
varying vec4 vLuz;
varying float vDestello;
`;

const COLOR = /* glsl */ `
#include <color_fragment>
{
  // pintura gastada: menos saturada y algo más oscura donde el ORM marca juntas y golpes
  float l = dot( diffuseColor.rgb, vec3( 0.2126, 0.7152, 0.0722 ) );
  diffuseColor.rgb = mix( vec3( l ), diffuseColor.rgb, uSaturacion );
  #ifdef USE_AOMAP
    float suciedad = texture2D( aoMap, vAoMapUv ).r;
    diffuseColor.rgb *= mix( 0.4, 1.0, smoothstep( 0.4, 0.95, suciedad ) );
  #endif
}
`;

const EMISIVO = (fundido: boolean) => /* glsl */ `
#include <emissivemap_fragment>
totalEmissiveRadiance *= vLuz.w * uEmisivo${fundido ? ' * vEmiCol' : ''};
totalEmissiveRadiance += ( diffuseColor.rgb * 3.0 + vec3( 0.6, 0.5, 0.4 ) ) * vDestello;
`;

const TINTE = /* glsl */ `
#include <lights_fragment_maps>
irradiance *= vLuz.rgb * uDifuso;
iblIrradiance *= vLuz.rgb * uDifuso;
radiance *= vLuz.rgb * uEspecular;
irradiance += uAmbiente * vLuz.rgb;
`;

const OCLUSION = /* glsl */ `
#ifdef USE_AOMAP
  float ambientOcclusion = pow( texture2D( aoMap, vAoMapUv ).r, uOclusion );
  reflectedLight.indirectDiffuse *= ambientOcclusion;
  float aoDirecta = mix( 1.0, ambientOcclusion, uOclusionDirecta );
  reflectedLight.directDiffuse *= aoDirecta;
  reflectedLight.directSpecular *= aoDirecta * uEspecularDirecto;
  #if defined( USE_ENVMAP ) && defined( STANDARD )
    float dotNV = saturate( dot( geometryNormal, geometryViewDir ) );
    reflectedLight.indirectSpecular *= computeSpecularOcclusion( dotNV, ambientOcclusion, material.roughness );
  #endif
#endif
`;

export function crearUniformes(): UniformesReptador {
  return {
    uEspecular: { value: 1 },
    uDifuso: { value: 1 },
    uAmbiente: { value: new THREE.Color(0, 0, 0) },
    uSaturacion: { value: 0.85 },
    uOclusion: { value: 1.8 },
    uOclusionDirecta: { value: 0.75 },
    uEspecularDirecto: { value: 1 },
    uEmisivo: { value: 1.6 },
  };
}

export interface OpcionesMaterial {
  /** Variante fundida (todas las partes en una malla, matrices por textura): su textura de matrices. */
  matrices?: UniformeMatrices;
  /** Nombre del material (para depurar). */
  nombre?: string;
}

/** Material del reptador (el de siempre). */
export function materialReptador(datos: DatosReptador, tex: TexturasReptador, u: UniformesReptador, op: OpcionesMaterial = {}): THREE.MeshStandardMaterial {
  return materialDron(datos.materiales.reptador.intensidad_emisiva, tex, u, { nombre: op.matrices ? 'reptador_lod' : 'reptador', ...op });
}

/** Material de un dron con su atlas. `intensidad`: la intensidad emisiva del JSON. */
export function materialDron(intensidad: number, tex: TexturasReptador, u: UniformesReptador, op: OpcionesMaterial = {}): THREE.MeshStandardMaterial {
  const m = new THREE.MeshStandardMaterial({
    name: op.nombre ?? 'dron',
    map: tex.color,
    // la pintura amarilla del atlas, bajo la linterna y con AgX (exposición 2), se quemaba hasta el
    // crema: más oscura, el tono sobrevive a la compresión de las luces altas
    color: new THREE.Color(0.34, 0.32, 0.29),
    normalMap: tex.normal,
    aoMap: tex.orm,
    aoMapIntensity: 1,
    roughnessMap: tex.orm,
    metalnessMap: tex.orm,
    roughness: 1,
    metalness: 1,
    emissive: new THREE.Color(1, 1, 1),
    emissiveMap: tex.emisivo,
    emissiveIntensity: intensidad,
    envMapIntensity: 1,
    side: THREE.DoubleSide,
  });
  const lod = !!op.matrices;
  m.onBeforeCompile = (sh) => {
    Object.assign(sh.uniforms, u);
    if (op.matrices) sh.uniforms.uMatrices = op.matrices;
    let v = sh.vertexShader.replace('#include <common>', '#include <common>\n' + PARS_V + (lod ? PARS_V_LOD : ''));
    if (lod) {
      v = v.replace('void main() {', INICIO_LOD)
        .replace('#include <begin_vertex>', '#include <begin_vertex>\nvLuz = aCanal < 0.5 ? aLuz : ( aCanal < 1.5 ? aLuzT : aLuzE );\nvEmiCol = aCanal > 1.5 ? aEmiCol : vec3( 1.0 );\nvDestello = aDestello;');
    } else {
      v = v.replace('#include <begin_vertex>', '#include <begin_vertex>\nvLuz = aLuz;\nvDestello = aDestello;');
    }
    sh.vertexShader = v;
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', '#include <common>\n' + PARS_F + (lod ? 'varying vec3 vEmiCol;\n' : ''))
      .replace('#include <color_fragment>', COLOR)
      .replace('#include <emissivemap_fragment>', EMISIVO(lod))
      .replace('#include <lights_fragment_maps>', TINTE)
      .replace('#include <aomap_fragment>', OCLUSION);
  };
  m.customProgramCacheKey = () => (lod ? 'deriva-dron-fundido-3' : 'deriva-dron-3');
  return m;
}
