// Geometría pura para la vista (sin three): cajas de paralaje de las sondas y zonas.
import type { CajaColision, Vec3 } from '../nivel/tipos';

export interface Caja {
  min: Vec3;
  max: Vec3;
}

/** Distancia desde `o` en la dirección del eje `eje` (±1) hasta la primera caja sólida; Infinity si no hay. */
export function rayoEje(o: Vec3, eje: 0 | 1 | 2, signo: 1 | -1, cajas: readonly CajaColision[]): number {
  const a = eje === 0 ? 1 : 0, b = eje === 2 ? 1 : 2;
  let mejor = Infinity;
  for (const c of cajas) {
    if (o[a] < c.min[a] || o[a] > c.max[a] || o[b] < c.min[b] || o[b] > c.max[b]) continue;
    if (o[eje] >= c.min[eje] && o[eje] <= c.max[eje]) return Infinity; // el origen está dentro de algo sólido
    const d = signo > 0 ? c.min[eje] - o[eje] : o[eje] - c.max[eje];
    if (d >= 0 && d < mejor) mejor = d;
  }
  return mejor;
}

const mediana = (v: number[]): number => {
  const s = v.filter(Number.isFinite).sort((x, y) => x - y);
  if (!s.length) return Infinity;
  return s[Math.floor(s.length / 2)];
};

/**
 * Caja del espacio abierto alrededor de una sonda, para la corrección de paralaje.
 * Lanza rayos por cada eje desde varios puntos desplazados y se queda con la mediana,
 * así una puerta o un hueco no estira la caja. Primero x, luego z y luego y; los
 * desplazamientos de cada eje se reparten dentro de lo ya medido.
 */
export function cajaSonda(pos: Vec3, cajas: readonly CajaColision[], limites: Caja): Caja {
  const min: Vec3 = [...limites.min] as Vec3;
  const max: Vec3 = [...limites.max] as Vec3;
  const medir = (eje: 0 | 1 | 2, otros: [0 | 1 | 2, number[]][]) => {
    for (const signo of [1, -1] as const) {
      const ds: number[] = [];
      const [ea, va] = otros[0], [eb, vb] = otros[1];
      for (const x of va) for (const y of vb) {
        const o: Vec3 = [...pos] as Vec3;
        o[ea] = x;
        o[eb] = y;
        ds.push(rayoEje(o, eje, signo, cajas));
      }
      const d = mediana(ds);
      if (Number.isFinite(d)) {
        if (signo > 0) max[eje] = Math.min(max[eje], pos[eje] + d);
        else min[eje] = Math.max(min[eje], pos[eje] - d);
      }
    }
  };
  const reparto = (eje: number, n: number, margen: number) => {
    const a = min[eje] + margen, b = max[eje] - margen;
    if (b <= a) return [pos[eje]];
    return Array.from({ length: n }, (_, i) => a + ((b - a) * (i + 0.5)) / n);
  };
  const cerca = (eje: number, r: number) => [pos[eje] - r, pos[eje], pos[eje] + r];
  medir(0, [[1, cerca(1, 0.4)], [2, cerca(2, 0.4)]]);
  medir(2, [[0, reparto(0, 5, 0.2)], [1, [pos[1] - 0.8, pos[1], pos[1] + 0.4]]]);
  medir(1, [[0, reparto(0, 3, 0.3)], [2, reparto(2, 3, 0.3)]]);
  return { min, max };
}

/**
 * Recorta las cajas para que no se solapen: cada caja posterior se corta por la cara de
 * la anterior que menos solapa, del lado contrario a su sonda.
 */
export function separarCajas(cajas: Caja[], sondas: Vec3[]): Caja[] {
  const out = cajas.map((c) => ({ min: [...c.min] as Vec3, max: [...c.max] as Vec3 }));
  for (let i = 1; i < out.length; i++) {
    for (let j = 0; j < i; j++) {
      const A = out[j], B = out[i];
      const solape = [0, 1, 2].map((e) => Math.min(A.max[e], B.max[e]) - Math.max(A.min[e], B.min[e]));
      if (solape.some((s) => s <= 0)) continue;
      // eje de separación: aquel en que las sondas están más separadas respecto a su solape
      let eje = 0, mejor = -Infinity;
      for (let e = 0; e < 3; e++) {
        const sep = Math.abs(sondas[i][e] - sondas[j][e]) - solape[e];
        if (sep > mejor) { mejor = sep; eje = e; }
      }
      if (sondas[i][eje] < sondas[j][eje]) B.max[eje] = Math.min(B.max[eje], A.min[eje]);
      else B.min[eje] = Math.max(B.min[eje], A.max[eje]);
    }
  }
  return out;
}
