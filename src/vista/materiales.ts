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

/** Variante del sombreador estándar (el de calidad alta). */
export interface VarianteNivel {
  /** Corrección de paralaje de las sondas. */
  paralaje: boolean;
  /** La suciedad atenúa los reflejos. */
  sucReflejos: boolean;
  // Interruptores para el diagnóstico (`?diag`): por defecto todo encendido.
  /** Reflejos de las sondas. */
  sondas?: boolean;
  /** Mapa de normales. */
  normales?: boolean;
  /** Textura de suciedad, desgaste y averiada. */
  suciedad?: boolean;
  /** `textureGrad` con el mipmap limitado (sin él, `texture()`: la cadena de los atlas ya va cortada). */
  grad?: boolean;
}

/** Variante del sombreador estándar; en medio y bajo el nivel usa el sombreador barato. */
export function varianteDeCalidad(_nivel: 'alto' | 'medio' | 'bajo' = 'alto'): VarianteNivel {
  return { paralaje: true, sucReflejos: true };
}

/** Lecturas de textura por píxel del sombreador estándar: [típicas (una sonda), peor caso (cuatro)]. */
export function lecturasEstandar(numSondas: number, v: VarianteNivel = varianteDeCalidad()): [number, number] {
  // color, normales, lightmap, suciedad + averiada; cada sonda PMREM son dos lecturas (dos mips)
  const fijas = 2 + (v.normales === false ? 0 : 1) + (v.suciedad === false ? 0 : 1);
  const sondas = v.sondas === false ? 0 : Math.min(Math.max(numSondas, 0), MAX_SONDAS);
  return [fijas + 2 * Math.min(1, sondas), fijas + 2 * sondas];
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
#if defined( USE_MAP ) && SIN_GRAD
  vec4 sampledDiffuseColor = texture2D( map, vMapUv );
  diffuseColor *= sampledDiffuseColor;
#elif defined( USE_MAP )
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
#if defined( USE_LIGHTMAP ) && !SIN_SUCIEDAD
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
#if defined( USE_ENVMAP ) && defined( ENVMAP_TYPE_PMREM ) && defined( RE_IndirectSpecular ) && !SIN_SONDAS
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

const NORMAL_FRAG = '#if SIN_NORMALES\n#elif SIN_GRAD\n' + THREE.ShaderChunk.normal_fragment_maps + '\n#else\n'
  + THREE.ShaderChunk.normal_fragment_maps.replace(
    /texture2D\(\s*normalMap,\s*vNormalMapUv\s*\)/g,
    'textureGrad( normalMap, vNormalMapUv, dxM, dyM )',
  ) + '\n#endif\n';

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
    SIN_SONDAS: v.sondas === false ? 1 : 0,
    SIN_NORMALES: v.normales === false ? 1 : 0,
    SIN_SUCIEDAD: v.suciedad === false ? 1 : 0,
    SIN_GRAD: v.grad === false ? 1 : 0,
  };
  const antes = mat.defines ?? {};
  const cambia = Object.entries(defines).some(([k, x]) => antes[k] !== x);
  mat.defines = { ...antes, ...defines };
  const clave = 'deriva-nivel-3-' + Object.values(defines).join('-');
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

// ───────────────────────── Sombreador barato (calidad media y baja) ─────────────────────────
// ShaderMaterial propio, sin el modelo de luces de three: no hay bucle de luces ni sombras,
// la única luz dinámica es la linterna (analítica, sin galleta ni sombra). Las sondas se eligen en
// CPU por la posición de la cámara (la zona en la que está) y se leen de un cubo con mipmaps (una
// sola lectura trilineal) en vez del atlas PMREM (dos lecturas y mucha aritmética).
//
// Lecturas de textura por píxel:          bajo  medio
//   color (albedo × emisivo)                 1      1
//   normales                                 -      1
//   lightmap                                 1      1
//   suciedad + desgaste + averiada           1      1
//   sondas (cubo con mipmaps)                1      2
//   total                                    4      6
// Ramas por píxel: ninguna (sin `if` ni bucles; las variantes son `#if` de compilación).
// Medio corrige además el paralaje de las dos sondas (solo aritmética); bajo, no.
// Los atlas no sangran porque su cadena de mipmaps se corta en el último nivel seguro
// (`mipsAtlas` en `nivel.ts`): `texture()` normal, sin `textureGrad` ni derivadas para el color.

