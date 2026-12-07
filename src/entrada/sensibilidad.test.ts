import { describe, expect, it } from 'vitest';
import { ajustesPorDefecto, cargarAjustes, guardarAjustes, POR_DEFECTO, radianesPorPixel, RANGO, type Almacen } from './sensibilidad';

const memoria = (ini?: string): Almacen & { v: string | null } => ({
  v: ini ?? null,
  getItem() { return this.v; },
  setItem(_k, v) { this.v = v; },
});

describe('sensibilidad', () => {
  it('táctil y ratón tienen valores por defecto distintos', () => {
    expect(POR_DEFECTO.tactil).not.toBe(POR_DEFECTO.raton);
    const a = ajustesPorDefecto();
    expect(radianesPorPixel(a, 'raton')).toBe(POR_DEFECTO.raton);
    expect(radianesPorPixel(a, 'tactil')).toBe(POR_DEFECTO.tactil);
  });

  it('guarda y recupera los ajustes', () => {
    const m = memoria();
    const a = ajustesPorDefecto();
    a.sensibilidad.tactil = 2;
    a.balanceo = false;
    a.disparoAuto = false;
    guardarAjustes(m, a);
    const b = cargarAjustes(m);
    expect(b.sensibilidad.tactil).toBe(2);
    expect(b.balanceo).toBe(false);
    expect(b.disparoAuto).toBe(false);
    expect(radianesPorPixel(b, 'tactil')).toBeCloseTo(POR_DEFECTO.tactil * 2);
  });

  it('el disparo automático viene activado por defecto', () => {
    expect(ajustesPorDefecto().disparoAuto).toBe(true);
    expect(cargarAjustes(memoria(JSON.stringify({ balanceo: false }))).disparoAuto).toBe(true);
  });

  it('la sacudida de cámara viene activada por defecto y se guarda apagada', () => {
    expect(ajustesPorDefecto().sacudida).toBe(true);
    expect(cargarAjustes(memoria(JSON.stringify({ balanceo: false }))).sacudida).toBe(true);
    const m = memoria();
    const a = ajustesPorDefecto();
    a.sacudida = false;
    guardarAjustes(m, a);
    expect(cargarAjustes(m).sacudida).toBe(false);
  });

  it('ignora datos corruptos y limita los valores', () => {
    expect(cargarAjustes(memoria('{no es json'))).toEqual(ajustesPorDefecto());
    expect(cargarAjustes(null)).toEqual(ajustesPorDefecto());
    const b = cargarAjustes(memoria(JSON.stringify({ sensibilidad: { raton: 99, tactil: 'x' } })));
    expect(b.sensibilidad.raton).toBe(RANGO.max);
    expect(b.sensibilidad.tactil).toBe(1);
  });
});
