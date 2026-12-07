import { describe, expect, it } from 'vitest';
import { aLocal, atenuacionColoso, DIST_MAX_COLOSO, MAX_ALABEO, MAX_DESPLAZAMIENTO, Sacudida } from './sacudida';

describe('sacudida de cámara', () => {
  it('un impulso desplaza la cámara y el muelle la devuelve a reposo', () => {
    const s = new Sacudida(1);
    s.impulso(1, [0, -1, 0]);
    let pico = 0;
    for (let i = 0; i < 6; i++) { s.paso(1 / 60); pico = Math.max(pico, s.magnitud); }
    expect(pico).toBeGreaterThan(0.01);
    expect(pico).toBeLessThanOrEqual(MAX_DESPLAZAMIENTO * Math.sqrt(3) + MAX_ALABEO);
    for (let i = 0; i < 90; i++) s.paso(1 / 60);
    expect(s.magnitud).toBe(0);
  });

  it('amortiguado: no se acumula sin límite con muchos golpes seguidos', () => {
    const s = new Sacudida(2);
    for (let i = 0; i < 200; i++) { s.impulso(1); s.paso(1 / 60); }
    const d = s.desplazamiento;
    expect(Math.abs(d.x)).toBeLessThanOrEqual(MAX_DESPLAZAMIENTO);
    expect(Math.abs(d.alabeo)).toBeLessThanOrEqual(MAX_ALABEO);
  });

  it('el retroceso del disparo es muy leve (menos de 5 mm)', () => {
    const s = new Sacudida(3);
    s.impulso(0.05, [0, 0, 1], 0.1);
    let pico = 0;
    for (let i = 0; i < 20; i++) { s.paso(1 / 60); pico = Math.max(pico, s.magnitud); }
    expect(pico).toBeGreaterThan(0);
    expect(pico).toBeLessThan(0.005);
  });

  it('apagada no acepta impulsos y al apagarla se queda quieta', () => {
    const s = new Sacudida(4);
    s.impulso(1);
    s.paso(1 / 60);
    expect(s.magnitud).toBeGreaterThan(0);
    s.activa = false;
    expect(s.magnitud).toBe(0);
    s.impulso(1);
    s.paso(1 / 60);
    expect(s.magnitud).toBe(0);
  });

  it('la sacudida del coloso se atenúa con la distancia y es nula a más de 12 m', () => {
    expect(atenuacionColoso(0)).toBe(1);
    expect(atenuacionColoso(3)).toBeGreaterThan(atenuacionColoso(6));
    expect(atenuacionColoso(DIST_MAX_COLOSO)).toBe(0);
    expect(atenuacionColoso(15, 20)).toBe(0);
    expect(atenuacionColoso(8, 7)).toBe(0);
  });

  it('pasa direcciones del mundo a ejes de la cámara', () => {
    // mirando a -Z: +X es la derecha y +Z es atrás
    expect(aLocal([1, 0, 0], 0).map((v) => +v.toFixed(6) + 0)).toEqual([1, 0, 0]);
    expect(aLocal([0, 0, 1], 0).map((v) => +v.toFixed(6) + 0)).toEqual([0, 0, 1]);
    // mirando a -X (yaw = π/2): -Z es la derecha
    expect(aLocal([0, 0, -1], Math.PI / 2).map((v) => +v.toFixed(6) + 0)).toEqual([1, 0, 0]);
  });
});
