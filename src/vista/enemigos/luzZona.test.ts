import { describe, expect, it } from 'vitest';
import { irradiancia, zonaDe, type CajaZona, type LuzTecho, type V3 } from './luzZona';

const cajas: CajaZona[] = [
  { min: [-4, 0, -3], max: [4, 3, 3] }, // sala
  { min: [-1.2, 0, -15], max: [1.2, 3, -3] }, // pasillo
];
const luces: LuzTecho[] = [
  { pos: [0, 2.9, 0], color: [0.74, 0.86, 1] },
  { pos: [0, 2.5, -6], color: [0.74, 0.86, 1] },
  { pos: [0, 2.5, -10], color: [0.74, 0.86, 1] },
];
const lum = (c: V3) => 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2];

describe('luz de la zona para los drones', () => {
  it('cada punto cae en su zona', () => {
    expect(zonaDe(0, 0, cajas)).toBe(0);
    expect(zonaDe(0, -8, cajas)).toBe(1);
    expect(zonaDe(5, -20, cajas)).toBe(1); // fuera: la más cercana
  });

  it('bajo una lámpara hay más luz que entre dos', () => {
    const bajo = irradiancia([0, 0.45, -6], luces, cajas, [1, 1, 1], [0, 0, 0]);
    const entre = irradiancia([0, 0.45, -8], luces, cajas, [1, 1, 1], [0, 0, 0]);
    expect(lum(bajo)).toBeGreaterThan(lum(entre) * 1.3);
  });

  it('las luces de otra zona no cuentan', () => {
    const con = irradiancia([0, 0.45, -4], luces, cajas, [1, 1, 1], [0, 0, 0]);
    const sinSala = irradiancia([0, 0.45, -4], luces, cajas, [0, 1, 1], [0, 0, 0]);
    expect(lum(con)).toBeCloseTo(lum(sinSala), 6);
  });

  it('una lámpara apagada (factor 0) oscurece su zona', () => {
    const on = irradiancia([0, 0.45, -10], luces, cajas, [1, 1, 1], [0, 0, 0]);
    const off = irradiancia([0, 0.45, -10], luces, cajas, [1, 1, 0], [0, 0, 0]);
    expect(lum(off)).toBeLessThan(lum(on) * 0.6);
    for (const x of off) expect(x).toBeGreaterThan(0);
  });
});
