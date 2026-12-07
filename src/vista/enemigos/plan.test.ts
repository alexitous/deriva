import { describe, expect, it } from 'vitest';
import { DIST_LEJOS, DT_MAX, HZ_FUERA, HZ_LEJOS, HZ_MEDIO, nuevoRitmo, pasoAnimacion, periodoAnimacion, PLENOS, tocaTinte } from './plan';

const DT = 1 / 60;

/** Fotogramas animados de `n` con un dron siempre en las mismas condiciones. */
function animados(n: number, enCuadro: boolean, dist: number, puesto: number, id = 3): { veces: number; total: number } {
  const r = nuevoRitmo(id);
  let veces = 0, total = 0;
  for (let i = 0; i < n; i++) {
    const p = pasoAnimacion(r, DT, enCuadro, dist, puesto);
    if (p >= 0) { veces++; total += p; }
  }
  return { veces, total };
}

describe('reparto de la animación de los drones', () => {
  it('los más cercanos en cuadro se animan en cada fotograma', () => {
    expect(periodoAnimacion(true, 3, 0)).toBe(0);
    expect(animados(120, true, 3, PLENOS - 1).veces).toBe(120);
  });

  it('el resto en cuadro a 30 Hz, los lejanos a 20 Hz y fuera de cuadro a 5 Hz', () => {
    expect(periodoAnimacion(true, 3, PLENOS)).toBeCloseTo(1 / HZ_MEDIO);
    expect(periodoAnimacion(true, DIST_LEJOS + 1, 0)).toBeCloseTo(1 / HZ_LEJOS);
    expect(periodoAnimacion(false, 2, 0)).toBeCloseTo(1 / HZ_FUERA);
    // 2 s a 60 fps
    expect(animados(120, true, 3, PLENOS).veces).toBeGreaterThanOrEqual(2 * HZ_MEDIO - 1);
    expect(animados(120, true, 3, PLENOS).veces).toBeLessThanOrEqual(2 * HZ_MEDIO + 1);
    expect(animados(120, true, DIST_LEJOS + 2, 0).veces).toBeLessThanOrEqual(2 * HZ_LEJOS + 1);
    expect(animados(120, false, 2, 0).veces).toBeLessThanOrEqual(2 * HZ_FUERA + 1);
  });

  it('no se pierde tiempo: los pasos suman el tiempo transcurrido (salvo el primero, que es de su fase)', () => {
    const r = animados(600, true, DIST_LEJOS + 2, 0);
    expect(r.total).toBeGreaterThan(600 * DT - 2 / HZ_LEJOS);
    expect(r.total).toBeLessThanOrEqual(600 * DT + 1 / HZ_LEJOS + 1e-9);
  });

  it('el primer fotograma y al entrar en cuadro se anima en el acto, con el atraso limitado', () => {
    const r = nuevoRitmo(1);
    expect(pasoAnimacion(r, DT, false, 2, 0)).toBeGreaterThanOrEqual(0);
    for (let i = 0; i < 5; i++) pasoAnimacion(r, DT, false, 2, 0);
    const p = pasoAnimacion(r, DT, true, 2, 0);
    expect(p).toBeGreaterThan(0);
    expect(p).toBeLessThanOrEqual(DT_MAX);
  });

  it('los drones lejanos no se animan todos en el mismo fotograma', () => {
    const rs = [0, 1, 2, 3, 4, 5].map((id) => nuevoRitmo(id));
    const porCuadro: number[] = [];
    for (let f = 0; f < 60; f++) {
      let n = 0;
      for (const r of rs) if (pasoAnimacion(r, DT, true, DIST_LEJOS + 2, 9) >= 0) n++;
      if (f > 0) porCuadro.push(n);
    }
    expect(Math.max(...porCuadro)).toBeLessThan(rs.length);
  });

  it('el tinte se recalcula por turnos: cada dron una vez cada ⌈n / 3⌉ fotogramas', () => {
    const n = 12;
    const veces = new Array(n).fill(0);
    for (let c = 0; c < 40; c++) {
      let enEste = 0;
      for (let k = 0; k < n; k++) if (tocaTinte(k, n, c)) { veces[k]++; enEste++; }
      expect(enEste).toBeLessThanOrEqual(3);
    }
    for (const v of veces) expect(v).toBe(10);
    // con pocos drones, todos en cada fotograma
    for (let k = 0; k < 3; k++) expect(tocaTinte(k, 3, 7)).toBe(true);
  });
});
