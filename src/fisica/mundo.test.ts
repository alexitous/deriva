import { describe, expect, it } from 'vitest';
import { Mundo } from './mundo';
import { Jugador } from '../jugador/jugador';
import { EntradaJugador } from '../entrada/entrada';
import type { DatosNivel } from '../nivel/tipos';

/** Suelo, una pared al fondo (z = -5), un escalón y un techo bajo en una zona. */
function nivel(extra: DatosNivel['colisiones']): DatosNivel {
  return {
    version: 1,
    inicio: { pos: [0, 0, 0], yaw: 0 },
    limites: { min: [-10, 0, -10], max: [10, 4, 10] },
    colisiones: [
      { min: [-10, -1, -10], max: [10, 0, 10] },
      { min: [-10, 0, -5.5], max: [10, 3, -5] },
      ...extra,
    ],
    luces: [], sondas: [], lightmap: { archivo: 'l.webp', k: 4 }, materiales: {},
  } as unknown as DatosNivel;
}

async function crear(extra: DatosNivel['colisiones'], pies: [number, number, number] = [0, 0, 0]) {
  const mundo = await Mundo.crear(nivel(extra));
  const j = new Jugador(mundo.crearCapsula(pies));
  const e = new EntradaJugador();
  const correr = (s: number) => { for (let i = 0; i < s * 60; i++) j.paso(1 / 60, e); };
  correr(0.5);
  return { j, e, correr };
}

describe('jugador con física', () => {
  it('sube un escalón de 0,3 m', async () => {
    const { j, e } = await crear([{ min: [-10, 0, -3], max: [10, 0.3, -2] }]);
    e.manual.z = 1;
    let max = 0;
    for (let i = 0; i < 90; i++) { j.paso(1 / 60, e); max = Math.max(max, j.pos[1]); }
    expect(max).toBeGreaterThan(0.2);
    expect(j.pos[2]).toBeLessThan(-3);
  });

  it('no sube un obstáculo de 0,6 m', async () => {
    const { j, e, correr } = await crear([{ min: [-10, 0, -3], max: [10, 0.6, -2] }]);
    e.manual.z = 1;
    correr(1.5);
    expect(j.pos[1]).toBeLessThan(0.05);
    expect(j.pos[2]).toBeGreaterThan(-2);
  });

  it('se desliza por una pared en diagonal sin quedarse enganchado', async () => {
    const { j, e, correr } = await crear([], [0, 0, -4]);
    e.yaw = Math.PI / 4; // adelante apunta hacia -X y -Z; la pared del fondo bloquea -Z
    e.manual.z = 1;
    correr(1);
    expect(j.pos[0]).toBeLessThan(-1.5);
    expect(j.pos[2]).toBeGreaterThan(-4.7);
  });

  it('salta y vuelve al suelo', async () => {
    const { j, e, correr } = await crear([]);
    e.pedirSalto();
    let max = 0;
    for (let i = 0; i < 120; i++) { j.paso(1 / 60, e); max = Math.max(max, j.pos[1]); }
    expect(max).toBeGreaterThan(0.6);
    expect(max).toBeLessThan(1.3);
    correr(0.5);
    expect(j.pos[1]).toBeCloseTo(0, 1);
    expect(j.enSuelo).toBe(true);
  });

  it('agachado baja la cápsula y no se levanta con techo encima', async () => {
    const { j, e, correr } = await crear([{ min: [-10, 1.4, -10], max: [10, 3, 10] }]);
    e.manual.agachar = true;
    correr(0.5);
    expect(j.agachado).toBe(true);
    expect(j.ojos[1]).toBeCloseTo(1.0, 1);
    e.manual.agachar = false;
    correr(0.5);
    expect(j.agachado).toBe(true); // techo a 1,4 m: no cabe de pie
  });

  it('se levanta si no hay techo', async () => {
    const { j, e, correr } = await crear([]);
    e.manual.agachar = true;
    correr(0.5);
    e.manual.agachar = false;
    correr(0.5);
    expect(j.agachado).toBe(false);
    expect(j.ojos[1]).toBeCloseTo(1.65, 1);
  });
});
