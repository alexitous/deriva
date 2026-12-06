import type { CajaColision, Vec3 } from '../../nivel/tipos';
import type { Impacto, Objetivo } from '../tipos';

export interface ImpactoNivel {
  dist: number;
  punto: Vec3;
  normal: Vec3;
}

/**
 * Rayo contra una caja alineada a los ejes. Devuelve null si falla, si la caja queda
 * detrás o si el origen está dentro de ella (no cuenta como impacto).
 */
export function rayoCaja(o: Vec3, d: Vec3, caja: CajaColision, max: number): { dist: number; normal: Vec3 } | null {
  let tmin = -Infinity;
  let tmax = max;
  let eje = -1;
  let signo = 1;
  for (let i = 0; i < 3; i++) {
    if (Math.abs(d[i]) < 1e-12) {
      if (o[i] < caja.min[i] || o[i] > caja.max[i]) return null;
      continue;
    }
    const inv = 1 / d[i];
    let t1 = (caja.min[i] - o[i]) * inv;
    let t2 = (caja.max[i] - o[i]) * inv;
    let s = -1; // entrar por la cara mínima: la normal apunta a -eje
    if (t1 > t2) {
      const t = t1;
      t1 = t2;
      t2 = t;
      s = 1;
    }
    if (t1 > tmin) {
      tmin = t1;
      eje = i;
      signo = s;
    }
    if (t2 < tmax) tmax = t2;
    if (tmin > tmax) return null;
  }
  if (eje < 0 || tmin < 0) return null;
  const normal: Vec3 = [0, 0, 0];
  normal[eje] = signo;
  return { dist: tmin, normal };
}

/** Rayo contra una esfera. Null si falla, queda detrás o el origen está dentro. */
export function rayoEsfera(o: Vec3, d: Vec3, c: Vec3, r: number, max: number): number | null {
  const mx = o[0] - c[0];
  const my = o[1] - c[1];
  const mz = o[2] - c[2];
  const b = mx * d[0] + my * d[1] + mz * d[2];
  const cc = mx * mx + my * my + mz * mz - r * r;
  if (cc > 0 && b > 0) return null;
  const disc = b * b - cc;
  if (disc < 0) return null;
  const t = -b - Math.sqrt(disc);
  if (t < 0 || t > max) return null;
  return t;
}

/**
 * Mundo de rayos: las cajas de colisión del nivel. Con unas 200 cajas basta recorrerlas
 * todas con un descarte barato por rayo (caja de la trayectoria), sin rejilla.
 */
export class MundoRayos {
  private readonly cajas: readonly CajaColision[];

  constructor(cajas: readonly CajaColision[]) {
    this.cajas = cajas;
  }

  /** Impacto más cercano contra el nivel solamente. `d` debe estar normalizada. */
  lanzarNivel(o: Vec3, d: Vec3, max: number): ImpactoNivel | null {
    let mejor = max;
    let normal: Vec3 | null = null;
    // Caja de la trayectoria para descartar rápido.
    const fx = o[0] + d[0] * max;
    const fy = o[1] + d[1] * max;
    const fz = o[2] + d[2] * max;
    const lx = Math.min(o[0], fx), hx = Math.max(o[0], fx);
    const ly = Math.min(o[1], fy), hy = Math.max(o[1], fy);
    const lz = Math.min(o[2], fz), hz = Math.max(o[2], fz);
    for (const c of this.cajas) {
      if (c.max[0] < lx || c.min[0] > hx || c.max[1] < ly || c.min[1] > hy || c.max[2] < lz || c.min[2] > hz) continue;
      const r = rayoCaja(o, d, c, mejor);
      if (r && r.dist <= mejor) {
        mejor = r.dist;
        normal = r.normal;
      }
    }
    if (!normal) return null;
    return { dist: mejor, punto: [o[0] + d[0] * mejor, o[1] + d[1] * mejor, o[2] + d[2] * mejor], normal };
  }

  /** Impacto más cercano contra nivel y objetivos vivos (salvo `ignorar`). */
  lanzar(o: Vec3, d: Vec3, max: number, objetivos: readonly Objetivo[], ignorar?: Objetivo): Impacto | null {
    const nivel = this.lanzarNivel(o, d, max);
    let dist = nivel ? nivel.dist : max;
    let obj: Objetivo | null = null;
    for (const t of objetivos) {
      if (!t.vivo || t === ignorar) continue;
      const td = rayoEsfera(o, d, t.centro, t.radio, dist);
      if (td !== null && td <= dist) {
        dist = td;
        obj = t;
      }
    }
    if (obj) {
      const p: Vec3 = [o[0] + d[0] * dist, o[1] + d[1] * dist, o[2] + d[2] * dist];
      const n: Vec3 = [(p[0] - obj.centro[0]) / obj.radio, (p[1] - obj.centro[1]) / obj.radio, (p[2] - obj.centro[2]) / obj.radio];
      return { dist, punto: p, normal: n, objetivo: obj };
    }
    if (nivel) return { dist: nivel.dist, punto: nivel.punto, normal: nivel.normal, objetivo: null };
    return null;
  }
}
