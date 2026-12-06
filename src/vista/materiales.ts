// Materiales del nivel: MeshStandardMaterial con parches de shader para
// - decodificar el lightmap exactamente (`k · v^2.2`, el bake es radiancia difusa sin albedo),
// - reflejos de dos sondas con corrección de paralaje por caja y mezcla por zonas,
// - correcciones de la sonda: altura respecto a las luminarias, lóbulos rugosos y rincones oscuros,
// - una luminaria averiada que parpadea modulando su emisivo y su parte del lightmap.
import * as THREE from 'three';
import type { DatosNivel, MaterialNivel } from '../nivel/tipos';
import type { Sonda } from './sondas';

export const MAX_LUCES_NIVEL = 8;

/** Uniformes compartidos por todos los materiales del nivel (se actualizan una vez por fotograma). */
export interface UniformesNivel {
  uLuces: { value: THREE.Vector4[] };
  uParpadeo: { value: THREE.Vector4 };
  uNivelParpadeo: { value: number };
  uSonda0: { value: THREE.Vector3 };
  uCaja0Min: { value: THREE.Vector3 };
  uCaja0Max: { value: THREE.Vector3 };
  uEnv1: { value: THREE.Texture | null };
  uSonda1: { value: THREE.Vector3 };
  uCaja1Min: { value: THREE.Vector3 };
  uCaja1Max: { value: THREE.Vector3 };
  /** Fuerza de las correcciones de los reflejos (0 = la sonda tal cual). */
  uOclusion: { value: number };
}

export function crearUniformes(datos: DatosNivel, sondas: Sonda[], indiceParpadeo: number): UniformesNivel {
  const luces = Array.from({ length: MAX_LUCES_NIVEL }, () => new THREE.Vector4(0, -100, 0, 0));
  datos.luces.slice(0, MAX_LUCES_NIVEL).forEach((l, i) => {
    const nivel = Math.max(...l.color) * (l.tipo === 'emergencia' ? 0.25 : 1);
    luces[i].set(l.pos[0], l.pos[1], l.pos[2], nivel);
  });
  const lp = datos.luces[indiceParpadeo];
  const v3 = (v?: readonly number[]) => new THREE.Vector3(...((v ?? [0, 0, 0]) as [number, number, number]));
  const s0 = sondas[0], s1 = sondas[1];
  return {
    uLuces: { value: luces },
    uParpadeo: { value: new THREE.Vector4(lp?.pos[0] ?? 0, lp?.pos[1] ?? -100, lp?.pos[2] ?? 0, 1) },
    uNivelParpadeo: { value: lp ? luces[indiceParpadeo].w : 0 },
    uSonda0: { value: v3(s0?.pos) },
    uCaja0Min: { value: v3(s0?.caja.min) },
    uCaja0Max: { value: v3(s0?.caja.max) },
    uEnv1: { value: s1?.mapa ?? null },
    uSonda1: { value: v3(s1?.pos) },
    uCaja1Min: { value: v3(s1?.caja.min) },
    uCaja1Max: { value: v3(s1?.caja.max) },
    uOclusion: { value: 1 },
  };
}

const PARS_FRAG = /* glsl */ `
varying vec3 vPosMundo;
uniform vec4 uLuces[${MAX_LUCES_NIVEL}];
uniform vec4 uParpadeo;
uniform float uNivelParpadeo;
uniform float uOclusion;

// Fracción de la luz horneada en p que se mantiene mientras la luminaria averiada parpadea:
// estima qué parte de la luz directa le llega de esa luminaria (inversa del cuadrado, hacia abajo).
float intensidadLuz( vec4 l, vec3 p ) {
  vec3 d = p - l.xyz;
  float d2 = dot( d, d );
  float abajo = max( 0.12, -d.y * inversesqrt( d2 + 1e-4 ) );
  return l.w * abajo / ( d2 + 0.3 );
}
float factorParpadeo( vec3 p ) {
  if ( uParpadeo.w > 0.999 ) return 1.0;
  float total = 0.05; // parte indirecta que no depende de una sola luminaria
  for ( int i = 0; i < ${MAX_LUCES_NIVEL}; i ++ ) total += intensidadLuz( uLuces[ i ], p );
  float mia = intensidadLuz( vec4( uParpadeo.xyz, uNivelParpadeo ), p );
  return 1.0 - ( 1.0 - uParpadeo.w ) * clamp( mia / total, 0.0, 1.0 );
}

#if defined( USE_ENVMAP ) && defined( ENVMAP_TYPE_PMREM )
uniform vec3 uSonda0, uCaja0Min, uCaja0Max, uSonda1, uCaja1Min, uCaja1Max;
#if SONDAS > 1
uniform samplerCube uEnv1;
#endif
// Corrección de paralaje: corta el rayo reflejado con la caja de la sonda.
vec3 paralaje( vec3 p, vec3 r, vec3 bmin, vec3 bmax, vec3 centro ) {
  p = clamp( p, bmin + 0.02, bmax - 0.02 );
  vec3 a = ( bmax - p ) / r;
  vec3 b = ( bmin - p ) / r;
  vec3 f = max( a, b );
  float t = min( min( f.x, f.y ), f.z );
  return p + r * t - centro;
}
float distCaja( vec3 p, vec3 bmin, vec3 bmax ) {
  vec3 q = abs( p - ( bmin + bmax ) * 0.5 ) - ( bmax - bmin ) * 0.5;
  return length( max( q, 0.0 ) ) + min( max( q.x, max( q.y, q.z ) ), 0.0 );
}
// Radiancia especular de las sondas; en wSonda, el peso de la segunda sonda (0 = solo la primera).
vec3 radianciaSondas( const in vec3 viewDir, const in vec3 normal, const in float roughness, out float wSonda ) {
  vec3 r = reflect( - viewDir, normal );
  r = normalize( mix( r, normal, pow4( roughness ) ) );
  r = transformDirectionByInverseViewMatrix( r, viewMatrix );
  float mip = roughnessToMip( roughness );
  vec3 c = textureLod( envMap, envMapRotation * paralaje( vPosMundo, r, uCaja0Min, uCaja0Max, uSonda0 ), mip ).rgb;
  wSonda = 0.0;
  #if SONDAS > 1
    float w = smoothstep( -0.35, 0.35, distCaja( vPosMundo, uCaja0Min, uCaja0Max ) - distCaja( vPosMundo, uCaja1Min, uCaja1Max ) );
    if ( w > 0.0 ) {
      vec3 c1 = textureLod( uEnv1, envMapRotation * paralaje( vPosMundo, r, uCaja1Min, uCaja1Max, uSonda1 ), mip ).rgb;
      c = mix( c, c1, w );
    }
    wSonda = w;
  #endif
  return c * envMapIntensity;
}
#endif
`;

