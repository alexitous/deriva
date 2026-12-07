import { describe, expect, it } from 'vitest';
import datos from '../nivel/estacion.json';
import type { DatosNivel } from '../nivel/tipos';
import { cuboIrradiancia, lucesVistas } from './sondas';

const nivel = datos as unknown as DatosNivel;

describe('sondas', () => {
  it('con radiancia uniforme L la irradiancia en cada eje es π · L', () => {
    const c = cuboIrradiancia(256, 128, () => 2, 1);
    for (const v of c) expect(v).toBeCloseTo(2 * Math.PI, 1);
  });

  it('una luz encima solo ilumina la cara que mira hacia arriba', () => {
    // casquete polar de 10 filas con radiancia 50
    const c = cuboIrradiancia(256, 128, (_x, y) => (y < 10 ? 50 : 0), 1);
    expect(c[2]).toBeGreaterThan(10);
    expect(c[3]).toBe(0);
    expect(c[0]).toBeLessThan(c[2] * 0.2);
  });

  it('las luminarias vistas llevan la radiancia de su potencia', () => {
    const s = nivel.sondas![0];
    const v = lucesVistas(s.pos, nivel.luces);
    expect(v).toHaveLength(nivel.luces.length);
    expect(Math.max(...v[0].radiancia)).toBeCloseTo(nivel.luces[0].potencia!);
    // la luminaria de techo sobre la sonda se ve hacia arriba
    expect(v[0].dir[1]).toBeGreaterThan(0.5);
  });

  it('las cuatro sondas del nivel tienen panorama HDR y caja de paralaje que las contiene', () => {
    expect(nivel.sondas).toHaveLength(4);
    for (const s of nivel.sondas!) {
      expect(s.hdr).toMatch(/\.hdr$/);
      for (let e = 0; e < 3; e++) {
        expect(s.pos[e]).toBeGreaterThanOrEqual(s.caja!.min[e]);
        expect(s.pos[e]).toBeLessThanOrEqual(s.caja!.max[e]);
      }
    }
  });
});
