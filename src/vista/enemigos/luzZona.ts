// Luz aproximada de la zona para los drones, sin rayos: suma de las luminarias de techo de la misma
// zona (caja de la sonda) con caída cos³/(d² + c). Comparada con la misma suma en el punto de captura
// de la sonda da el tinte que oscurece al dron entre lámparas y lo hace parpadear bajo la averiada.
// (Muestrear el lightmap con rayos, como el arma, costaba ~3 ms por celda con 15 drones moviéndose.)
// Lógica pura (sin three).

export type V3 = [number, number, number];

export interface LuzTecho {
  pos: readonly [number, number, number];
  color: readonly [number, number, number];
}

export interface CajaZona {
  min: readonly [number, number, number];
  max: readonly [number, number, number];
}

/** Suavizado de la caída cerca de la lámpara, m². */
const C = 0.8;
/** Rebote mínimo (para que entre lámparas no quede negro). */
const REBOTE = 0.02;

/** Índice de la zona que contiene (x, z), o la más cercana; -1 sin zonas. */
export function zonaDe(x: number, z: number, cajas: readonly CajaZona[]): number {
  let mejor = -1, dMejor = Infinity;
  cajas.forEach((c, i) => {
    const dx = Math.max(c.min[0] - x, 0, x - c.max[0]);
    const dz = Math.max(c.min[2] - z, 0, z - c.max[2]);
    const d = dx * dx + dz * dz;
    if (d < dMejor) { dMejor = d; mejor = i; }
  });
  return mejor;
}

/**
 * Irradiancia relativa en `p` (en `out`): luces de la misma zona que `p`, cada una multiplicada por
 * su `factor` (1 = encendida; la averiada parpadea).
 */
export function irradiancia(
  p: readonly number[], luces: readonly LuzTecho[], cajas: readonly CajaZona[], factores: readonly number[], out: V3,
  zonaLuces: readonly number[] = luces.map((l) => zonaDe(l.pos[0], l.pos[2], cajas)),
): V3 {
  out[0] = out[1] = out[2] = REBOTE;
  const zona = cajas.length ? zonaDe(p[0], p[2], cajas) : -1;
  for (let i = 0; i < luces.length; i++) {
    const l = luces[i];
    if (zona >= 0 && zonaLuces[i] !== zona) continue;
    const dy = l.pos[1] - p[1];
    const d2 = (p[0] - l.pos[0]) ** 2 + dy * dy + (p[2] - l.pos[2]) ** 2;
    // las luminarias alumbran hacia abajo: lóbulo coseno al cubo (emisor y superficie)
    const cos = Math.max(0, dy) / Math.sqrt(d2 + 1e-9);
    const k = ((factores[i] ?? 1) * cos * cos * cos) / (C + d2);
    out[0] += l.color[0] * k;
    out[1] += l.color[1] * k;
    out[2] += l.color[2] * k;
  }
  return out;
}
