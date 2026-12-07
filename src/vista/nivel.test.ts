import { describe, expect, it } from 'vitest';
import datos from '../nivel/estacion.json';
import type { DatosNivel } from '../nivel/tipos';
import { distCaja, elegirParpadeo, empaquetarSucAv, indiceAveriada, lecturasPorPixel, nivelesAtlas } from './nivel';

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

  it('lecturas de textura por píxel según el sombreador', () => {
    expect(lecturasPorPixel(4)).toEqual([6, 12]);
    expect(lecturasPorPixel(9)).toEqual([6, 12]);
    expect(lecturasPorPixel(0)).toEqual([4, 4]);
    expect(lecturasPorPixel(4, 'medio')).toEqual([6, 6]);
    expect(lecturasPorPixel(4, 'bajo')).toEqual([4, 4]);
  });

  it('los atlas cortan sus mipmaps donde el filtrado aún no sale de la celda', () => {
    expect(nivelesAtlas(1024)).toBe(4); // 1024, 512, 256, 128
    expect(nivelesAtlas(512)).toBe(3);
  });

  it('distancia a una caja: negativa dentro, euclídea fuera', () => {
    const c = { min: [0, 0, 0] as [number, number, number], max: [2, 2, 2] as [number, number, number] };
    expect(distCaja([1, 1, 1], c)).toBeCloseTo(-1);
    expect(distCaja([5, 1, 1], c)).toBeCloseTo(3);
    expect(distCaja([3, 3, 1], c)).toBeCloseTo(Math.SQRT2);
  });
});
