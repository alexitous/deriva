import { describe, expect, it } from 'vitest';
import estacion from '../nivel/estacion.json';
import type { DatosNivel, Vec3 } from '../nivel/tipos';
import { cajaSonda, rayoEje, separarCajas } from './geometria';

const datos = estacion as unknown as DatosNivel;

describe('cajas de paralaje de las sondas', () => {
  it('un rayo choca con la primera caja en su eje', () => {
    const cajas = [{ min: [2, 0, -1] as Vec3, max: [3, 2, 1] as Vec3 }, { min: [5, 0, -1] as Vec3, max: [6, 2, 1] as Vec3 }];
    expect(rayoEje([0, 1, 0], 0, 1, cajas)).toBeCloseTo(2);
    expect(rayoEje([0, 1, 0], 0, -1, cajas)).toBe(Infinity);
    expect(rayoEje([0, 1, 5], 0, 1, cajas)).toBe(Infinity);
  });

  it('la caja del módulo central no se escapa por el paso al pasillo', () => {
    const s = datos.sondas!;
    const c = cajaSonda(s[0].pos, datos.colisiones, datos.limites);
    expect(c.min[2]).toBeGreaterThan(-3.2);
    expect(c.max[2]).toBeLessThan(3.2);
    expect(c.max[0] - c.min[0]).toBeGreaterThan(7);
    expect(c.min[1]).toBeCloseTo(0, 1);
    expect(c.max[1]).toBeGreaterThan(2.5);
  });

  it('la caja del pasillo es estrecha y, separada, no invade el módulo', () => {
    const s = datos.sondas!;
    const cajas = s.map((p) => cajaSonda(p.pos, datos.colisiones, datos.limites));
    const [sala, pasillo] = separarCajas(cajas, s.map((p) => p.pos));
    expect(pasillo.max[0] - pasillo.min[0]).toBeLessThan(3);
    expect(pasillo.min[2]).toBeLessThan(-14);
    expect(pasillo.max[2]).toBeLessThanOrEqual(sala.min[2] + 1e-6);
  });
});
