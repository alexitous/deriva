import { describe, expect, it } from 'vitest';
import { ControlCalidad, ESCALONES, INDICE_NIVEL, leerNivel, nivelDeIndice } from './calidad';

const correr = (c: ControlCalidad, fps: number, segundos: number) => {
  let cambios = 0;
  for (let t = 0; t < segundos; t += 1 / fps) if (c.cuadro(1 / fps)) cambios++;
  return cambios;
};

describe('calidad adaptativa', () => {
  it('los escalones degradan en orden: resolución, luego bloom y efectos, luego sombras', () => {
    const primeroSin = (f: (i: number) => boolean) => ESCALONES.findIndex((_, i) => f(i));
    const bajaRes = primeroSin((i) => ESCALONES[i].escala < 1);
    const sinBloom = primeroSin((i) => !ESCALONES[i].bloom);
    const sinSombras = primeroSin((i) => !ESCALONES[i].sombras);
    expect(bajaRes).toBeGreaterThan(0);
    expect(sinBloom).toBeGreaterThan(bajaRes);
    expect(sinSombras).toBeGreaterThan(sinBloom);
    // la resolución mínima ya se ha alcanzado antes de quitar el bloom… salvo el ajuste final del nivel bajo
    expect(ESCALONES[sinBloom].escala).toBe(Math.min(...ESCALONES.slice(0, sinBloom + 1).map((e) => e.escala)));
    for (let i = 1; i < ESCALONES.length; i++) expect(ESCALONES[i].escala).toBeLessThanOrEqual(ESCALONES[i - 1].escala);
  });

  it('los tres niveles se leen de la URL y corresponden a sus escalones', () => {
    expect(leerNivel('medio')).toBe('medio');
    expect(leerNivel('ultra')).toBeNull();
    expect(leerNivel(null)).toBeNull();
    for (const n of ['alto', 'medio', 'bajo'] as const) expect(nivelDeIndice(INDICE_NIVEL[n])).toBe(n);
    expect(ESCALONES[INDICE_NIVEL.alto].bloom).toBe(true);
    expect(ESCALONES[INDICE_NIVEL.bajo].sombras).toBe(false);
  });

  it('con fps altos no cambia nada', () => {
    const c = new ControlCalidad('alto');
    expect(correr(c, 60, 30)).toBe(0);
    expect(c.indice).toBe(0);
  });

  it('con fps bajos sostenidos baja de escalón en escalón hasta el bajo', () => {
    const c = new ControlCalidad('alto');
    // espera 3 s + 2 ventanas de 2 s = 7 s por escalón
    expect(correr(c, 30, 7.5)).toBe(1);
    expect(c.indice).toBe(1);
    correr(c, 30, 120);
    expect(c.nivel).toBe('bajo');
    expect(c.indice).toBe(ESCALONES.length - 1);
  });

  it('un bache corto no baja la calidad', () => {
    const c = new ControlCalidad('alto');
    correr(c, 60, 4);
    correr(c, 30, 1);
    correr(c, 60, 10);
    expect(c.indice).toBe(0);
  });

  it('ignora los fotogramas enormes (pestaña en segundo plano)', () => {
    const c = new ControlCalidad('medio');
    for (let i = 0; i < 100; i++) c.cuadro(1);
    expect(c.nivel).toBe('medio');
  });

  it('fijar un nivel reinicia la medida', () => {
    const c = new ControlCalidad('alto');
    correr(c, 30, 6.9);
    c.fijar('medio');
    expect(c.indice).toBe(INDICE_NIVEL.medio);
    expect(correr(c, 30, 6.9)).toBe(0);
  });
});
