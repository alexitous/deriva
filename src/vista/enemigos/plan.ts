// Reparto del trabajo de CPU de los drones por fotograma (H5.2). Lógica pura (sin three).
// - Animación: los `PLENOS` drones en cuadro más cercanos se animan en cada fotograma; el resto de los
//   que están en cuadro a menos de `DIST_LEJOS`, a `HZ_MEDIO`; los lejanos, a `HZ_LEJOS`; los que
//   están fuera de cuadro, a `HZ_FUERA` (no se ven: solo se mantienen al día su raíz, sus pies y su
//   ojo). Cada uno con su fase, para que no coincidan todos en el mismo fotograma. Entre animaciones
//   se dibuja con las matrices de la última.
// - Luz de la zona (tinte): solo se recalcula para unos pocos drones por fotograma, por turnos; entre
//   medias el tinte se acerca suavemente al último calculado.

import { perfil } from '../../sim/perfil';

// Bloques del perfil de CPU (`window.lab.perfil()`), comunes a los tres tipos de dron.
export const B_DRONES = perfil.bloque('drones');
export const B_ENTORNO = perfil.bloque('drones.entorno');
export const B_LOD = perfil.bloque('drones.lod');
export const B_ANIMAR = perfil.bloque('drones.animar');
export const B_IK = perfil.bloque('drones.ik');
export const B_MATRICES = perfil.bloque('drones.matrices');
export const B_INSTANCIAS = perfil.bloque('drones.instancias');
export const B_EFECTOS = perfil.bloque('drones.efectos');
export const B_LUZ = perfil.bloque('drones.luzZona');
export const B_ANIMADOS = perfil.bloque('drones.animados');

/** Distancia (m) a partir de la cual un dron en cuadro se anima a `HZ_LEJOS`. */
export const DIST_LEJOS = 8;
/** Drones en cuadro (los más cercanos) que se animan en cada fotograma. */
export const PLENOS = 4;
export const HZ_MEDIO = 30;
export const HZ_LEJOS = 20;
export const HZ_FUERA = 5;
/** Paso máximo de una animación atrasada, s (como el de `actualizar`). */
export const DT_MAX = 0.1;
/** Drones a los que se les recalcula el tinte de la zona en cada fotograma. */
export const TINTES_POR_CUADRO = 3;

export interface RitmoDron {
  /** Tiempo acumulado sin animar, s. */
  acum: number;
  /** Se ha animado alguna vez (el primer fotograma siempre se anima). */
  animado: boolean;
  /** Estaba en cuadro en el fotograma anterior (al entrar se anima en el acto). */
  enCuadroPrev: boolean;
}

export function nuevoRitmo(id: number): RitmoDron {
  // fase propia: los drones lejanos no se animan todos en el mismo fotograma
  return { acum: ((id * 0.618034) % 1) / HZ_LEJOS, animado: false, enCuadroPrev: false };
}

/**
 * Paso con el que se anima el dron en este fotograma (`dt` real del fotograma), o -1 si no toca.
 * Lo atrasado se acumula y se entrega de una vez (como mucho `DT_MAX`).
 */
export function pasoAnimacion(r: RitmoDron, dt: number, enCuadro: boolean, dist: number, puesto = 0): number {
  r.acum += dt;
  const entra = enCuadro && !r.enCuadroPrev;
  r.enCuadroPrev = enCuadro;
  const periodo = periodoAnimacion(enCuadro, dist, puesto);
  if (!r.animado) {
    // primera vez: se anima ya y se conserva la fase propia que trae `acum`
    r.animado = true;
    r.acum -= dt;
    return Math.min(dt, DT_MAX);
  }
  if (!entra && r.acum < periodo - 1e-6) return -1;
  const paso = Math.min(r.acum, DT_MAX);
  r.acum = 0;
  return paso;
}

/**
 * Segundos entre dos animaciones de un dron: 0 (cada fotograma) para los `PLENOS` más cercanos en
 * cuadro; `puesto` es su orden por distancia entre los que están en cuadro (0 = el más cercano).
 */
export function periodoAnimacion(enCuadro: boolean, dist: number, puesto: number): number {
  if (!enCuadro) return 1 / HZ_FUERA;
  if (dist > DIST_LEJOS) return 1 / HZ_LEJOS;
  return puesto < PLENOS ? 0 : 1 / HZ_MEDIO;
}

/**
 * ¿Le toca al dron `k` (de `n`, en el orden en que se recorren) recalcular el tinte en el fotograma
 * número `cuadro`? Cada dron lo recalcula una vez cada ⌈n / porCuadro⌉ fotogramas.
 */
export function tocaTinte(k: number, n: number, cuadro: number, porCuadro = TINTES_POR_CUADRO): boolean {
  const turnos = Math.max(1, Math.ceil(n / porCuadro));
  return k % turnos === cuadro % turnos;
}
