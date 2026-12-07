import { describe, expect, it } from 'vitest';
import { PasoFijo } from './pasofijo';

describe('PasoFijo', () => {
  it('da un paso por cada 1/60 s', () => {
    const b = new PasoFijo();
    let n = 0;
    for (let i = 0; i < 60; i++) n += b.avanzar(1 / 60, () => {});
    expect(n).toBe(60);
  });

  it('acumula fotogramas cortos', () => {
    const b = new PasoFijo();
    expect(b.avanzar(1 / 120, () => {})).toBe(0);
    expect(b.avanzar(1 / 120, () => {})).toBe(1);
  });

  it('da como mucho 3 pasos por fotograma y descarta el atraso', () => {
    const b = new PasoFijo();
    expect(b.avanzar(1, () => {})).toBe(3);
    expect(b.avanzar(0, () => {})).toBeLessThanOrEqual(1);
    expect(b.avanzar(0, () => {})).toBe(0);
  });

  it('pasa siempre el paso fijo a la simulación', () => {
    const b = new PasoFijo();
    const vistos: number[] = [];
    b.avanzar(0.05, (p) => vistos.push(p));
    expect(vistos.length).toBe(3);
    expect(vistos.every((p) => p === 1 / 60)).toBe(true);
  });

  it('con fotogramas lentos seguidos nunca pasa de 3 pasos (sin espiral) y lo apunta', () => {
    const b = new PasoFijo();
    for (let i = 0; i < 20; i++) {
      expect(b.avanzar(0.25, () => {})).toBe(3);
      expect(b.ultimos).toBe(3);
    }
    // al volver a 60 fps, como mucho un paso de más por el resto acumulado
    expect(b.avanzar(1 / 60, () => {})).toBeLessThanOrEqual(2);
    expect(b.avanzar(1 / 60, () => {})).toBe(1);
    expect(b.ultimos).toBe(1);
  });

  it('ignora dt negativo', () => {
    expect(new PasoFijo().avanzar(-1, () => {})).toBe(0);
  });
});