const MAPS_FRAG = /* glsl */ `
float irrLM = -1.0;
#if defined( RE_IndirectDiffuse ) && defined( USE_LIGHTMAP )
  vec3 lmLin = pow( texture2D( lightMap, vLightMapUv ).rgb, vec3( 2.2 ) ) * ( factorParpadeo( vPosMundo ) * lightMapIntensity );
  irradiance += lmLin;
  iblIrradiance += lmLin;
  irrLM = dot( lmLin, vec3( 0.2126, 0.7152, 0.0722 ) );
#endif
#if defined( USE_ENVMAP ) && defined( ENVMAP_TYPE_PMREM ) && defined( RE_IndirectSpecular )
  float wSonda;
  vec3 refl = radianciaSondas( geometryViewDir, geometryNormal, material.roughness, wSonda );
  // Correcciones de una sonda capturada en un solo punto (a 1,6 m, en el centro de su zona):
  // - Las luminarias están en el techo y emiten hacia abajo: desde una superficie alta se ven
  //   rasantes o nada. Por encima de la sonda el reflejo baja hasta anularse en el techo de su caja.
  float techoCaja = mix( uCaja0Max.y, uCaja1Max.y, wSonda );
  float ySonda = mix( uSonda0.y, uSonda1.y, wSonda );
  float altura = clamp( ( techoCaja - vPosMundo.y ) / max( techoCaja - ySonda, 0.1 ), 0.0, 1.0 );
  // - Desde una superficie vertical las luminarias (que emiten hacia abajo) se ven rasantes,
  //   y en lóbulos anchos la sonda incluye luminarias que desde una pared quedan detrás.
  float arriba = max( transformDirectionByInverseViewMatrix( geometryNormal, viewMatrix ).y, 0.0 );
  float lobulo = mix( 0.45, 1.0, arriba ) * mix( 1.0, 0.45, smoothstep( 0.5, 0.7, material.roughness ) );
  // - Los rincones sin luz horneada no reflejan (oclusión especular a partir del lightmap).
  float rincon = irrLM < 0.0 ? 1.0 : smoothstep( 0.0, 0.25, irrLM );
  radiance += refl * mix( 1.0, altura * lobulo * rincon, uOclusion );
#endif
`;

const EMISIVO_FRAG = /* glsl */ `
#include <emissivemap_fragment>
totalEmissiveRadiance *= mix( uParpadeo.w, 1.0, smoothstep( 0.4, 0.55, distance( vPosMundo, uParpadeo.xyz ) ) );
`;

/** Aplica los parches del nivel a un material estándar. */
export function parchear(mat: THREE.MeshStandardMaterial, u: UniformesNivel, numSondas: number): void {
  mat.defines = { ...(mat.defines ?? {}), SONDAS: Math.min(numSondas, 2) };
  mat.onBeforeCompile = (sh) => {
    Object.assign(sh.uniforms, u);
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vPosMundo;')
      .replace('#include <project_vertex>', '#include <project_vertex>\nvPosMundo = ( modelMatrix * vec4( transformed, 1.0 ) ).xyz;');
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <lights_physical_pars_fragment>', '#include <lights_physical_pars_fragment>\n' + PARS_FRAG)
      .replace('#include <lights_fragment_maps>', MAPS_FRAG)
      .replace('#include <emissivemap_fragment>', EMISIVO_FRAG);
  };
  mat.customProgramCacheKey = () => 'deriva-nivel-1';
}

export interface Texturas {
  cargar(ruta: string, srgb: boolean): THREE.Texture;
}

/** Construye un material a partir de su entrada en `estacion.json`. */
export function crearMaterial(
  nombre: string,
  m: MaterialNivel,
  tex: Texturas,
  lightmap: THREE.Texture | null,
  k: number,
  envMap: THREE.Texture | null,
): THREE.MeshStandardMaterial {
  const color = tex.cargar(m.color, true);
  const emisivo = m.emisivo.some((v) => v > 0);
  const mat = new THREE.MeshStandardMaterial({
    name: nombre,
    map: color,
    normalMap: tex.cargar(m.normal, false),
    roughness: m.rugosidad,
    metalness: m.metal,
    emissive: emisivo ? new THREE.Color(m.emisivo[0], m.emisivo[1], m.emisivo[2]) : new THREE.Color(0, 0, 0),
    emissiveMap: emisivo ? color : null,
    lightMap: lightmap,
    // El shader parcheado decodifica v^2.2; three divide la irradiancia por π (BRDF de Lambert).
    lightMapIntensity: Math.PI * k,
    envMap,
    envMapIntensity: 1,
  });
  return mat;
}
