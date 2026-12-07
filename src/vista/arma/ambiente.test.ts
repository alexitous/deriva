import { describe, expect, it } from 'vitest';
import {
  cuboDeMuestras, cuboVacio, DIRECCIONES, foco, irradiancia, luminanciasCubo, luzArea, mediaCubo, sumarDireccional,
  acercarCubo, type RGB,
} from './ambiente';
import { RejillaRayos, impactoVacio } from './rayos';

describe('cubo ambiente del arma', () => {
  it('con radiancia uniforme L la irradiancia es π·L en cualquier dirección', () => {
    const rad = DIRECCIONES.map(() => [0.5, 0.25, 1] as RGB);
    const c = cuboDeMuestras(DIRECCIONES, rad);
    for (const n of [[1, 0, 0], [0, -1, 0], [0.6, 0, 0.8], [0.577, 0.577, -0.577]]) {
      const e = irradiancia(c, n);
      expect(e[0]).toBeCloseTo(Math.PI * 0.5, 2);
      expect(e[1]).toBeCloseTo(Math.PI * 0.25, 2);
      expect(e[2]).toBeCloseTo(Math.PI, 2);
    }
  });

  it('solo un cielo brillante arriba ilumina las caras que miran arriba', () => {
    const rad = DIRECCIONES.map((d) => (d[1] > 0.5 ? [1, 1, 1] : [0, 0, 0]) as RGB);
    const c = cuboDeMuestras(DIRECCIONES, rad);
    const l = luminanciasCubo(c);
    expect(l[2]).toBeGreaterThan(1); // +y
    expect(l[3]).toBe(0); // −y
    expect(l[2]).toBeGreaterThan(l[0] * 2);
  });

  it('una luz direccional da su irradiancia a la cara que la mira de frente y nada a la de detrás', () => {
    const c = sumarDireccional(cuboVacio(), [0, 1, 0], [2, 2, 2]);
    expect(irradiancia(c, [0, 1, 0])[0]).toBeCloseTo(2, 6);
    expect(irradiancia(c, [0, -1, 0])[0]).toBe(0);
    expect(irradiancia(c, [1, 0, 0])[0]).toBe(0);
    expect(mediaCubo(c)[1]).toBeCloseTo(2 / 6, 6);
  });

  it('el suavizado acerca el cubo a su objetivo', () => {
    const a = cuboVacio(), b = cuboVacio().fill(1);
    acercarCubo(a, b, 0.25);
    expect(a[7]).toBeCloseTo(0.25, 6);
    acercarCubo(a, b, 1);
    expect(a[0]).toBe(1);
  });

  it('luminaria de techo: E = L·A·cos / d² debajo de ella y nada por encima', () => {
    const dir = [0, 0, 0], e = [0, 0, 0];
    expect(luzArea([0, 0, 0], [0, 2, 0], [0, -1, 0], [50, 50, 50], 0.27, dir, e)).toBe(true);
    expect(e[0]).toBeCloseTo((50 * 0.27) / 4, 6);
    expect(dir[1]).toBeCloseTo(1, 6);
    expect(luzArea([0, 3, 0], [0, 2, 0], [0, -1, 0], [50, 50, 50], 0.27, dir, e)).toBe(false);
  });

  it('foco como el de three: intensidad / d² en el eje, nada fuera del cono ni más allá del alcance', () => {
    const dir = [0, 0, 0], e = [0, 0, 0];
    expect(foco([0, 0, -2], [0, 0, 0], [0, 0, -1], 5, [1, 0, 0], 0, 0.7, 0.8, dir, e)).toBe(true);
    expect(e[0]).toBeCloseTo(5 / 4, 6);
    expect(foco([2, 0, 0], [0, 0, 0], [0, 0, -1], 5, [1, 0, 0], 0, 0.7, 0.8, dir, e)).toBe(false);
    expect(foco([0, 0, -6], [0, 0, 0], [0, 0, -1], 5, [1, 0, 0], 5.5, 0.7, 0.8, dir, e)).toBe(false);
  });
});

describe('rejilla de rayos del nivel', () => {
  // suelo de 4 × 4 m en y = 0 (dos triángulos) y una pared en z = −1, con UV1 y color
  const suelo = {
    posiciones: [-2, 0, -2, 2, 0, -2, 2, 0, 2, -2, 0, 2],
    indices: [0, 1, 2, 0, 2, 3],
    matriz: [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1],
    uv1: [0, 0, 1, 0, 1, 1, 0, 1],
    color: [0.5, 0.5, 0.5, 0.5, 0.5, 0.5, 0.5, 0.5, 0.5, 0.5, 0.5, 0.5],
  };
  // pared desplazada con la matriz (traslación z = −1)
  const pared = {
    posiciones: [-2, 0, 0, 2, 0, 0, 2, 2, 0, -2, 2, 0],
    indices: [0, 1, 2, 0, 2, 3],
    matriz: [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, -1, 1],
  };
  const r = new RejillaRayos([suelo, pared], 0.5);

  it('encuentra el primer impacto, su malla, su UV1 interpolada y su color', () => {
    const h = r.rayo(1, 1, 1, 0, -1, 0, 10, impactoVacio());
    expect(h).not.toBeNull();
    expect(h!.t).toBeCloseTo(1, 5);
    expect(h!.malla).toBe(0);
    expect(h!.u).toBeCloseTo(0.75, 5);
    expect(h!.v).toBeCloseTo(0.75, 5);
    expect(h!.color[0]).toBeCloseTo(0.5, 5);
    expect(Math.abs(h!.normal[1])).toBeCloseTo(1, 5);
  });

  it('respeta la matriz de la malla y el orden de los impactos', () => {
    const h = r.rayo(0, 1, 1, 0, 0, -1, 10, impactoVacio());
    expect(h!.malla).toBe(1);
    expect(h!.t).toBeCloseTo(2, 5);
    expect(h!.color).toEqual([1, 1, 1]);
  });

  it('no encuentra nada más allá de far ni fuera de la rejilla', () => {
    expect(r.rayo(0, 1, 1, 0, 0, -1, 1.5, impactoVacio())).toBeNull();
    expect(r.rayo(0, 1, 1, 0, 1, 0, 10, impactoVacio())).toBeNull();
    expect(r.rayo(10, 10, 10, 1, 0, 0, 10, impactoVacio())).toBeNull();
  });

  it('acierta igual desde fuera de la rejilla y en diagonal', () => {
    const d = [0.3, -1, -0.2], l = Math.hypot(...d);
    const h = r.rayo(-0.5, 5, 0.5, d[0] / l, d[1] / l, d[2] / l, 20, impactoVacio());
    expect(h!.malla).toBe(0);
    expect(h!.t).toBeCloseTo(5 * l, 4);
  });
});
