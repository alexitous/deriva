// Materiales del nivel: MeshStandardMaterial con parches de shader. Todos los materiales del
// nivel comparten un único programa por variante de calidad (lo que cambia entre ellos son
// texturas y uniformes, nunca defines), y en él:
// - albedo = textura × COLOR_0 (tinte por pieza) × suciedad R; el desgaste (G) acerca la
//   pintura al metal gris, sube el metal y baja la rugosidad (solo en materiales pintados),
// - lightmap decodificado exactamente (`k · v^2.2`, irradiancia difusa sin albedo) más la
//   luz de la luminaria averiada (su propio lightmap × `kAveriada` × el parpadeo actual),
// - reflejos de hasta cuatro sondas con corrección de paralaje por caja y mezcla suave
//   por distancia (solo se leen las sondas con peso), con oclusión especular,
// - atlas (paneles, rótulos, pantallas) con el nivel de mipmap limitado para no sangrar entre celdas.
import * as THREE from 'three';
import type { DatosNivel, LuzNivel, MaterialNivel } from '../nivel/tipos';
import { nivelLuz } from './luces';
import type { Sonda } from './sondas';

export const MAX_LUCES_NIVEL = 8;
export const MAX_SONDAS = 4;

/** Materiales pintados: el desgaste deja asomar el metal (igual que en `tools/nivel/generar.py`). */
export const PINTADOS = new Set(['pared_panel', 'pared_baja', 'puerta', 'aviso', 'tuberia', 'techo', 'plastico', 'rotulos']);
/** Materiales en atlas: UV dentro de celdas, sin repetir. */
export const ATLAS = new Set(['pared_panel', 'pared_baja', 'rotulos', 'pantalla']);
/** Margen de cada celda del atlas en UV (`celda()` de `tools/nivel/geo.py`). */
export const MARGEN_ATLAS = 0.004;

/**
 * Nivel de mipmap más alto que no sangra entre celdas: el filtrado bilineal del nivel L alcanza
 * medio téxel de ese nivel (2^L / 2 píxeles de la imagen original) más allá de la UV; debe quedar
 * dentro del margen.
 */
export function lodMaximoAtlas(tamano: number, margenUV = MARGEN_ATLAS): number {
  return Math.max(0, Math.log2(2 * margenUV * tamano));
}

/** Variante del sombreador según la calidad. */
export interface VarianteNivel {
  /** Corrección de paralaje de las sondas. */
  paralaje: boolean;
  /** La suciedad atenúa los reflejos. */
  sucReflejos: boolean;
}

export function varianteDeCalidad(nivel: 'alto' | 'medio' | 'bajo'): VarianteNivel {
  return nivel === 'bajo' ? { paralaje: false, sucReflejos: false } : { paralaje: true, sucReflejos: true };
}

/** Uniformes compartidos por todos los materiales del nivel (se actualizan una vez por fotograma). */
export interface UniformesNivel {
  /** Luces del nivel para la atmósfera: xyz posición, w nivel relativo. */
  uLuces: { value: THREE.Vector4[] };
  /** xyz posición de la luminaria averiada, w su parpadeo actual (0-1). */
  uParpadeo: { value: THREE.Vector4 };
  uNivelParpadeo: { value: number };
  /** R = multiplicador del albedo, G = desgaste, B = lightmap de la averiada (codificado v^(1/2,2)). */
  uSucAv: { value: THREE.Texture | null };
  uKLm: { value: number };
  uKAveriada: { value: number };
  /** Color de la luz de la averiada (lineal, máximo 1). */
  uColorAveriada: { value: THREE.Color };
  uSondaPos: { value: THREE.Vector3[] };
  uCajaMin: { value: THREE.Vector3[] };
  uCajaMax: { value: THREE.Vector3[] };
  /** Cubo ambiente de cada sonda: irradiancia hacia +x, +y, +z y hacia -x, -y, -z. */
  uIrrPos: { value: THREE.Vector3[] };
  uIrrNeg: { value: THREE.Vector3[] };
  uEnv1: { value: THREE.Texture | null };
  uEnv2: { value: THREE.Texture | null };
  uEnv3: { value: THREE.Texture | null };
  /** Metros de distancia en los que se funden dos sondas. */
  uAnchoMezcla: { value: number };
  /** Fuerza de la oclusión especular (0 = la sonda tal cual). */
  uOclusion: { value: number };
  /** Fracción de la irradiancia de la sonda por debajo de la cual se atenúan los reflejos. */
  uRefNorm: { value: number };
}

