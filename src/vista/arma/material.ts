// Materiales del fusil: PBR con el atlas (color, normales, ORM, emisivo) y parches de shader para
// - teñir la luz indirecta con la iluminación muestreada en la zona (`uTinte`),
// - pulsar el emisivo (núcleo y ranuras) en cada disparo (`uPulso`),
// - pintar el contador de munición sobre la pantalla trasera con un lienzo (`uContador`),
// - dos luces puntuales analíticas que solo ven el arma (no son luces de three, no cuentan entre
//   las dinámicas de la escena ni cambian el programa): el relleno frío del render de referencia
//   (`uRelleno*`) y el destello del fogonazo (`uFogonazo*`),
// - la exposición propia de la pasada del arma (`uExposicion`, ver `arma.ts`).
import * as THREE from 'three';
import type { DatosFusil, TexturasFusil } from './datos';

export interface UniformesArma {
  uTinte: { value: THREE.Color };
  /** Multiplica el emisivo (1 = el del atlas). */
  uPulso: { value: number };
  uContador: { value: THREE.Texture | null };
  /** u izquierda, u derecha, v abajo, v arriba de la pantalla en UV0. */
  uRect: { value: THREE.Vector4 };
  /** Radiancia del contador (con el parpadeo de poca munición ya aplicado). */
  uBrilloContador: { value: number };
  /** Fuerza de los reflejos de la sonda (1 = la radiancia de la sonda tal cual). */
  uEspecular: { value: number };
  /** Multiplica la radiancia de salida: exposición de la referencia / exposición de la vista. */
  uExposicion: { value: number };
  /** Relleno: posición en el espacio de la cámara del arma e intensidad RGB (candelas). */
  uRellenoPos: { value: THREE.Vector3 };
  uRelleno: { value: THREE.Color };
  /** Fogonazo: posición (cámara del arma) e intensidad RGB (candelas; 0 apagado). */
  uFogonazoPos: { value: THREE.Vector3 };
  uFogonazo: { value: THREE.Color };
}

export function crearUniformes(datos: DatosFusil): UniformesArma {
  const uv = datos.pantalla.uv;
  return {
    uTinte: { value: new THREE.Color(1, 1, 1) },
    uPulso: { value: 1 },
    uContador: { value: null },
    uRect: { value: new THREE.Vector4(uv.abajo_izq[0], uv.abajo_der[0], uv.abajo_izq[1], uv.arriba_izq[1]) },
    uBrilloContador: { value: 1 },
    uEspecular: { value: 1 },
    uExposicion: { value: 1 },
    uRellenoPos: { value: new THREE.Vector3() },
    uRelleno: { value: new THREE.Color(0, 0, 0) },
    uFogonazoPos: { value: new THREE.Vector3() },
    uFogonazo: { value: new THREE.Color(0, 0, 0) },
  };
}

const PARS = /* glsl */ `
uniform vec3 uTinte;
uniform float uPulso;
uniform float uEspecular;
uniform float uExposicion;
uniform vec3 uRellenoPos, uRelleno, uFogonazoPos, uFogonazo;
#ifdef CONTADOR
uniform sampler2D uContador;
uniform vec4 uRect;
uniform float uBrilloContador;
#endif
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

const TINTE = /* glsl */ `
#include <lights_fragment_maps>
irradiance *= uTinte;
iblIrradiance *= uTinte;
radiance *= uTinte * uEspecular;
// Luces puntuales propias del arma (atenuación 1/d², como las de three con decay 2).
{
  IncidentLight luzArma;
  luzArma.visible = true;
  vec3 dl = uRellenoPos - geometryPosition;
  float d2 = max( dot( dl, dl ), 1e-4 );
  luzArma.direction = dl * inversesqrt( d2 );
  luzArma.color = uRelleno / d2;
  RE_Direct( luzArma, geometryPosition, geometryNormal, geometryViewDir, geometryClearcoatNormal, material, reflectedLight );
  if ( uFogonazo.g > 0.0 ) {
    dl = uFogonazoPos - geometryPosition;
    d2 = max( dot( dl, dl ), 4e-4 );
    luzArma.direction = dl * inversesqrt( d2 );
    luzArma.color = uFogonazo / d2;
    RE_Direct( luzArma, geometryPosition, geometryNormal, geometryViewDir, geometryClearcoatNormal, material, reflectedLight );
  }
}
`;

const SALIDA = /* glsl */ `
outgoingLight *= uExposicion;
#include <opaque_fragment>
`;

function parchear(mat: THREE.MeshStandardMaterial, u: UniformesArma, contador: boolean, clave: string): void {
  if (contador) mat.defines = { ...(mat.defines ?? {}), CONTADOR: 1 };
  mat.onBeforeCompile = (sh) => {
    Object.assign(sh.uniforms, u);
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', '#include <common>\n' + PARS)
      .replace('#include <emissivemap_fragment>', EMISIVO)
      .replace('#include <lights_fragment_maps>', TINTE)
      .replace('#include <opaque_fragment>', SALIDA);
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
  parchear(m, u, true, 'deriva-arma-fusil-2');
  return m;
}

/** Vidrio del núcleo y de las lentes: transparente, reflejos de la sonda reforzados. */
export function materialCristal(datos: DatosFusil, u: UniformesArma): THREE.MeshStandardMaterial {
  const c = datos.materiales.cristal;
  const m = new THREE.MeshStandardMaterial({
    name: 'cristal',
    // El vidrio casi no difunde: con el color del JSON como albedo, la luz de la sonda lo volvía
    // lechoso y tapaba el núcleo. Se deja el tinte en un albedo muy oscuro y el brillo a los reflejos.
    color: new THREE.Color(c.color[0], c.color[1], c.color[2]).multiplyScalar(0.06),
    roughness: c.rugosidad,
    metalness: c.metal,
    transparent: true,
    opacity: Math.max(0.25, c.opacidad),
    envMapIntensity: 2,
    depthWrite: false,
    side: THREE.FrontSide,
    fog: false,
  });
  parchear(m, u, false, 'deriva-arma-cristal-2');
  return m;
}
