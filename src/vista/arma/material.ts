// Materiales del fusil: PBR con el atlas (color, normales, ORM, emisivo) y parches de shader que lo
// iluminan como al nivel, con la luz del sitio en el que está el jugador (ver `arma.ts`):
// - difusa: el cubo ambiente (`uCubo`, irradiancia RGB por eje del mundo; ver `ambiente.ts`), que
//   entra por el camino de la luz de entorno de three (conserva la energía entre difusa y especular);
// - especular: las mismas sondas que el nivel (HDR en calidad alta), con su corrección de paralaje
//   por caja y su normalización con la luz local (`uRefNorm`, la del nivel); hasta dos sondas fundidas;
//   sin sondas (calidad baja), el propio cubo ambiente hace de entorno;
// - una radiancia mínima del entorno (`uRadMin`, ver `RADIANCIA_MINIMA` en `arma.ts`) para que la
//   silueta se lea en la oscuridad total: el Fresnel la convierte en un filo en los bordes;
// - el emisivo pulsa en cada disparo (`uPulso`) y el contador de munición se pinta con un lienzo;
// - el destello del fogonazo, una luz puntual analítica que solo ve el arma (`uFogonazo*`).
// Sin exposición propia: el arma se dibuja en el mismo búfer lineal que la escena y pasa por la misma
// exposición y el mismo tone mapping.
import * as THREE from 'three';
import type { DatosFusil, TexturasFusil } from './datos';

export interface UniformesArma {
  /** Multiplica el emisivo (1 = el del atlas). */
  uPulso: { value: number };
  uContador: { value: THREE.Texture | null };
  /** u izquierda, u derecha, v abajo, v arriba de la pantalla en UV0. */
  uRect: { value: THREE.Vector4 };
  /** Radiancia del contador (con el parpadeo de poca munición ya aplicado). */
  uBrilloContador: { value: number };
  /** Fuerza de los reflejos de la sonda (1 = la radiancia de la sonda tal cual, como en el nivel). */
  uEspecular: { value: number };
  /** Cubo ambiente: irradiancia RGB hacia +x, −x, +y, −y, +z, −z (mundo). */
  uCubo: { value: THREE.Vector3[] };
  /** Irradiancia (luminancia) de la sonda por eje: hacia +x, +y, +z y hacia −x, −y, −z. */
  uIrrSondaPos: { value: THREE.Vector3 };
  uIrrSondaNeg: { value: THREE.Vector3 };
  /** Fracción de la irradiancia de la sonda por debajo de la cual se atenúan los reflejos (la del nivel). */
  uRefNorm: { value: number };
  /** Radiancia mínima del entorno (ilumina la silueta en la oscuridad total). */
  uRadMin: { value: THREE.Color };
  /** Ojos del jugador en el mundo (la escena del arma está centrada en ellos, con los ejes del mundo). */
  uOjo: { value: THREE.Vector3 };
  /** Las dos sondas que se funden: punto de captura y caja de paralaje; peso de la segunda. */
  uSondaPos: { value: THREE.Vector3[] };
  uCajaMin: { value: THREE.Vector3[] };
  uCajaMax: { value: THREE.Vector3[] };
  uEnvB: { value: THREE.Texture | null };
  uPesoB: { value: number };
  /** Fogonazo: posición (cámara del arma) e intensidad RGB (candelas; 0 apagado). */
  uFogonazoPos: { value: THREE.Vector3 };
  uFogonazo: { value: THREE.Color };
  /** Fracción indirecta (rebotes) del cubo ambiente: sin sondas, el entorno de los reflejos. */
  uFraccionIndirecta: { value: number };
  /** Fracción de la suciedad de huecos del atlas que se deja en el metal (ver `SUCIEDAD_METAL` en `arma.ts`). */
  uSuciedadMetal: { value: number };
}

