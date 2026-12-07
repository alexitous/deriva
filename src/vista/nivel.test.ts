import { describe, expect, it } from 'vitest';
import datos from '../nivel/estacion.json';
import type { DatosNivel } from '../nivel/tipos';
import { elegirParpadeo, empaquetarSucAv, indiceAveriada, lecturasPorPixel } from './nivel';

const nivel = datos as unknown as DatosNivel;

describe('carga del nivel', () => {
  it('la luminaria averiada del JSON es la que elegía elegirParpadeo', () => {
    const i = indiceAveriada(nivel);
    expect(nivel.luces[i].averiada).toBe(true);
    expect(i).toBe(elegirParpadeo(nivel));
    const sin = { ...nivel, luces: nivel.luces.map((l) => ({ ...l, averiada: undefined })) };
    expect(indiceAveriada(sin)).toBe(elegirParpadeo(nivel));
  });

  it('suciedad y averiada se empaquetan en una textura: R, G de la suciedad y B = máximo de la averiada', () => {
    const suc = new Uint8ClampedArray([200, 30, 200, 255, 255, 0, 255, 255]);
    const av = new Uint8ClampedArray([10, 20, 30, 255, 0, 0, 0, 255]);
    expect([...empaquetarSucAv(suc, av, 2)]).toEqual([200, 30, 30, 255, 255, 0, 0, 255]);
    // sin suciedad: limpio y sin desgaste; sin averiada: sin luz
    expect([...empaquetarSucAv(null, null, 1)]).toEqual([255, 0, 0, 255]);
  });

  it('lecturas de textura por píxel: cuatro fijas más las sondas que pesan', () => {
    expect(lecturasPorPixel(4)).toEqual([5, 8]);
    expect(lecturasPorPixel(9)).toEqual([5, 8]);
    expect(lecturasPorPixel(0)).toEqual([4, 4]);
  });
});
