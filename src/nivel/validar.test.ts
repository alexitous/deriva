import { describe, expect, it } from 'vitest';
import estacion from './estacion.json';
import type { DatosNivel } from './tipos';
import { validarNivel } from './validar';

const base = () => structuredClone(estacion) as unknown as DatosNivel;

describe('validarNivel', () => {
  it('el nivel provisional es válido', () => {
    expect(validarNivel(base())).toEqual([]);
  });

  it('detecta inicio fuera de limites', () => {
    const n = base();
    n.inicio.pos = [100, 0, 0];
    expect(validarNivel(n)).toContain('inicio fuera de limites');
  });

  it('detecta cajas con min >= max', () => {
    const n = base();
    n.colisiones.push({ min: [0, 0, 0], max: [0, 1, 1] });
    expect(validarNivel(n).some((m) => m.startsWith('colisiones['))).toBe(true);
  });

  it('detecta limites invertidos', () => {
    const n = base();
    n.limites = { min: [1, 1, 1], max: [0, 2, 2] };
    expect(validarNivel(n).some((m) => m.startsWith('limites'))).toBe(true);
  });

  it('detecta colores de luz fuera de rango', () => {
    const n = base();
    n.luces[0].color = [2, 0, 0];
    expect(validarNivel(n).some((m) => m.startsWith('luces[0]'))).toBe(true);
  });

  it('el nivel real tiene suelo bajo el punto de inicio', () => {
    const n = base();
    const [x, y, z] = n.inicio.pos;
    const hay = n.colisiones.some(
      (c) => x >= c.min[0] && x <= c.max[0] && z >= c.min[2] && z <= c.max[2] && Math.abs(c.max[1] - y) < 0.05,
    );
    expect(hay).toBe(true);
  });
});