/** Uniformes compartidos por todos los materiales baratos (los de las sondas cambian por fotograma). */
export interface UniformesBarato {
  uEnvA: { value: THREE.Texture | null };
  uEnvB: { value: THREE.Texture | null };
  /** Mip más alto de los cubos de las sondas. */
  uMipMax: { value: number };
  /** Cubo ambiente de las dos sondas elegidas (+x, +y, +z / -x, -y, -z). */
  uIrrPosA: { value: THREE.Vector3 };
  uIrrNegA: { value: THREE.Vector3 };
  uIrrPosB: { value: THREE.Vector3 };
  uIrrNegB: { value: THREE.Vector3 };
  /** x = techo de la estancia de la sonda, y = altura de la sonda. */
  uAlturaA: { value: THREE.Vector2 };
  uAlturaB: { value: THREE.Vector2 };
  /** Volumen de la estancia de cada sonda (paralaje en medio, peso de la mezcla por vértice). */
  uCajaMinA: { value: THREE.Vector3 };
  uCajaMaxA: { value: THREE.Vector3 };
  uCajaMinB: { value: THREE.Vector3 };
  uCajaMaxB: { value: THREE.Vector3 };
  /** Punto de captura de cada sonda. */
  uSondaPosA: { value: THREE.Vector3 };
  uSondaPosB: { value: THREE.Vector3 };
  /** Linterna: posición, dirección, color × intensidad (0 si está apagada), cosenos del cono y alcance. */
  uLinPos: { value: THREE.Vector3 };
  uLinDir: { value: THREE.Vector3 };
  uLinColor: { value: THREE.Color };
  /** x = coseno del borde, y = 1 / tan(semiángulo), z = alcance. */
  uLinCono: { value: THREE.Vector3 };
  uReflejos: { value: number };
}

export function crearUniformesBarato(): UniformesBarato {
  return {
    uEnvA: { value: null },
    uEnvB: { value: null },
    uMipMax: { value: 7 },
    uIrrPosA: { value: new THREE.Vector3(1, 1, 1) },
    uIrrNegA: { value: new THREE.Vector3(1, 1, 1) },
    uIrrPosB: { value: new THREE.Vector3(1, 1, 1) },
    uIrrNegB: { value: new THREE.Vector3(1, 1, 1) },
    uAlturaA: { value: new THREE.Vector2(3, 1.6) },
    uAlturaB: { value: new THREE.Vector2(3, 1.6) },
    uCajaMinA: { value: new THREE.Vector3(-1e3, -1e3, -1e3) },
    uCajaMaxA: { value: new THREE.Vector3(1e3, 1e3, 1e3) },
    uCajaMinB: { value: new THREE.Vector3(1e3, 1e3, 1e3) },
    uCajaMaxB: { value: new THREE.Vector3(1e3 + 1, 1e3 + 1, 1e3 + 1) },
    uSondaPosA: { value: new THREE.Vector3() },
    uSondaPosB: { value: new THREE.Vector3() },
    uLinPos: { value: new THREE.Vector3() },
    uLinDir: { value: new THREE.Vector3(0, 0, -1) },
    uLinColor: { value: new THREE.Color(0, 0, 0) },
    uLinCono: { value: new THREE.Vector3(0.88, 1.83, 22) },
    uReflejos: { value: 1 },
  };
}