export function crearUniformes(
  datos: DatosNivel,
  sondas: Sonda[],
  indiceParpadeo: number,
  sucAv: THREE.Texture | null,
): UniformesNivel {
  const luces = Array.from({ length: MAX_LUCES_NIVEL }, () => new THREE.Vector4(0, -100, 0, 0));
  datos.luces.slice(0, MAX_LUCES_NIVEL).forEach((l, i) => {
    luces[i].set(l.pos[0], l.pos[1], l.pos[2], nivelLuz(l, datos.luces));
  });
  const lp: LuzNivel | undefined = datos.luces[indiceParpadeo];
  const v3 = (v?: readonly number[]) => new THREE.Vector3(...((v ?? [0, -100, 0]) as [number, number, number]));
  const relleno = (f: (s: Sonda) => readonly number[]) =>
    Array.from({ length: MAX_SONDAS }, (_, i) => (sondas[i] ? v3(f(sondas[i])) : new THREE.Vector3(0, -1000, 0)));
  const cl = lp ? lp.color : [1, 1, 1];
  const mx = Math.max(...cl) || 1;
  return {
    uLuces: { value: luces },
    uParpadeo: { value: new THREE.Vector4(lp?.pos[0] ?? 0, lp?.pos[1] ?? -100, lp?.pos[2] ?? 0, 1) },
    uNivelParpadeo: { value: lp ? luces[indiceParpadeo].w : 0 },
    uSucAv: { value: sucAv },
    uKLm: { value: datos.lightmap?.k ?? 1 },
    uKAveriada: { value: datos.lightmap?.averiada ? datos.lightmap.kAveriada ?? 1 : 0 },
    uColorAveriada: { value: new THREE.Color(cl[0] / mx, cl[1] / mx, cl[2] / mx) },
    uSondaPos: { value: relleno((s) => s.pos) },
    uCajaMin: { value: relleno((s) => s.paralaje.min) },
    uCajaMax: { value: relleno((s) => s.paralaje.max) },
    uIrrPos: { value: Array.from({ length: MAX_SONDAS }, (_, i) => { const c = sondas[i]?.cubo ?? [1, 1, 1, 1, 1, 1]; return new THREE.Vector3(c[0], c[2], c[4]); }) },
    uIrrNeg: { value: Array.from({ length: MAX_SONDAS }, (_, i) => { const c = sondas[i]?.cubo ?? [1, 1, 1, 1, 1, 1]; return new THREE.Vector3(c[1], c[3], c[5]); }) },
    uEnv1: { value: sondas[1]?.mapa ?? null },
    uEnv2: { value: sondas[2]?.mapa ?? null },
    uEnv3: { value: sondas[3]?.mapa ?? null },
    uAnchoMezcla: { value: 2.0 },
    uOclusion: { value: 1 },
    uRefNorm: { value: 0.35 },
  };
}

