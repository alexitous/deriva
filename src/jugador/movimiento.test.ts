import { describe, expect, it } from 'vitest';
import {
  ACELERACION, aproximar, balanceo, ControlSalto, decidirAgachado, direccionMundo, velocidadMaxima,
  VEL_AGACHADO, VEL_ANDAR, VEL_CORRER, AMP_BALANCEO_VERTICAL,
} from './movimiento';

describe('direccionMundo', () => {
  it('con yaw 0 adelante es -Z y derecha es +X', () => {
    const a = direccionMundo(0, 1, 0);
    expect(a[0]).toBeCloseTo(0); expect(a[1]).toBeCloseTo(-1);
    const d = direccionMundo(1, 0, 0);
    expect(d[0]).toBeCloseTo(1); expect(d[1]).toBeCloseTo(0);
  });
  it('yaw positivo gira a la izquierda: adelante pasa a -X', () => {
    const a = direccionMundo(0, 1, Math.PI / 2);
    expect(a[0]).toBeCloseTo(-1); expect(a[1]).toBeCloseTo(0);
  });
});

describe('velocidades', () => {
  it('correr > andar > agachado', () => {
    expect(velocidadMaxima(false, true)).toBe(VEL_CORRER);
    expect(velocidadMaxima(false, false)).toBe(VEL_ANDAR);
    expect(velocidadMaxima(true, true)).toBe(VEL_AGACHADO);
    expect(VEL_CORRER).toBeGreaterThan(VEL_ANDAR);
    expect(VEL_ANDAR).toBeGreaterThan(VEL_AGACHADO);
  });
});

describe('aproximar', () => {
  it('acelera de forma gradual, no instantánea', () => {
    const v = aproximar([0, 0], [0, -VEL_ANDAR], 1 / 60, true);
    expect(Math.hypot(...v)).toBeCloseTo(ACELERACION / 60);
    expect(Math.hypot(...v)).toBeLessThan(VEL_ANDAR);
  });
  it('alcanza la velocidad objetivo y no se pasa', () => {
    let v: [number, number] = [0, 0];
    for (let i = 0; i < 60; i++) v = aproximar(v, [VEL_ANDAR, 0], 1 / 60, true);
    expect(v[0]).toBeCloseTo(VEL_ANDAR);
  });
  it('frena en menos tiempo del que tarda en acelerar y llega a cero', () => {
    let v: [number, number] = [VEL_CORRER, 0];
    let n = 0;
    while (Math.hypot(...v) > 0 && n < 600) { v = aproximar(v, [0, 0], 1 / 60, true); n++; }
    let w: [number, number] = [0, 0];
    let m = 0;
    while (Math.hypot(...w) < VEL_CORRER - 1e-9 && m < 600) { w = aproximar(w, [VEL_CORRER, 0], 1 / 60, true); m++; }
    expect(n).toBeLessThan(m);
    expect(Math.hypot(...v)).toBe(0);
  });
  it('en el aire cambia mucho más despacio', () => {
    const suelo = aproximar([0, 0], [5, 0], 0.1, true);
    const aire = aproximar([0, 0], [5, 0], 0.1, false);
    expect(aire[0]).toBeLessThan(suelo[0]);
  });
});

describe('decidirAgachado', () => {
  it('se agacha al pedirlo', () => {
    expect(decidirAgachado(false, true, () => true)).toBe(true);
  });
  it('se levanta si cabe', () => {
    expect(decidirAgachado(true, false, () => true)).toBe(false);
  });
  it('no se levanta si hay techo encima', () => {
    expect(decidirAgachado(true, false, () => false)).toBe(true);
  });
  it('de pie y sin pedirlo no consulta el techo', () => {
    let consultas = 0;
    decidirAgachado(false, false, () => { consultas++; return true; });
    expect(consultas).toBe(0);
  });
});

describe('ControlSalto', () => {
  it('salta en el suelo al pulsar', () => {
    expect(new ControlSalto().actualizar(1 / 60, true, true)).toBe(true);
  });
  it('no salta en el aire sin tiempo de gracia', () => {
    const c = new ControlSalto();
    for (let i = 0; i < 20; i++) c.actualizar(1 / 60, false, false);
    expect(c.actualizar(1 / 60, false, true)).toBe(false);
  });
  it('tiempo coyote: salta justo después de dejar el suelo', () => {
    const c = new ControlSalto();
    c.actualizar(1 / 60, true, false);
    c.actualizar(1 / 60, false, false);
    expect(c.actualizar(1 / 60, false, true)).toBe(true);
  });
  it('recuerda una pulsación hecha justo antes de aterrizar', () => {
    const c = new ControlSalto();
    c.actualizar(1 / 60, false, true);
    expect(c.actualizar(1 / 60, true, false)).toBe(true);
  });
  it('no salta dos veces con una pulsación', () => {
    const c = new ControlSalto();
    expect(c.actualizar(1 / 60, true, true)).toBe(true);
    expect(c.actualizar(1 / 60, false, false)).toBe(false);
    expect(c.actualizar(1 / 60, true, false)).toBe(false);
  });
});

describe('balanceo', () => {
  it('sin intensidad no mueve la cámara', () => {
    const b = balanceo(1.3, 0);
    expect(Math.abs(b[0])).toBe(0); expect(Math.abs(b[1])).toBe(0);
  });
  it('es pequeño y acotado', () => {
    for (let f = 0; f < 20; f += 0.1) {
      const b = balanceo(f, 1);
      expect(Math.abs(b[0])).toBeLessThanOrEqual(0.03);
      expect(Math.abs(b[1])).toBeLessThanOrEqual(AMP_BALANCEO_VERTICAL + 1e-9);
    }
  });
});
