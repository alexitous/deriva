import { describe, expect, it } from 'vitest';
import { duracionVuelo, Marcha, zancada, type ConfigMarcha, type Raiz, type V3 } from './marcha';

const ESC = 1.35;
const cfg: ConfigMarcha = {
  neutros: [[-0.24, -0.17], [0.24, -0.17], [-0.28, 0.02], [0.28, 0.02], [-0.24, 0.2], [0.24, 0.2]],
  escala: ESC,
  zancadaMax: 0.24,
  grupos: [[0, 3, 4], [1, 2, 5]],
};
const DT = 1 / 60;

/** Recorre una trayectoria y devuelve el mayor desplazamiento de un pie apoyado entre pasos. */
function recorrer(m: Marcha, r: Raiz, pasos: number, vel: (k: number) => [number, number], giro = 0) {
  let deslizamiento = 0, errorMax = 0;
  const antes: (V3 | null)[] = m.pies.map(() => null);
  const n: V3 = [0, 0, 0];
  for (let k = 0; k < pasos; k++) {
    const v = vel(k);
    r.x += v[0] * DT;
    r.z += v[1] * DT;
    r.yaw += giro * DT;
    m.paso(DT, r, v);
    m.pies.forEach((p, i) => {
      const a = antes[i];
      if (p.apoyado && a) deslizamiento = Math.max(deslizamiento, Math.hypot(p.pos[0] - a[0], p.pos[1] - a[1], p.pos[2] - a[2]));
      antes[i] = p.apoyado ? [...p.pos] as V3 : null;
      if (!p.apoyado) return;
      m.neutroMundo(i, r, n);
      errorMax = Math.max(errorMax, Math.hypot(p.pos[0] - n[0], p.pos[2] - n[2]));
    });
  }
  return { deslizamiento, errorMax };
}

describe('marcha en trípode', () => {
  it('quieto no da pasos', () => {
    const r: Raiz = { x: 0, y: 0, z: 0, yaw: 0 };
    const m = new Marcha(cfg);
    m.colocar(r);
    recorrer(m, r, 120, () => [0, 0]);
    expect(m.pasos).toBe(0);
    expect(m.pies.every((p) => p.apoyado)).toBe(true);
  });

  it('los pies apoyados no patinan y no se alejan más de lo que permiten las patas', () => {
    for (const v of [0.5, 2, 5]) {
      const r: Raiz = { x: 0, y: 0, z: 0, yaw: 0 };
      const m = new Marcha(cfg);
      m.colocar(r);
      // arranca con la aceleración del reptador (18 m/s²)
      const res = recorrer(m, r, 240, (k) => [0, -Math.min(v, 18 * k * DT)]);
      expect(res.deslizamiento).toBe(0);
      expect(res.errorMax).toBeLessThan(cfg.zancadaMax * 0.5 * 1.1);
    }
  });

  it('girando sobre sí mismo recoloca los pies', () => {
    const r: Raiz = { x: 0, y: 0, z: 0, yaw: 0 };
    const m = new Marcha(cfg);
    m.colocar(r);
    const res = recorrer(m, r, 120, () => [0, 0], 3);
    expect(m.pasos).toBeGreaterThan(2);
    expect(res.deslizamiento).toBe(0);
    expect(res.errorMax).toBeLessThan(cfg.zancadaMax * 0.5 * 1.1);
  });

  it('los trípodes se alternan y nunca están los dos en el aire', () => {
    const r: Raiz = { x: 0, y: 0, z: 0, yaw: 0 };
    const m = new Marcha(cfg);
    m.colocar(r);
    let ambos = false;
    for (let k = 0; k < 200; k++) {
      const v = Math.min(2, 18 * k * DT);
      r.z -= v * DT;
      m.paso(DT, r, [0, -v]);
      const enAire = (g: readonly number[]) => g.some((i) => !m.pies[i].apoyado);
      if (enAire(cfg.grupos[0]) && enAire(cfg.grupos[1])) ambos = true;
    }
    expect(ambos).toBe(false);
    expect(m.pasos).toBeGreaterThan(6);
  });

  it('la cadencia sigue a la velocidad', () => {
    const cadencia = (v: number) => {
      const r: Raiz = { x: 0, y: 0, z: 0, yaw: 0 };
      const m = new Marcha(cfg);
      m.colocar(r);
      recorrer(m, r, 30, (k) => [0, -Math.min(v, 18 * k * DT)]);
      const p0 = m.pasos;
      recorrer(m, r, 180, () => [0, -v]);
      return (m.pasos - p0) / 3;
    };
    const c1 = cadencia(1), c3 = cadencia(3), c5 = cadencia(5);
    expect(c1).toBeGreaterThan(1);
    expect(c3).toBeGreaterThan(c1 * 1.3);
    expect(c5).toBeGreaterThan(c3);
  });

  it('zancada y vuelo dentro de sus límites', () => {
    expect(zancada(100, ESC, 0.24)).toBe(0.24);
    expect(zancada(0, ESC, 0.24)).toBeGreaterThan(0);
    expect(duracionVuelo(0.2, 0)).toBeLessThanOrEqual(0.2);
    expect(duracionVuelo(0.2, 100)).toBeGreaterThan(0.03);
  });
});