const PARS_FRAG = /* glsl */ `
varying vec3 vPosMundo;
uniform vec4 uParpadeo;
uniform float uOclusion, uRefNorm;
uniform sampler2D uSucAv;
uniform float uKLm, uKAveriada;
uniform vec3 uColorAveriada;
// por material
uniform float uPintado, uLodMax;

#if defined( USE_ENVMAP ) && defined( ENVMAP_TYPE_PMREM )
uniform vec3 uSondaPos[ ${MAX_SONDAS} ];
uniform vec3 uCajaMin[ ${MAX_SONDAS} ];
uniform vec3 uCajaMax[ ${MAX_SONDAS} ];
uniform vec3 uIrrPos[ ${MAX_SONDAS} ];
uniform vec3 uIrrNeg[ ${MAX_SONDAS} ];
uniform float uAnchoMezcla;
// irradiancia (luminancia) que la sonda i habría dado a una superficie con normal n (mundo)
float irrSonda( vec3 n, int i ) {
  vec3 n2 = n * n;
  vec3 e = mix( uIrrNeg[ i ], uIrrPos[ i ], step( 0.0, n ) );
  return dot( n2, e );
}
#if SONDAS > 1
uniform samplerCube uEnv1;
#endif
#if SONDAS > 2
uniform samplerCube uEnv2;
#endif
#if SONDAS > 3
uniform samplerCube uEnv3;
#endif
float distCaja( vec3 p, vec3 bmin, vec3 bmax ) {
  vec3 q = abs( p - ( bmin + bmax ) * 0.5 ) - ( bmax - bmin ) * 0.5;
  return length( max( q, 0.0 ) ) + min( max( q.x, max( q.y, q.z ) ), 0.0 );
}
// Lectura de la sonda i. Con paralaje, el rayo reflejado se corta con la caja de su estancia y
// se mira ese punto desde donde se capturó la sonda; el lóbulo se estrecha o ensancha según la
// distancia de la superficie al punto de corte frente a la de la sonda (rugosidad por distancia):
// así una superficie pegada al techo no se lleva entera la luminaria que la sonda ve de frente.
vec3 leerSonda( samplerCube mapa, vec3 p, vec3 r, float rugosidad, int i ) {
  #if PARALAJE
    vec3 bmin = uCajaMin[ i ], bmax = uCajaMax[ i ];
    vec3 q = clamp( p, bmin + 0.02, bmax - 0.02 );
    vec3 f = max( ( bmax - q ) / r, ( bmin - q ) / r );
    float t = min( min( f.x, f.y ), f.z );
    vec3 d = q + r * t - uSondaPos[ i ];
    float rug = rugosidad * sqrt( clamp( t / max( length( d ), 0.05 ), 0.0, 1.5 ) );
    return textureLod( mapa, envMapRotation * d, roughnessToMip( clamp( rug, 0.0, 1.0 ) ) ).rgb;
  #else
    return textureLod( mapa, envMapRotation * r, roughnessToMip( rugosidad ) ).rgb;
  #endif
}
// Peso de cada sonda: distancia a su punto de captura, muy penalizada fuera de su estancia;
// se funden las que quedan a menos de uAnchoMezcla de la mejor (casi nunca más de dos).
vec4 pesosSondas( vec3 p ) {
  vec4 s = vec4( 1e4 );
  for ( int i = 0; i < SONDAS; i ++ ) s[ i ] = distance( p, uSondaPos[ i ] ) + 8.0 * max( distCaja( p, uCajaMin[ i ], uCajaMax[ i ] ), 0.0 );
  float m = min( min( s.x, s.y ), min( s.z, s.w ) );
  vec4 w = clamp( 1.0 - ( s - m ) / uAnchoMezcla, 0.0, 1.0 );
  return w / dot( w, vec4( 1.0 ) );
}
vec3 radianciaSondas( const in vec3 viewDir, const in vec3 normal, const in vec3 nGeo, const in float roughness, out float irrEsperada, out float altura ) {
  vec3 r = reflect( - viewDir, normal );
  r = normalize( mix( r, normal, pow4( roughness ) ) );
  r = transformDirectionByInverseViewMatrix( r, viewMatrix );
  // el punto para elegir sonda se adelanta 25 cm hacia la estancia a la que mira la superficie
  vec3 nw = transformDirectionByInverseViewMatrix( nGeo, viewMatrix );
  vec3 pw = vPosMundo + nw * 0.25;
  vec4 w = pesosSondas( pw );
  irrEsperada = 0.0;
  float techo = 0.0, ySonda = 0.0;
  for ( int i = 0; i < SONDAS; i ++ ) {
    irrEsperada += w[ i ] * irrSonda( nw, i );
    techo += w[ i ] * uCajaMax[ i ].y;
    ySonda += w[ i ] * uSondaPos[ i ].y;
  }
  // Por encima de la sonda los reflejos se apagan hasta anularse en el techo de su estancia: desde
  // ahí arriba las luminarias (que emiten hacia abajo) se ven de canto o no se ven, y la sonda las
  // ve de frente. Es lo que muestran los renders de Blender (techos y vigas oscuros).
  altura = clamp( ( techo - vPosMundo.y ) / max( techo - ySonda, 0.1 ), 0.0, 1.0 );
  vec3 c = vec3( 0.0 );
  if ( w.x > 0.0 ) c += w.x * leerSonda( envMap, vPosMundo, r, roughness, 0 );
  #if SONDAS > 1
    if ( w.y > 0.0 ) c += w.y * leerSonda( uEnv1, vPosMundo, r, roughness, 1 );
  #endif
  #if SONDAS > 2
    if ( w.z > 0.0 ) c += w.z * leerSonda( uEnv2, vPosMundo, r, roughness, 2 );
  #endif
  #if SONDAS > 3
    if ( w.w > 0.0 ) c += w.w * leerSonda( uEnv3, vPosMundo, r, roughness, 3 );
  #endif
  return c * envMapIntensity;
}
#endif
`;

