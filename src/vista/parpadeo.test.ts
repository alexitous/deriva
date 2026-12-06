import { describe, expect, it } from 'vitest';
import { baliza, factorAveriada, hash } from './parpadeo';

describe('luces que parpadean', () => {
  it('el ruido es determinista y está en [0, 1)', () => {
    for (let i = 0; i < 1000; i++) {
      const v = hash(i, 3);
      expect(v).toBeGreaterThanOrEqual(0);
      expect(v).toBeLessThan(1);
      expect(hash(i, 3)).toBe(v);
    }
    expect(hash(1, 1)).not.toBe(hash(1, 2));
  });

  it('la luminaria averiada pasa la mayor parte del tiempo encendida pero se apaga a ratos', () => {
    let encendida = 0, apagada = 0;
    const n = 60 * 120;
    for (let i = 0; i < n; i++) {
      const f = factorAveriada(i / 60);
      expect(f).toBeGreaterThanOrEqual(0);
      expect(f).toBeLessThanOrEqual(1);
      if (f === 1) encendida++;
      if (f < 0.1) apagada++;
    }
    expect(encendida / n).toBeGreaterThan(0.7);
    expect(apagada / n).toBeGreaterThan(0.02);
    expect(factorAveriada(12.34)).toBe(factorAveriada(12.34));
  });

  it('la baliza gira a velocidad constante y su pulso está acotado', () => {
    expect(baliza(1).angulo - baliza(0).angulo).toBeCloseTo(baliza(2).angulo - baliza(1).angulo);
    for (let t = 0; t < 5; t += 0.1) {
      const p = baliza(t).pulso;
      expect(p).toBeGreaterThanOrEqual(0.55);
      expect(p).toBeLessThanOrEqual(1);
    }
  });
});
