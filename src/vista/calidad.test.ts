import { describe, expect, it } from 'vitest';
import {
  calidadInicial, ControlCalidad, ESCALONES, INDICE_NIVEL, leerGuardada, leerModo, leerNivel, nivelDeIndice, rangoNivel,
} from './calidad';

const correr = (c: ControlCalidad, fps: number, segundos: number) => {
  let cambios = 0;
  for (let t = 0; t < segundos; t += 1 / fps) if (c.cuadro(1 / fps)) cambios++;
  return cambios;
};

/** Segundos hasta que el control deja de estar en `alto` con fps constantes. */
const tiempoHasta = (c: ControlCalidad, fps: number, cond: () => boolean, max = 120) => {
  let t = 0;
  while (!cond() && t < max) { c.cuadro(1 / fps); t += 1 / fps; }
  return t;
};

describe('escalones de calidad', () => {
  it('degradan en orden: resolución y MSAA, luego sombreador medio, sin posprocesado, sombreador bajo y resolución dinámica', () => {
    for (let i = 1; i < ESCALONES.length; i++) expect(ESCALONES[i].escala).toBeLessThanOrEqual(ESCALONES[i - 1].escala);
    // MSAA solo en alto
    ESCALONES.forEach((e, i) => { if (e.msaa > 0) expect(nivelDeIndice(i)).toBe('alto'); });
    // cada nivel usa su sombreador
    ESCALONES.forEach((e, i) => expect(e.sombreador).toBe(nivelDeIndice(i)));
    // en medio bloom reducido o nada; en bajo sin búfer intermedio
    for (let i = INDICE_NIVEL.medio; i < INDICE_NIVEL.bajo; i++) expect(!ESCALONES[i].bloom || ESCALONES[i].bloomReducido).toBe(true);
    for (let i = INDICE_NIVEL.bajo; i < ESCALONES.length; i++) expect(ESCALONES[i].post).toBe(false);
    // la resolución dinámica baja hasta la mitad de la del nivel bajo
    const ultimo = ESCALONES[ESCALONES.length - 1];
    expect(ultimo.escala).toBeCloseTo(ESCALONES[INDICE_NIVEL.bajo].escala * 0.5, 3);
  });

  it('los niveles se leen de la URL y corresponden a sus escalones', () => {
    expect(leerNivel('medio')).toBe('medio');
    expect(leerNivel('ultra')).toBeNull();
    expect(leerNivel(null)).toBeNull();
    expect(leerModo('auto')).toBe('auto');
    for (const n of ['alto', 'medio', 'bajo'] as const) {
      expect(nivelDeIndice(INDICE_NIVEL[n])).toBe(n);
      const [a, b] = rangoNivel(n);
      for (let i = a; i <= b; i++) expect(nivelDeIndice(i)).toBe(n);
    }
    expect(ESCALONES[INDICE_NIVEL.alto].bloom).toBe(true);
    expect(ESCALONES[INDICE_NIVEL.bajo].sombras).toBe(false);
  });
});

describe('calidad inicial', () => {
  it('móviles con GPU modesta empiezan en bajo; los de escritorio en alto', () => {
    expect(calidadInicial({ tactil: true, gpu: 'Mali-G52 MC2' })).toBe('bajo');
    expect(calidadInicial({ tactil: true, gpu: 'Adreno (TM) 610' })).toBe('bajo');
    expect(calidadInicial({ tactil: true, gpu: 'PowerVR Rogue GE8320' })).toBe('bajo');
    expect(calidadInicial({ tactil: true, gpu: '' })).toBe('bajo');
    expect(calidadInicial({ tactil: true, gpu: 'Adreno (TM) 740' })).toBe('medio');
    expect(calidadInicial({ tactil: true, gpu: 'Adreno (TM) 740', memoria: 4 })).toBe('bajo');
    expect(calidadInicial({ tactil: false, gpu: 'ANGLE (NVIDIA GeForce RTX 3060)' })).toBe('alto');
    expect(calidadInicial({ tactil: false, gpu: 'ANGLE (Google, Vulkan 1.3.0 (SwiftShader Device))' })).toBe('bajo');
  });

  it('lo guardado se valida', () => {
    expect(leerGuardada('{"modo":"auto","indice":6}')).toEqual({ modo: 'auto', indice: 6 });
    expect(leerGuardada('{"modo":"medio"}')).toEqual({ modo: 'medio' });
    expect(leerGuardada('{"modo":"auto","indice":99}')).toEqual({ modo: 'auto' });
    expect(leerGuardada('{"modo":"ultra"}')).toBeNull();
    expect(leerGuardada('basura')).toBeNull();
    expect(leerGuardada(null)).toBeNull();
  });
});