const VERT_BARATO = /* glsl */ `
#include <common>
#include <fog_pars_vertex>
in vec2 uv1;
uniform vec3 uIrrPosA, uIrrNegA;
uniform vec2 uAlturaA;
#if MEDIO
uniform vec3 uIrrPosB, uIrrNegB, uCajaMinA, uCajaMaxA, uCajaMinB, uCajaMaxB;
uniform vec2 uAlturaB;
out float vPesoB;
float distCaja( vec3 p, vec3 bmin, vec3 bmax ) {
  vec3 q = abs( p - ( bmin + bmax ) * 0.5 ) - ( bmax - bmin ) * 0.5;
  return length( max( q, 0.0 ) ) + min( max( q.x, max( q.y, q.z ) ), 0.0 );
}
#endif
out highp vec2 vUv;
out highp vec2 vUv1;
out highp vec3 vPosMundo;
out vec3 vNormal;
out vec3 vTinte;
// x = irradiancia que la sonda habría dado aquí (para normalizar con el lightmap), y = factor de altura
out vec2 vSonda;
float irrCubo( vec3 n, vec3 pos, vec3 neg ) {
  return dot( n * n, mix( neg, pos, step( 0.0, n ) ) );
}
void main() {
  vUv = uv;
  vUv1 = uv1;
  vTinte = color.rgb;
  vec4 pm = modelMatrix * vec4( position, 1.0 );
  vPosMundo = pm.xyz;
  vec3 n = normalize( mat3( modelMatrix ) * normal );
  vNormal = n;
  // Lo que en alto se hace por píxel con cuatro sondas, aquí por vértice con una o dos.
  vec3 pw = pm.xyz + n * 0.25;
  float irr = irrCubo( n, uIrrPosA, uIrrNegA );
  vec2 alt = uAlturaA;
  #if MEDIO
    float w = smoothstep( -0.35, 0.35, distCaja( pw, uCajaMinA, uCajaMaxA ) - distCaja( pw, uCajaMinB, uCajaMaxB ) );
    vPesoB = w;
    irr = mix( irr, irrCubo( n, uIrrPosB, uIrrNegB ), w );
    alt = mix( alt, uAlturaB, w );
  #endif
  vSonda = vec2( irr, clamp( ( alt.x - pm.y ) / max( alt.x - alt.y, 0.1 ), 0.0, 1.0 ) );
  vec4 mvPosition = viewMatrix * pm;
  gl_Position = projectionMatrix * mvPosition;
  #include <fog_vertex>
}
`;

