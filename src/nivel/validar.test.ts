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

  it('el nivel provisional tiene sala y pasillo con las medidas pedidas', () => {
    const n = base();
    const l = n.limites;
    expect(l.max[1] - l.min[1]).toBe(3);
    // Sala de 8 m de ancho (entre las paredes interiores x = ±4).
    expect(n.colisiones.some((c) => c.max[0] === -4 && c.min[0] === -4.5)).toBe(true);
    // Pasillo de 2,5 m de ancho (paredes interiores x = ±1,25), 12 m de largo (z -15..-3).
    expect(n.colisiones.some((c) => c.max[0] === -1.25 && c.min[2] === -15.5)).toBe(true);
  });
});
