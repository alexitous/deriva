import { describe, expect, it } from 'vitest';
import { DURACION_GOLPE_COLOSO, faseGolpe, GOLPE, pulsoDeposito, retroceso } from './ritmos';

describe('retroceso del cañón del escupidor', () => {
  it('va atrás en la ida, vuelve en la vuelta y queda en su sitio', () => {
    expect(retroceso(-0.1, 0.05, 0.3)).toBe(0);
    expect(retroceso(0.05, 0.05, 0.3)).toBeCloseTo(1, 6);
    expect(retroceso(0.025, 0.05, 0.3)).toBeGreaterThan(0.6);
    expect(retroceso(0.2, 0.05, 0.3)).toBeGreaterThan(0);
    expect(retroceso(0.2, 0.05, 0.3)).toBeLessThan(1);
    expect(retroceso(0.36, 0.05, 0.3)).toBe(0);
  });
});

describe('pulso del depósito', () => {
  it('nada sin carga y más fuerte al final', () => {
    expect(pulsoDeposito(0, 1)).toBe(0);
    let max1 = 0, max2 = 0;
    for (let t = 0; t < 1; t += 0.01) { max1 = Math.max(max1, pulsoDeposito(0.2, t)); max2 = Math.max(max2, pulsoDeposito(1, t)); }
    expect(max2).toBeGreaterThan(max1 * 3);
  });
});

describe('golpe de maza del coloso', () => {
  it('la maza sube durante la carga y aguanta arriba antes de soltar', () => {
    expect(faseGolpe(0, -1).arriba).toBe(0);
    expect(faseGolpe(0.35, -1).arriba).toBeGreaterThan(0.3);
    expect(faseGolpe(0.8, -1).arriba).toBe(1);
    expect(faseGolpe(0.95, -1).tension).toBeGreaterThan(0.5);
  });
  it('cae al suelo en la bajada, se queda y vuelve', () => {
    expect(faseGolpe(0, 0).arriba).toBe(1);
    expect(faseGolpe(0, GOLPE.bajada).abajo).toBe(1);
    expect(faseGolpe(0, GOLPE.bajada + 0.2).abajo).toBe(1);
    expect(faseGolpe(0, DURACION_GOLPE_COLOSO - 0.01).abajo).toBeLessThan(0.05);
    expect(faseGolpe(0, DURACION_GOLPE_COLOSO + 0.1).abajo).toBe(0);
  });
});