export function crearUniformes(datos: DatosFusil): UniformesArma {
  const uv = datos.pantalla.uv;
  const v3 = () => new THREE.Vector3();
  return {
    uPulso: { value: 1 },
    uContador: { value: null },
    uRect: { value: new THREE.Vector4(uv.abajo_izq[0], uv.abajo_der[0], uv.abajo_izq[1], uv.arriba_izq[1]) },
    uBrilloContador: { value: 1 },
    uEspecular: { value: 1 },
    uCubo: { value: Array.from({ length: 6 }, () => new THREE.Vector3(0.5, 0.5, 0.5)) },
    uIrrSondaPos: { value: new THREE.Vector3(1, 1, 1) },
    uIrrSondaNeg: { value: new THREE.Vector3(1, 1, 1) },
    uRefNorm: { value: 0.35 },
    uRadMin: { value: new THREE.Color(0, 0, 0) },
    uOjo: { value: v3() },
    uSondaPos: { value: [v3(), v3()] },
    uCajaMin: { value: [new THREE.Vector3(-1e3, -1e3, -1e3), new THREE.Vector3(-1e3, -1e3, -1e3)] },
    uCajaMax: { value: [new THREE.Vector3(1e3, 1e3, 1e3), new THREE.Vector3(1e3, 1e3, 1e3)] },
    uEnvB: { value: null },
    uPesoB: { value: 0 },
    uFogonazoPos: { value: v3() },
    uFogonazo: { value: new THREE.Color(0, 0, 0) },
    uSuciedadMetal: { value: 1 },
    uFraccionIndirecta: { value: 1 },
  };
}

const PARS_V = /* glsl */ `
varying vec3 vPosArma;
`;

const POS_V = /* glsl */ `
#include <project_vertex>
vPosArma = ( modelMatrix * vec4( transformed, 1.0 ) ).xyz;
`;

const PARS = /* glsl */ `
varying vec3 vPosArma;
uniform float uPulso;
uniform float uEspecular;
uniform vec3 uCubo[ 6 ];
uniform vec3 uIrrSondaPos, uIrrSondaNeg;
uniform float uRefNorm;
uniform vec3 uRadMin;
uniform vec3 uOjo;
uniform vec3 uSondaPos[ 2 ];
uniform vec3 uCajaMin[ 2 ];
uniform vec3 uCajaMax[ 2 ];
uniform samplerCube uEnvB;
uniform float uPesoB;
uniform vec3 uFogonazoPos, uFogonazo;
uniform float uSuciedadMetal;
uniform float uFraccionIndirecta;
#ifdef CONTADOR
uniform sampler2D uContador;
uniform vec4 uRect;
uniform float uBrilloContador;
#endif
// irradiancia RGB del cubo ambiente para la normal n (mundo)
vec3 irrCubo( vec3 n ) {
  vec3 n2 = n * n;
  return n2.x * ( n.x >= 0.0 ? uCubo[ 0 ] : uCubo[ 1 ] )
       + n2.y * ( n.y >= 0.0 ? uCubo[ 2 ] : uCubo[ 3 ] )
       + n2.z * ( n.z >= 0.0 ? uCubo[ 4 ] : uCubo[ 5 ] );
}
// irradiancia (luminancia) que la sonda habría dado a una superficie con normal n (mundo)
float irrSondaArma( vec3 n ) {
  return dot( n * n, mix( uIrrSondaNeg, uIrrSondaPos, step( 0.0, n ) ) );
}
`;

// Lectura de la sonda con corrección de paralaje, la misma que la del nivel (`materiales.ts`).
const PARS_SONDA = /* glsl */ `
#if defined( USE_ENVMAP ) && defined( ENVMAP_TYPE_PMREM )
vec3 leerSondaArma( samplerCube mapa, vec3 p, vec3 r, float rugosidad, int i ) {
  vec3 bmin = uCajaMin[ i ], bmax = uCajaMax[ i ];
  vec3 q = clamp( p, bmin + 0.02, bmax - 0.02 );
  vec3 f = max( ( bmax - q ) / r, ( bmin - q ) / r );
  float t = min( min( f.x, f.y ), f.z );
  vec3 d = q + r * t - uSondaPos[ i ];
  float rug = rugosidad * sqrt( clamp( t / max( length( d ), 0.05 ), 0.0, 1.5 ) );
  return textureLod( mapa, envMapRotation * d, roughnessToMip( clamp( rug, 0.0, 1.0 ) ) ).rgb;
}
#endif
`;

