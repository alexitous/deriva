// Utilidades para los tests: un mundo de cajas con rayos y un cuerpo de caja que choca.
import type { CajaColision } from '../../nivel/tipos';
import { rayoCaja } from '../../sim/armas/rayos';
import type { Cuerpo } from '../jugador';
import { entradaVacia, type EntradaGravedadCero, type Rayos } from './tipos';
import type { Vec3 } from './vec';

export const caja = (min: Vec3, max: Vec3): CajaColision => ({ min, max });

export function rayosDeCajas(cajas: CajaColision[]): Rayos {
  return {
    lanzar(o, d, max) {
      let mejor: { dist: number; normal: Vec3 } | null = null;
      for (const c of cajas) {
        const r = rayoCaja(o, d, c, max);
        if (r && (!mejor || r.dist < mejor.dist)) mejor = r;
      }
      if (!mejor) return null;
      return { dist: mejor.dist, normal: mejor.normal, punto: [o[0] + d[0] * mejor.dist, o[1] + d[1] * mejor.dist, o[2] + d[2] * mejor.dist] };
    },
  };
}

/** Cuerpo de caja (0,7 × 1,8 × 0,7) que se mueve eje a eje y se detiene al tocar. */
export function cuerpoDeCajas(cajas: CajaColision[], pies: Vec3): Cuerpo & { colocaciones: number } {
  const p: Vec3 = [...pies];
  const media: Vec3 = [0.35, 0.9, 0.35];
  const solapa = (q: Vec3) => cajas.some((c) => [0, 1, 2].every((i) => {
    const centro = q[i] + (i === 1 ? media[1] : 0);
    return centro + media[i] > c.min[i] && centro - media[i] < c.max[i];
  }));
  const yo = {
    colocaciones: 0,
    pos: (): Vec3 => [...p],
    colocar: (x: number, y: number, z: number) => { p[0] = x; p[1] = y; p[2] = z; yo.colocaciones++; },
    mover: (dx: number, dy: number, dz: number) => {
      const d = [dx, dy, dz];
      for (let i = 0; i < 3; i++) {
        if (d[i] === 0) continue;
        const q: Vec3 = [...p];
        q[i] += d[i];
        if (!solapa(q)) { p[i] = q[i]; continue; }
        // Búsqueda binaria del contacto.
        let lo = 0, hi = 1;
        for (let k = 0; k < 30; k++) {
          const m = (lo + hi) / 2;
          const r: Vec3 = [...p];
          r[i] += d[i] * m;
          if (solapa(r)) hi = m; else lo = m;
        }
        p[i] += d[i] * lo;
      }
      return { enSuelo: false };
    },
    fijarAltura: () => {},
    hayEspacio: () => true,
  };
  return yo;
}

export function entrada(cambios: Partial<{ x: number; y: number; z: number; yaw: number; pitch: number; saltar: boolean; botas: boolean }> = {}): EntradaGravedadCero {
  const e = entradaVacia();
  e.mover = { x: cambios.x ?? 0, y: cambios.y ?? 0, z: cambios.z ?? 0 };
  e.mirar = { yaw: cambios.yaw ?? 0, pitch: cambios.pitch ?? 0 };
  e.saltar = cambios.saltar ?? false;
  e.botas = cambios.botas ?? false;
  return e;
}