const FRAG_BARATO = /* glsl */ `
// Todo en media precisión salvo las coordenadas (UV en mosaico, posición) y las derivadas.
precision mediump float;
#include <common>
#include <fog_pars_fragment>
uniform sampler2D map, lightMap, uSucAv;
uniform samplerCube uEnvA;
#if MEDIO
uniform sampler2D normalMap;
uniform samplerCube uEnvB;
uniform highp vec3 uCajaMinA, uCajaMaxA, uCajaMinB, uCajaMaxB;
uniform highp vec3 uSondaPosA, uSondaPosB;
in float vPesoB;
// Paralaje por caja (aritmética, sin lecturas): el rayo reflejado se corta con la estancia de la
// sonda y se mira ese punto desde donde se capturó; el lóbulo se ensancha con la distancia, como en alto.
vec4 paralaje( highp vec3 p, vec3 r, highp vec3 bmin, highp vec3 bmax, highp vec3 centro, float rug ) {
  highp vec3 q = clamp( p, bmin + 0.02, bmax - 0.02 );
  highp vec3 f = max( ( bmax - q ) / r, ( bmin - q ) / r );
  highp float t = min( min( f.x, f.y ), f.z );
  highp vec3 d = q + r * t - centro;
  float rp = rug * sqrt( clamp( float( t / max( length( d ), 0.05 ) ), 0.0, 1.5 ) );
  return vec4( d, clamp( rp, 0.0, 1.0 ) );
}
#endif
uniform float uMipMax, uKLm, uKAveriada, uRefNorm, uOclusion, uReflejos;
uniform vec4 uParpadeo;
uniform vec3 uColorAveriada;
// por material
uniform float uRug, uMetal, uPintado;
uniform vec3 uEmisivo;
// linterna
uniform vec3 uLinPos, uLinDir, uLinColor, uLinCono;
in highp vec2 vUv;
in highp vec2 vUv1;
in highp vec3 vPosMundo;
in vec3 vNormal;
in vec3 vTinte;
in vec2 vSonda;

// Respuesta especular integrada (aproximación analítica de Karis para móviles, sin tabla).
vec3 brdfEntorno( vec3 spec, float rug, float NoV ) {
  const vec4 c0 = vec4( -1.0, -0.0275, -0.572, 0.022 );
  const vec4 c1 = vec4( 1.0, 0.0425, 1.04, -0.04 );
  vec4 r = rug * c0 + c1;
  float a004 = min( r.x * r.x, exp2( -9.28 * NoV ) ) * r.x + r.y;
  vec2 ab = vec2( -1.04, 1.04 ) * a004 + r.zw;
  return spec * ab.x + ab.y;
}

void main() {
  vec4 tex = texture( map, vUv );
  vec4 suc = texture( uSucAv, vUv1 );
  vec3 lm = pow( texture( lightMap, vUv1 ).rgb, vec3( 2.2 ) ) * uKLm
    + uColorAveriada * ( pow( suc.b, 2.2 ) * uKAveriada * uParpadeo.w );

  vec3 albedo = tex.rgb * vTinte * suc.r;
  float desgaste = suc.g * 0.6 * uPintado;
  albedo = mix( albedo, vec3( 0.33, 0.33, 0.35 ), desgaste );
  float rug = uRug * ( 1.0 - 0.45 * desgaste );
  float metal = uMetal + ( 1.0 - uMetal ) * desgaste;
  vec3 difuso = albedo * ( 1.0 - metal );
  vec3 spec = mix( vec3( 0.04 ), albedo, metal );

  vec3 N = normalize( vNormal );
  #if MEDIO
    // marco tangente por derivadas (como three), en alta precisión: las derivadas son diminutas
    highp vec3 q0 = dFdx( vPosMundo ), q1 = dFdy( vPosMundo );
    highp vec2 st0 = dFdx( vUv ), st1 = dFdy( vUv );
    highp vec3 q1p = cross( q1, N ), q0p = cross( N, q0 );
    highp vec3 T = q1p * st0.x + q0p * st1.x;
    highp vec3 B = q1p * st0.y + q0p * st1.y;
    highp float det = max( dot( T, T ), dot( B, B ) );
    highp float esc = det == 0.0 ? 0.0 : inversesqrt( det );
    vec3 mapN = texture( normalMap, vUv ).xyz * 2.0 - 1.0;
    N = normalize( mat3( T * esc, B * esc, N ) * mapN );
  #endif
  highp vec3 Vh = cameraPosition - vPosMundo;
  vec3 V = normalize( Vh );
  float NoV = clamp( dot( N, V ), 1e-3, 1.0 );

  // Reflejo: una lectura trilineal del cubo de la sonda (dos en medio, mezcladas por vértice).
  vec3 r = reflect( -V, N );
  r = normalize( mix( r, N, pow4( rug ) ) );
  #if MEDIO
    vec4 pa = paralaje( vPosMundo, r, uCajaMinA, uCajaMaxA, uSondaPosA, rug );
    vec4 pb = paralaje( vPosMundo, r, uCajaMinB, uCajaMaxB, uSondaPosB, rug );
    vec3 refl = mix(
      textureLod( uEnvA, pa.xyz, clamp( uMipMax + 0.35 + 2.0 * log2( max( pa.w, 0.05 ) ), 0.0, uMipMax ) ).rgb,
      textureLod( uEnvB, pb.xyz, clamp( uMipMax + 0.35 + 2.0 * log2( max( pb.w, 0.05 ) ), 0.0, uMipMax ) ).rgb,
      vPesoB );
  #else
    float lod = clamp( uMipMax + 0.35 + 2.0 * log2( max( rug, 0.05 ) ), 0.0, uMipMax );
    vec3 refl = textureLod( uEnvA, r, lod ).rgb;
  #endif
  // Oclusión especular con el lightmap (como en alto, con la irradiancia esperada por vértice).
  float irrLM = dot( lm, vec3( 0.2126, 0.7152, 0.0722 ) );
  float occ = clamp( PI * irrLM / max( vSonda.x * uRefNorm, 1e-3 ), 0.0, 1.0 ) * vSonda.y * mix( 1.0, suc.r, 0.75 );
  occ = mix( 1.0, occ, uOclusion );

  vec3 col = difuso * lm + refl * brdfEntorno( spec, rug, NoV ) * ( occ * uReflejos );

  // Linterna: foco analítico (perfil de la galleta y caída de three, sin sombra), Lambert + Blinn-Phong.
  highp vec3 Ld = uLinPos - vPosMundo;
  highp float d2 = dot( Ld, Ld );
  vec3 L = Ld * inversesqrt( max( d2, 1e-4 ) );
  float cosT = dot( -L, uLinDir );
  float rr = sqrt( max( 1.0 - cosT * cosT, 0.0 ) ) / max( cosT, 1e-2 ) * uLinCono.y;
  float galleta = 0.7 * exp( -rr * rr * 11.1 ) + 0.3 * pow( 1.0 - smoothstep( 0.15, 1.0, rr ), 1.5 );
  float dRel = sqrt( d2 ) / uLinCono.z;
  float caida = pow2( clamp( 1.0 - pow4( dRel ), 0.0, 1.0 ) ) / max( float( d2 ), 0.01 );
  float NoL = max( dot( N, L ), 0.0 );
  vec3 E = uLinColor * ( NoL * smoothstep( uLinCono.x, 1.0, cosT ) * galleta * caida );
  vec3 H = normalize( L + V );
  float a = max( rug * rug, 0.03 );
  float n = 2.0 / ( a * a ) - 2.0;
  float blinn = ( n + 8.0 ) * ( 1.0 / ( 8.0 * PI ) ) * pow( max( dot( N, H ), 0.0 ), n );
  col += E * ( difuso * RECIPROCAL_PI + spec * blinn );

  // emisivo (luminarias, pantallas) con el parpadeo de la averiada
  col += uEmisivo * tex.rgb * mix( uParpadeo.w, 1.0, smoothstep( 0.4, 0.55, distance( vPosMundo, uParpadeo.xyz ) ) );

  gl_FragColor = vec4( col, 1.0 );
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
  #include <fog_fragment>
}
`;