// Suciedad de huecos del horneado en el metal (`tools/armas/sombreado.py`: metal = mezcla(d, 1, 0,35),
// rugosidad = mezcla(d, r, 0,88)). En las zonas metálicas d se deduce del metal (entre 0,45 y 1) y se
// rehace con d · uSuciedadMetal: el resto vuelve a la rugosidad y al metal de diseño.
const METAL = /* glsl */ `
#include <metalnessmap_fragment>
{
  float dSuc = metalnessFactor > 0.4 ? clamp( ( 1.0 - metalnessFactor ) / 0.65, 0.0, 0.85 ) : 0.0;
  float rugLimpia = clamp( ( roughnessFactor - 0.88 * dSuc ) / ( 1.0 - dSuc ), 0.15, 1.0 );
  float dNueva = dSuc * uSuciedadMetal;
  roughnessFactor = mix( roughnessFactor, mix( rugLimpia, 0.88, dNueva ), step( 0.001, dSuc ) );
  metalnessFactor = mix( metalnessFactor, 1.0 - 0.65 * dNueva, step( 0.001, dSuc ) );
}
`;

const EMISIVO = /* glsl */ `
#include <emissivemap_fragment>
totalEmissiveRadiance *= uPulso;
#if defined( CONTADOR ) && defined( USE_EMISSIVEMAP )
{
  vec2 st = vec2( ( vEmissiveMapUv.x - uRect.x ) / ( uRect.y - uRect.x ), ( vEmissiveMapUv.y - uRect.z ) / ( uRect.w - uRect.z ) );
  if ( st.x >= 0.0 && st.x <= 1.0 && st.y >= 0.0 && st.y <= 1.0 ) {
    // Pantalla: vidrio oscuro y liso con los dígitos encima (tapa el contador horneado).
    vec3 c = texture2D( uContador, st ).rgb;
    totalEmissiveRadiance = c * uBrilloContador;
    diffuseColor.rgb = vec3( 0.01 );
    roughnessFactor = 0.18;
    metalnessFactor = 0.0;
  }
}
#endif
`;

// Sustituye entero a <lights_fragment_maps> (como hace el nivel): ni el lightmap ni la irradiancia
// de la sonda de three; la difusa sale del cubo ambiente y la especular de las sondas del nivel.
const LUZ = /* glsl */ `
#if defined( RE_IndirectDiffuse )
  iblIrradiance += irrCubo( transformDirectionByInverseViewMatrix( geometryNormal, viewMatrix ) ) + PI * uRadMin;
#endif
#if defined( RE_IndirectSpecular )
{
  vec3 rv = reflect( - geometryViewDir, geometryNormal );
  rv = normalize( mix( rv, geometryNormal, pow4( material.roughness ) ) );
  rv = transformDirectionByInverseViewMatrix( rv, viewMatrix );
  #if defined( USE_ENVMAP ) && defined( ENVMAP_TYPE_PMREM )
    vec3 pMundo = uOjo + vPosArma;
    vec3 refl = leerSondaArma( envMap, pMundo, rv, material.roughness, 0 );
    if ( uPesoB > 0.0 ) refl = mix( refl, leerSondaArma( uEnvB, pMundo, rv, material.roughness, 1 ), uPesoB );
    // Normalización con la luz local, como en el nivel: la sonda se capturó en el centro de la
    // estancia; donde el arma recibe menos luz que ese punto, sus reflejos bajan en proporción.
    vec3 nM = transformDirectionByInverseViewMatrix( nonPerturbedNormal, viewMatrix );
    float irrLocal = dot( irrCubo( nM ), vec3( 0.2126, 0.7152, 0.0722 ) );
    float occ = clamp( irrLocal / max( irrSondaArma( nM ) * uRefNorm, 1e-3 ), 0.0, 1.0 );
    radiance += refl * envMapIntensity * occ * uEspecular;
  #else
    // sin sondas: las superficies de alrededor hacen de entorno (radiancia media de cada lado = E / π
    // de la parte indirecta del cubo; las luminarias, pequeñas y brillantes, darían brillos puntuales
    // que aquí no hay, no un velo en todo el hemisferio)
    radiance += irrCubo( rv ) * ( RECIPROCAL_PI * uFraccionIndirecta * uEspecular );
  #endif
  radiance += uRadMin;
}
#endif
// Destello del fogonazo: luz puntual propia del arma (atenuación 1/d², como las de three con decay 2).
if ( uFogonazo.g > 0.0 ) {
  IncidentLight luzArma;
  luzArma.visible = true;
  vec3 dl = uFogonazoPos - geometryPosition;
  float d2 = max( dot( dl, dl ), 4e-4 );
  luzArma.direction = dl * inversesqrt( d2 );
  luzArma.color = uFogonazo / d2;
  RE_Direct( luzArma, geometryPosition, geometryNormal, geometryViewDir, geometryClearcoatNormal, material, reflectedLight );
}
`;

