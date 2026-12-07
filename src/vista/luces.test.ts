import { describe, expect, it } from 'vitest';
import datos from '../nivel/estacion.json';
import type { LuzNivel } from '../nivel/tipos';
import { nivelLuz, perfilLinterna, radianciaLuz } from './luces';

const luces = datos.luces as LuzNivel[];

describe('luces desde los datos del nivel', () => {
  it('la radiancia del difusor es potencia · color / max(color)', () => {
    const l = luces[0];
    const r = radianciaLuz(l);
    expect(Math.max(...r)).toBeCloseTo(l.potencia!);
    expect(r[0] / r[2]).toBeCloseTo(l.color[0] / l.color[2]);
    // la de emergencia es roja y mucho más intensa por unidad de área
    const e = radianciaLuz(luces.find((x) => x.tipo === 'emergencia')!);
    expect(e[0]).toBeGreaterThan(10 * e[1]);
  });

  it('sin potencia se usan los valores de antes', () => {
    expect(Math.max(...radianciaLuz({ pos: [0, 0, 0], color: [1, 1, 1], tipo: 'techo' }))).toBe(45);
  });

  it('el nivel relativo pone a 1 las luminarias encendidas y deja tenues las de guardia', () => {
    const niveles = luces.map((l) => nivelLuz(l, luces));
    expect(Math.max(...niveles)).toBeCloseTo(1);
    for (let i = 0; i < luces.length; i++) {
      const l = luces[i];
      if (l.tipo === 'techo' && Math.max(...l.color) > 0.5) expect(niveles[i]).toBeGreaterThan(0.85);
      if (l.tipo === 'techo' && Math.max(...l.color) < 0.5) expect(niveles[i]).toBeLessThan(0.3);
    }
  });

  it('la linterna cae de forma monótona desde el centro, sin aros, y se apaga en el borde', () => {
    let antes = Infinity;
    for (let r = 0; r <= 1.0001; r += 0.01) {
      const v = perfilLinterna(r);
      expect(v).toBeLessThanOrEqual(antes + 1e-12);
      antes = v;
    }
    expect(perfilLinterna(0)).toBeCloseTo(1);
    expect(perfilLinterna(0.6) / perfilLinterna(0)).toBeLessThan(0.25); // mancha central más intensa
    expect(perfilLinterna(1)).toBeCloseTo(0);
  });
});
