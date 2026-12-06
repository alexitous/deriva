import { describe, expect, it } from 'vitest';
import { CampoFlujo, INALCANZABLE } from './flujo';
import { nivelSalaPasillo } from './nivelPrueba';
import { Rejilla } from './rejilla';

const nueva = () => new Rejilla(nivelSalaPasillo(), { radio: 0.3, altura: 0.45 });

describe('rejilla transitable', () => {
  it('tiene el tamaño de los límites con celdas de 0,4 m', () => {
    const r = nueva();
    expect(r.ancho).toBe(50);
    expect(r.fondo).toBe(50);
  });

  it('marca la sala, el pasillo y la puerta como transitables', () => {
    const r = nueva();
    expect(r.esTransitable(-5, 5)).toBe(true); // sala
    expect(r.esTransitable(0.2, -5)).toBe(true); // pasillo
    expect(r.esTransitable(0.2, 0.05)).toBe(true); // puerta
    expect(r.sueloEn(-5, 5)).toBe(0);
  });

  it('marca paredes y la columna, ensanchadas con el radio del dron', () => {
    const r = nueva();
    expect(r.esTransitable(5, 0)).toBe(false); // pared de la sala
    expect(r.esTransitable(5, 0.3)).toBe(false); // a 0,2 m de la pared: no cabe
    expect(r.esTransitable(5.2, 0.6)).toBe(true); // a 0,5 m: cabe
    expect(r.esTransitable(-1.1, -5)).toBe(false); // pared del pasillo
    expect(r.esTransitable(2.6, 3.4)).toBe(false); // dentro de la columna
    expect(r.esTransitable(3.4, 3.4)).toBe(true); // a 0,4 m de la columna
    expect(r.esTransitable(-9.8, 5)).toBe(false); // muro exterior
  });

  it('marca el hueco del suelo como no transitable y sin suelo', () => {
    const r = nueva();
    expect(r.esTransitable(7, 7)).toBe(false);
    expect(r.sueloEn(7, 7)).toBe(-Infinity);
    expect(r.esTransitable(5.4, 7)).toBe(true);
  });

  it('las zonas fuera de los límites no existen', () => {
    const r = nueva();
    expect(r.indice(11, 0)).toBe(-1);
    expect(r.esTransitable(0, -11)).toBe(false);
  });

  it('línea de visión: libre en la sala, cortada por paredes y columna, libre por la puerta', () => {
    const r = nueva();
    expect(r.lineaVision(-5, 5, 5, 5)).toBe(true);
    expect(r.lineaVision(-5, 5, -5, -5)).toBe(false); // pared
    expect(r.lineaVision(2.5, 6, 2.5, 1)).toBe(false); // columna
    expect(r.lineaVision(0.2, 4, 0.2, -6)).toBe(true); // por la puerta al pasillo
  });

  it('resolverCirculo saca un punto de dentro de una caja', () => {
    const r = nueva();
    const p: [number, number, number] = [2.9, 0, 3.5];
    r.resolverCirculo(p, 0.3, 0);
    expect(p[0]).toBeGreaterThanOrEqual(3.3 - 1e-5);
  });
});

describe('campo de flujo', () => {
  it('lleva de la sala al fondo del pasillo pasando por la puerta', () => {
    const r = nueva();
    const f = new CampoFlujo(r);
    f.actualizar(0, 0.2, -8);
    let c = r.indice(-6, 6);
    let pasos = 0;
    let porPuerta = false;
    while (c !== f.destino && pasos < 500) {
      c = f.siguiente(c);
      expect(c).toBeGreaterThanOrEqual(0);
      if (Math.abs(r.centroZ(c)) < 0.2) {
        porPuerta = true;
        expect(Math.abs(r.centroX(c))).toBeLessThan(1);
      }
      pasos++;
    }
    expect(c).toBe(f.destino);
    expect(porPuerta).toBe(true);
  });

  it('las celdas desconectadas quedan inalcanzables', () => {
    const r = nueva();
    const f = new CampoFlujo(r);
    f.actualizar(0, -5, 5);
    expect(f.dist[r.indice(-5, -5)]).toBe(INALCANZABLE); // fuera del pasillo, al otro lado de la pared
  });

  it('solo recalcula al cambiar de celda y como mucho cada intervalo', () => {
    const r = nueva();
    const f = new CampoFlujo(r, 0.25);
    expect(f.actualizar(1 / 60, -5, 5)).toBe(true);
    expect(f.actualizar(1 / 60, -5.05, 5.05)).toBe(false); // misma celda
    let n = 0;
    // Cambia de celda en cada paso durante 1 s: como mucho 4 recálculos.
    for (let i = 0; i < 60; i++) if (f.actualizar(1 / 60, -5 + i * 0.1, 5)) n++;
    expect(n).toBeGreaterThanOrEqual(3);
    expect(n).toBeLessThanOrEqual(4);
  });
});

describe('con el nivel real', () => {
  it('estacion.json da una rejilla con la zona de inicio transitable y conectada', async () => {
    const nivel = (await import('../../nivel/estacion.json')).default as unknown as import('../../nivel/tipos').DatosNivel;
    const r = new Rejilla(nivel, { radio: 0.3, altura: 0.45 });
    const [x, , z] = nivel.inicio.pos;
    const ini = r.transitableCercana(r.indice(x, z));
    expect(ini).toBeGreaterThanOrEqual(0);
    const f = new CampoFlujo(r);
    f.actualizar(0, x, z);
    let alcanzables = 0;
    for (let i = 0; i < f.dist.length; i++) if (f.dist[i] !== INALCANZABLE) alcanzables++;
    expect(alcanzables).toBeGreaterThan(100);
  });
});