function reemplazar(fuente: string, buscar: string, poner: string): string {
  if (!fuente.includes(buscar)) throw new Error(`Parche del arma: no se encuentra ${buscar}`);
  return fuente.replace(buscar, poner);
}

function parchear(mat: THREE.MeshStandardMaterial, u: UniformesArma, contador: boolean, clave: string): void {
  if (contador) mat.defines = { ...(mat.defines ?? {}), CONTADOR: 1 };
  mat.onBeforeCompile = (sh) => {
    Object.assign(sh.uniforms, u);
    let v = sh.vertexShader;
    v = reemplazar(v, '#include <common>', '#include <common>\n' + PARS_V);
    v = reemplazar(v, '#include <project_vertex>', POS_V);
    sh.vertexShader = v;
    let f = sh.fragmentShader;
    f = reemplazar(f, '#include <common>', '#include <common>\n' + PARS);
    f = reemplazar(f, '#include <lights_physical_pars_fragment>', '#include <lights_physical_pars_fragment>\n' + PARS_SONDA);
    f = reemplazar(f, '#include <metalnessmap_fragment>', METAL);
    f = reemplazar(f, '#include <emissivemap_fragment>', EMISIVO);
    f = reemplazar(f, '#include <lights_fragment_maps>', LUZ);
    sh.fragmentShader = f;
  };
  mat.customProgramCacheKey = () => clave;
}

/** Material opaco `fusil`. */
export function materialFusil(datos: DatosFusil, tex: TexturasFusil, u: UniformesArma): THREE.MeshStandardMaterial {
  const m = new THREE.MeshStandardMaterial({
    name: 'fusil',
    map: tex.color,
    normalMap: tex.normal,
    aoMap: tex.orm,
    aoMapIntensity: 1,
    roughnessMap: tex.orm,
    metalnessMap: tex.orm,
    roughness: 1,
    metalness: 1,
    emissive: new THREE.Color(1, 1, 1),
    emissiveMap: tex.emisivo,
    emissiveIntensity: datos.materiales.fusil.intensidad_emisiva,
    envMapIntensity: 1,
    side: THREE.DoubleSide,
    fog: false,
  });
  parchear(m, u, true, 'deriva-arma-fusil-3');
  return m;
}

/** Vidrio del núcleo y de las lentes: transparente, con los reflejos de la sonda. */
export function materialCristal(datos: DatosFusil, u: UniformesArma): THREE.MeshStandardMaterial {
  const c = datos.materiales.cristal;
  const m = new THREE.MeshStandardMaterial({
    name: 'cristal',
    // El vidrio casi no difunde: con el color del JSON como albedo, la luz lo volvía lechoso y tapaba
    // el núcleo. Se deja el tinte en un albedo muy oscuro y el brillo a los reflejos.
    color: new THREE.Color(c.color[0], c.color[1], c.color[2]).multiplyScalar(0.06),
    roughness: c.rugosidad,
    metalness: c.metal,
    transparent: true,
    opacity: Math.max(0.25, c.opacidad),
    envMapIntensity: 1,
    depthWrite: false,
    side: THREE.FrontSide,
    fog: false,
  });
  parchear(m, u, false, 'deriva-arma-cristal-3');
  return m;
}
