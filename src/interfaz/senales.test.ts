import { describe, expect, it } from 'vitest';
import { flechaBorde } from './senales';

const W = 844, H = 390, F = 400;

describe('flecha hacia el dron fuera de cuadro', () => {
  it('no hay flecha si el dron se ve', () => {
    expect(flechaBorde([0.5, 0.2, -5], F, F, W, H)).toBeNull();
  });
  it('a la derecha fuera de cuadro: flecha en el borde derecho apuntando a la derecha', () => {
    const f = flechaBorde([10, 0, -2], F, F, W, H)!;
    expect(f).not.toBeNull();
    expect(f.x).toBeCloseTo(W - 28, 3);
    expect(f.y).toBeCloseTo(H / 2, 3);
    expect(f.angulo).toBeCloseTo(Math.PI / 2, 5);
  });
  it('detrás y a la izquierda: borde izquierdo, apuntando a la izquierda', () => {
    const f = flechaBorde([-3, 0, 4], F, F, W, H)!;
    expect(f.x).toBeCloseTo(28, 3);
    expect(f.angulo).toBeCloseTo(-Math.PI / 2, 5);
  });
  it('justo detrás: abajo', () => {
    const f = flechaBorde([0, 0, 5], F, F, W, H)!;
    expect(f.y).toBeCloseTo(H - 28, 3);
    expect(Math.abs(f.angulo)).toBeCloseTo(Math.PI, 5);
  });
  it('arriba fuera de cuadro: borde superior', () => {
    const f = flechaBorde([0, 10, -1], F, F, W, H)!;
    expect(f.y).toBeCloseTo(28, 3);
    expect(f.angulo).toBeCloseTo(0, 5);
  });
  it('la flecha siempre queda dentro de la pantalla', () => {
    for (let a = 0; a < Math.PI * 2; a += 0.37) {
      const f = flechaBorde([Math.cos(a) * 5, Math.sin(a) * 5, 3], F, F, W, H)!;
      expect(f.x).toBeGreaterThanOrEqual(27.9);
      expect(f.x).toBeLessThanOrEqual(W - 27.9);
      expect(f.y).toBeGreaterThanOrEqual(27.9);
      expect(f.y).toBeLessThanOrEqual(H - 27.9);
    }
  });
});

describe('margen vertical de la flecha', () => {
  it('detrás: queda por encima de la franja inferior del HUD', () => {
    const f = flechaBorde([0, 0, 5], F, F, W, H, 28, 96)!;
    expect(f.y).toBeCloseTo(H - 96, 3);
  });
});