describe('control adaptativo', () => {
  it('con fps altos no cambia nada', () => {
    const c = new ControlCalidad('alto');
    expect(correr(c, 60, 30)).toBe(0);
    expect(c.indice).toBe(0);
  });

  it('con 7 fps en alto llega a bajo en pocos segundos (no en 35)', () => {
    const c = new ControlCalidad('alto');
    const t = tiempoHasta(c, 7, () => c.nivel === 'bajo');
    expect(c.nivel).toBe('bajo');
    expect(t).toBeLessThan(8);
  });

  it('con fps algo bajos sostenidos baja de escalón en escalón hasta el último', () => {
    const c = new ControlCalidad('alto');
    // espera 2 s + 2 ventanas de 1 s = 4 s por escalón
    expect(correr(c, 40, 4.5)).toBe(1);
    expect(c.indice).toBe(1);
    correr(c, 40, 120);
    expect(c.nivel).toBe('bajo');
    expect(c.indice).toBe(ESCALONES.length - 1);
  });

  it('un bache corto no baja la calidad', () => {
    const c = new ControlCalidad('alto');
    correr(c, 60, 4);
    correr(c, 40, 0.9);
    correr(c, 60, 10);
    expect(c.indice).toBe(0);
  });

  it('sube con histéresis cuando sobran fps durante 10 s', () => {
    const c = new ControlCalidad('bajo');
    c.irA(ESCALONES.length - 1);
    correr(c, 60, 11);
    expect(c.indice).toBe(ESCALONES.length - 1);
    correr(c, 60, 2);
    expect(c.indice).toBe(ESCALONES.length - 2);
    // a 52 fps (por encima del mínimo, por debajo de la holgura) se queda donde está
    const i = c.indice;
    correr(c, 52, 60);
    expect(c.indice).toBe(i);
  });

  it('una subida que no aguanta hace esperar el doble la siguiente', () => {
    const c = new ControlCalidad('bajo');
    c.irA(6);
    correr(c, 60, 12.5); // sube a 5
    expect(c.indice).toBe(5);
    correr(c, 40, 4.5); // no aguanta: vuelve a 6
    expect(c.indice).toBe(6);
    expect(c.esperaSubida).toBe(20);
    correr(c, 60, 15);
    expect(c.indice).toBe(6);
    correr(c, 60, 10);
    expect(c.indice).toBe(5);
  });

  it('ignora los fotogramas enormes (pestaña en segundo plano)', () => {
    const c = new ControlCalidad('medio');
    for (let i = 0; i < 100; i++) c.cuadro(1);
    expect(c.nivel).toBe('medio');
  });

  it('fijar un nivel reinicia la medida; con límite no sale de su nivel', () => {
    const c = new ControlCalidad('alto');
    correr(c, 40, 3.9);
    c.fijar('medio');
    expect(c.indice).toBe(INDICE_NIVEL.medio);
    expect(correr(c, 40, 3.9)).toBe(0);
    c.fijar('medio', true);
    correr(c, 10, 60);
    expect(c.nivel).toBe('medio');
    c.fijar('alto', true);
    correr(c, 60, 60);
    expect(c.indice).toBe(0);
  });
});