// Color con el nivel de mipmap limitado (atlas: uLodMax bajo; en mosaico no limita nada).
// Los gradientes se reutilizan para el mapa de normales, que va en la misma UV.
const MAP_FRAG = /* glsl */ `
#ifdef USE_MAP
  vec2 dxM = dFdx( vMapUv ), dyM = dFdy( vMapUv );
  vec2 tamM = vec2( textureSize( map, 0 ) );
  float lodM = 0.5 * log2( max( max( dot( dxM * tamM, dxM * tamM ), dot( dyM * tamM, dyM * tamM ) ), 1e-12 ) );
  float escM = exp2( min( 0.0, uLodMax - lodM ) );
  dxM *= escM; dyM *= escM;
  vec4 sampledDiffuseColor = textureGrad( map, vMapUv, dxM, dyM );
  diffuseColor *= sampledDiffuseColor;
#endif
`;

const COLOR_FRAG = /* glsl */ `
#include <color_fragment>
#ifdef USE_LIGHTMAP
  vec4 sucAv = texture2D( uSucAv, vLightMapUv );
#else
  vec4 sucAv = vec4( 1.0, 0.0, 0.0, 1.0 );
#endif
diffuseColor.rgb *= sucAv.r;
// desgaste: la pintura gastada deja ver metal gris (mezcla 0,6 · G, como en los renders de Blender)
float desgaste = sucAv.g * 0.6 * uPintado;
diffuseColor.rgb = mix( diffuseColor.rgb, vec3( 0.33, 0.33, 0.35 ), desgaste );
`;

const RUGOSIDAD_FRAG = /* glsl */ `
#include <roughnessmap_fragment>
roughnessFactor *= 1.0 - 0.45 * desgaste;
`;

const METAL_FRAG = /* glsl */ `
#include <metalnessmap_fragment>
metalnessFactor += ( 1.0 - metalnessFactor ) * desgaste;
`;

const MAPS_FRAG = /* glsl */ `
float irrLM = -1.0;
#if defined( RE_IndirectDiffuse ) && defined( USE_LIGHTMAP )
  // radiancia de una superficie blanca: k · v^2.2 (+ la averiada con su parpadeo); three divide por π
  vec3 lmLin = pow( texture2D( lightMap, vLightMapUv ).rgb, vec3( 2.2 ) ) * uKLm
    + uColorAveriada * ( pow( sucAv.b, 2.2 ) * uKAveriada * uParpadeo.w );
  irrLM = dot( lmLin, vec3( 0.2126, 0.7152, 0.0722 ) );
  irradiance += lmLin * lightMapIntensity;
#endif
#if defined( USE_ENVMAP ) && defined( ENVMAP_TYPE_PMREM ) && defined( RE_IndirectSpecular )
  float irrEsperada, altura;
  vec3 refl = radianciaSondas( geometryViewDir, geometryNormal, nonPerturbedNormal, material.roughness, irrEsperada, altura );
  // Normalización con el lightmap: la sonda se capturó en el centro de la estancia; donde la
  // superficie recibe menos luz que ese punto (rincones, bajo los muebles, junto a las paredes, el
  // foso) los reflejos bajan en la misma proporción. Así tampoco reaparecen en el suelo objetos
  // del centro de la sala que el paralaje proyecta sobre las paredes. La sonda está más cerca de
  // las luminarias que casi cualquier superficie: solo se atenúa por debajo de uRefNorm de su luz.
  float occ = irrLM < 0.0 ? 1.0 : clamp( PI * irrLM / max( irrEsperada * uRefNorm, 1e-3 ), 0.0, 1.0 );
  occ *= altura;
  #if SUC_REFLEJOS
    occ *= mix( 1.0, sucAv.r, 0.75 );
  #endif
  radiance += refl * mix( 1.0, occ, uOclusion );
#endif
`;

const EMISIVO_FRAG = /* glsl */ `
#ifdef USE_MAP
  totalEmissiveRadiance *= sampledDiffuseColor.rgb;
#endif
totalEmissiveRadiance *= mix( uParpadeo.w, 1.0, smoothstep( 0.4, 0.55, distance( vPosMundo, uParpadeo.xyz ) ) );
`;

const NORMAL_FRAG = THREE.ShaderChunk.normal_fragment_maps.replace(
  /texture2D\(\s*normalMap,\s*vNormalMapUv\s*\)/g,
  'textureGrad( normalMap, vNormalMapUv, dxM, dyM )',
);