/** Uniformes propios de cada material barato. */
export interface UniformesMaterialBarato {
  map: { value: THREE.Texture | null };
  normalMap: { value: THREE.Texture | null };
  lightMap: { value: THREE.Texture | null };
  uRug: { value: number };
  uMetal: { value: number };
  uPintado: { value: number };
  /** Emisivo × intensidad (la del piloto de emergencia pulsa con la baliza). */
  uEmisivo: { value: THREE.Color };
}

/** Lecturas de textura por píxel del sombreador barato. */
export function lecturasBarato(medio: boolean): number {
  return medio ? 6 : 4;
}

/**
 * Material barato equivalente a `std` (mismas texturas y parámetros). `medio`: con mapa de normales
 * y dos sondas. Todos los baratos de una variante comparten programa.
 */
export function crearMaterialBarato(
  std: THREE.MeshStandardMaterial,
  propios: UniformesMaterial,
  u: UniformesNivel,
  b: UniformesBarato,
  medio: boolean,
): THREE.ShaderMaterial {
  const mat: UniformesMaterialBarato = {
    map: { value: std.map },
    normalMap: { value: std.normalMap },
    lightMap: { value: std.lightMap },
    uRug: { value: std.roughness },
    uMetal: { value: std.metalness },
    uPintado: propios.uPintado,
    uEmisivo: { value: std.emissive.clone().multiplyScalar(std.emissiveIntensity) },
  };
  const sh = new THREE.ShaderMaterial({
    name: std.name + (medio ? '_medio' : '_bajo'),
    defines: { MEDIO: medio ? 1 : 0 },
    uniforms: {
      ...THREE.UniformsUtils.clone(THREE.UniformsLib.fog),
      ...mat,
      uSucAv: u.uSucAv, uKLm: u.uKLm, uKAveriada: u.uKAveriada, uColorAveriada: u.uColorAveriada,
      uParpadeo: u.uParpadeo, uRefNorm: u.uRefNorm, uOclusion: u.uOclusion,
      ...b,
    },
    vertexShader: VERT_BARATO,
    fragmentShader: FRAG_BARATO,
    vertexColors: true,
    fog: true,
  });
  return sh;
}
