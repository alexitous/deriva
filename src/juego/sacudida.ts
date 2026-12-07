// Sacudida de la cámara dibujada: un muelle amortiguado por eje que recibe impulsos (pisadas y golpes
// del coloso, daño recibido, retroceso al disparar). Solo desplaza la cámara y la gira sobre su eje de
// visión (alabeo): el centro de la pantalla sigue siendo la mira real, que nunca se toca.
// Sin three ni DOM.

import type { Vec3 } from '../nivel/tipos';
import { Azar } from '../sim/azar';

/** Rigidez del muelle (1/s²) y razón de amortiguamiento (< 1: rebota un poco y se apaga en ≈ 0,3 s). */
export const RIGIDEZ = 340;
export const AMORTIGUAMIENTO = 0.42;
/** Desplazamiento máximo (m) y alabeo máximo (rad) que puede alcanzar la cámara. */
export const MAX_DESPLAZAMIENTO = 0.07;
export const MAX_ALABEO = 0.035;
/** Velocidad inicial (m/s y rad/s) que da un impulso de fuerza 1. */
const VEL_DESPLAZAMIENTO = 0.9;
const VEL_ALABEO = 0.45;
/** A partir de esta distancia (m) las pisadas y golpes del coloso no se notan. */
export const DIST_MAX_COLOSO = 12;
/** Subpaso máximo de integración, s. */
const SUBPASO = 1 / 120;

/** Desplazamiento de la cámara en sus ejes locales (x derecha, y arriba, z atrás), m, y alabeo, rad. */
export interface Desplazamiento {
  x: number;
  y: number;
  z: number;
  alabeo: number;
}

/**
 * Atenuación (0-1) de una sacudida del coloso a `distancia` m: cuadrática, nula a partir de
 * `DIST_MAX_COLOSO` y también fuera del radio propio del evento si es menor.
 */
export function atenuacionColoso(distancia: number, radio = DIST_MAX_COLOSO): number {
  const r = Math.min(radio, DIST_MAX_COLOSO);
  if (!(distancia < r)) return 0;
  const k = 1 - Math.max(0, distancia) / r;
  return k * k;
}

/**
 * Pasa una dirección del mundo a los ejes locales de la cámara (x derecha, y arriba, z atrás) con la
 * orientación horizontal `yaw` (0 mira a -Z). El cabeceo no importa para una sacudida.
 */
export function aLocal(dir: Vec3, yaw: number): Vec3 {
  const c = Math.cos(yaw), s = Math.sin(yaw);
  // derecha = (cos, 0, -sin); atrás = (sin, 0, cos)
  return [dir[0] * c - dir[2] * s, dir[1], dir[0] * s + dir[2] * c];
}

export class Sacudida {
  /** Con el ajuste apagado no se acepta ningún impulso y la cámara queda quieta. */
  private on = true;
  /** Posición y velocidad de x, y, z y alabeo. */
  private readonly p = [0, 0, 0, 0];
  private readonly v = [0, 0, 0, 0];
  private readonly azar: Azar;
  /** Impulsos recibidos desde el principio (pruebas). */
  impulsos = 0;

  constructor(semilla = 0x5ac0) {
    this.azar = new Azar(semilla);
  }

  get activa(): boolean {
    return this.on;
  }

  set activa(on: boolean) {
    this.on = on;
    if (!on) this.limpiar();
  }

  /**
   * Impulso de `fuerza` (0-1; se recorta) en la dirección local `dir` (x derecha, y arriba, z atrás;
   * sin dirección, una al azar). `alabeo` es la parte de giro sobre el eje de visión (0-1).
   */
  impulso(fuerza: number, dir?: Vec3, alabeo = 0.5): void {
    if (!this.on || !(fuerza > 0)) return;
    const f = Math.min(1, fuerza);
    const z = this.azar;
    let [dx, dy, dz] = dir ?? [z.entre(-1, 1), z.entre(-1, 1), z.entre(-0.5, 0.5)];
    // un poco de azar también con dirección: dos golpes iguales no se ven idénticos
    dx += z.entre(-0.25, 0.25);
    dy += z.entre(-0.25, 0.25);
    const l = Math.hypot(dx, dy, dz) || 1;
    const vd = VEL_DESPLAZAMIENTO * f / l;
    this.v[0] += dx * vd;
    this.v[1] += dy * vd;
    this.v[2] += dz * vd;
    this.v[3] += (z.sig() < 0.5 ? -1 : 1) * VEL_ALABEO * f * alabeo;
    this.impulsos++;
  }

  /** Avanza el muelle `dt` segundos. */
  paso(dt: number): void {
    if (!this.on || !(dt > 0)) return;
    // en reposo no hay nada que integrar (lo normal: casi todos los fotogramas)
    if (this.quieta()) return;
    const w = Math.sqrt(RIGIDEZ);
    const c = 2 * AMORTIGUAMIENTO * w;
    let resto = Math.min(dt, 2);
    while (resto > 1e-9) {
      const h = Math.min(SUBPASO, resto);
      resto -= h;
      for (let i = 0; i < 4; i++) {
        // Euler semiimplícito: estable con el subpaso fijo.
        this.v[i] += (-RIGIDEZ * this.p[i] - c * this.v[i]) * h;
        this.p[i] += this.v[i] * h;
        const max = i === 3 ? MAX_ALABEO : MAX_DESPLAZAMIENTO;
        if (Math.abs(this.p[i]) > max) {
          this.p[i] = Math.sign(this.p[i]) * max;
          this.v[i] = 0;
        }
      }
    }
    // Reposo: por debajo de una décima de milímetro se da por quieta.
    let quieta = true;
    for (let i = 0; i < 4; i++) if (Math.abs(this.p[i]) >= 1e-4 || Math.abs(this.v[i]) >= 1e-3) quieta = false;
    if (quieta) this.limpiar();
  }

  /** Todo a cero (sin impulsos pendientes). */
  private quieta(): boolean {
    for (let i = 0; i < 4; i++) if (this.p[i] !== 0 || this.v[i] !== 0) return false;
    return true;
  }

  get desplazamiento(): Desplazamiento {
    return { x: this.p[0], y: this.p[1], z: this.p[2], alabeo: this.p[3] };
  }

  /** Cuánto se mueve ahora (m de desplazamiento más alabeo como metros a 1 m). */
  get magnitud(): number {
    return Math.hypot(this.p[0], this.p[1], this.p[2]) + Math.abs(this.p[3]);
  }

  limpiar(): void {
    this.p.fill(0);
    this.v.fill(0);
  }
}