/** Uniformes propios de cada material. */
export interface UniformesMaterial {
  uPintado: { value: number };
  uLodMax: { value: number };
}

function reemplazar(fuente: string, buscar: string, poner: string): string {
  if (!fuente.includes(buscar)) throw new Error(`Parche del nivel: no se encuentra ${buscar}`);
  return fuente.replace(buscar, poner);
}

/** Aplica los parches del nivel a un material estándar. */
export function parchear(
  mat: THREE.MeshStandardMaterial,
  u: UniformesNivel,
  propios: UniformesMaterial,
  numSondas: number,
  variante: VarianteNivel,
): void {
  fijarVariante(mat, numSondas, variante);
  mat.onBeforeCompile = (sh) => {
    Object.assign(sh.uniforms, u, propios);
    sh.vertexShader = reemplazar(sh.vertexShader, '#include <common>', '#include <common>\nvarying vec3 vPosMundo;');
    sh.vertexShader = reemplazar(sh.vertexShader, '#include <project_vertex>',
      '#include <project_vertex>\nvPosMundo = ( modelMatrix * vec4( transformed, 1.0 ) ).xyz;');
    let f = sh.fragmentShader;
    f = reemplazar(f, '#include <lights_physical_pars_fragment>', '#include <lights_physical_pars_fragment>\n' + PARS_FRAG);
    f = reemplazar(f, '#include <map_fragment>', MAP_FRAG);
    f = reemplazar(f, '#include <color_fragment>', COLOR_FRAG);
    f = reemplazar(f, '#include <roughnessmap_fragment>', RUGOSIDAD_FRAG);
    f = reemplazar(f, '#include <metalnessmap_fragment>', METAL_FRAG);
    f = reemplazar(f, '#include <normal_fragment_maps>', NORMAL_FRAG);
    f = reemplazar(f, '#include <emissivemap_fragment>', EMISIVO_FRAG);
    f = reemplazar(f, '#include <lights_fragment_maps>', MAPS_FRAG);
    sh.fragmentShader = f;
  };
}

/** Cambia la variante (recompila una vez el programa compartido). */
export function fijarVariante(mat: THREE.MeshStandardMaterial, numSondas: number, v: VarianteNivel): void {
  const defines = {
    SONDAS: Math.max(1, Math.min(numSondas, MAX_SONDAS)),
    PARALAJE: v.paralaje ? 1 : 0,
    SUC_REFLEJOS: v.sucReflejos ? 1 : 0,
  };
  const antes = mat.defines ?? {};
  const cambia = Object.entries(defines).some(([k, x]) => antes[k] !== x);
  mat.defines = { ...antes, ...defines };
  const clave = `deriva-nivel-2-${defines.SONDAS}-${defines.PARALAJE}-${defines.SUC_REFLEJOS}`;
  mat.customProgramCacheKey = () => clave;
  if (cambia) mat.needsUpdate = true;
}

export interface Texturas {
  cargar(ruta: string, srgb: boolean, atlas: boolean): THREE.Texture;
}

/** Construye un material a partir de su entrada en `estacion.json`. */
export function crearMaterial(
  nombre: string,
  m: MaterialNivel,
  tex: Texturas,
  lightmap: THREE.Texture | null,
  envMap: THREE.Texture | null,
): { mat: THREE.MeshStandardMaterial; propios: UniformesMaterial } {
  const atlas = ATLAS.has(nombre);
  const color = tex.cargar(m.color, true, atlas);
  const mat = new THREE.MeshStandardMaterial({
    name: nombre,
    map: color,
    normalMap: tex.cargar(m.normal, false, atlas),
    roughness: m.rugosidad,
    metalness: m.metal,
    // el emisivo multiplica el color de la textura en el parche (sin emissiveMap: un solo programa)
    emissive: new THREE.Color(m.emisivo[0], m.emisivo[1], m.emisivo[2]),
    vertexColors: true,
    lightMap: lightmap,
    // el parche decodifica k · v^2.2; three divide la irradiancia por π (BRDF de Lambert)
    lightMapIntensity: Math.PI,
    envMap,
    envMapIntensity: 1,
  });
  const propios: UniformesMaterial = {
    uPintado: { value: PINTADOS.has(nombre) ? 1 : 0 },
    uLodMax: { value: atlas ? lodMaximoAtlas(1024) : 20 },
  };
  return { mat, propios };
}
