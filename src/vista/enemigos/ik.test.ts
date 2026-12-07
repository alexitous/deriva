import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import json from '../../../public/enemigos/reptador.json';
import type { DatosReptador } from './datos';
import { excursionMaxima, holgado, piePorAngulos, prepararPatas, resolverPata, type AngulosPata, type V3 } from './ik';

const datos = json as unknown as DatosReptador;
const patas = prepararPatas(datos);
/** Pie en reposo en el espacio del cuerpo (el cuerpo está a 0,2 m sobre el suelo). */
const yCuerpo = datos.partes.cuerpo.pivote[1];
const reposo = (i: number): V3 => {
  const p = datos.patas[i].pie_reposo;
  return [p[0], p[1] - yCuerpo, p[2]];
};
const dist = (a: V3, b: V3) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);
const dentro = (x: number, r: [number, number]) => x >= r[0] - 1e-9 && x <= r[1] + 1e-9;

/** Cinemática directa con la jerarquía real (matrices de three), para comprobar la convención de ejes. */
function pieConMatrices(i: number, a: { guinada: number; femur: number; tibia: number }): V3 {
  const p = patas[i];
  const m = new THREE.Matrix4();
  const q = new THREE.Quaternion();
  const paso = (piv: V3, eje: V3, ang: number) =>
    m.multiply(new THREE.Matrix4().compose(new THREE.Vector3(...piv), q.setFromAxisAngle(new THREE.Vector3(...eje), ang), new THREE.Vector3(1, 1, 1)));
  paso(p.coxa, [0, 1, 0], a.guinada);
  paso(p.pivFemur, p.eje, a.femur);
  paso(p.pivTibia, p.eje, a.tibia);
  const v = new THREE.Vector3(...p.pie).applyMatrix4(m);
  return [v.x, v.y, v.z];
}

describe('cinemática inversa de las patas', () => {
  it('lee seis patas con longitudes como las del JSON', () => {
    expect(patas).toHaveLength(6);
    patas.forEach((p, i) => {
      expect(p.l1).toBeCloseTo(datos.patas[i].longitudes.femur, 3);
      expect(p.l2).toBeCloseTo(datos.patas[i].longitudes.tibia, 2);
    });
  });

  it('el eje de bisagra de cada pata levanta la rodilla con ángulo positivo', () => {
    for (const p of patas) {
      const cruz = new THREE.Vector3(...p.eje).cross(new THREE.Vector3(...p.dir));
      expect(cruz.y).toBeCloseTo(1, 3);
    }
  });

  it('en reposo los ángulos son cero', () => {
    patas.forEach((p, i) => {
      const a = resolverPata(p, reposo(i));
      expect(a.alcanzado).toBe(true);
      expect(Math.abs(a.guinada)).toBeLessThan(1e-3);
      expect(Math.abs(a.femur)).toBeLessThan(2e-3);
      expect(Math.abs(a.tibia)).toBeLessThan(2e-3);
    });
  });

  it('la cinemática directa en el plano coincide con la jerarquía de matrices', () => {
    for (let i = 0; i < 6; i++) {
      for (const a of [{ guinada: 0.3, femur: 0.4, tibia: -0.3 }, { guinada: -0.2, femur: -0.5, tibia: 0.6 }]) {
        expect(dist(piePorAngulos(patas[i], a), pieConMatrices(i, a))).toBeLessThan(2e-3);
      }
    }
  });

  it('alcanza objetivos alcanzables (error < 1 mm) y respeta los rangos', () => {
    let n = 0;
    for (let i = 0; i < 6; i++) {
      const p = patas[i];
      const base = reposo(i);
      for (let dx = -0.06; dx <= 0.06; dx += 0.02) for (let dz = -0.06; dz <= 0.06; dz += 0.02) for (const dy of [-0.03, 0, 0.04]) {
        const t: V3 = [base[0] + dx, base[1] + dy, base[2] + dz];
        const a = resolverPata(p, t);
        expect(dentro(a.guinada, p.rGuinada) && dentro(a.femur, p.rFemur) && dentro(a.tibia, p.rTibia)).toBe(true);
        if (a.alcanzado) {
          expect(dist(piePorAngulos(p, a), t)).toBeLessThan(1e-3);
          expect(dist(pieConMatrices(i, a), t)).toBeLessThan(3e-3);
          n++;
        }
      }
    }
    expect(n).toBeGreaterThan(300); // casi todo el entorno del reposo es alcanzable
  });

  it('fuera de alcance no da NaN, respeta los rangos y se acerca al objetivo', () => {
    const raros: V3[] = [
      [5, -3, 5], [-5, 2, 0], [0, 0, 0], [0, 10, 0], [0, -10, 0], [1e9, 1e9, -1e9],
      [NaN, 0, 0], [Infinity, -Infinity, 0], [0.128, -0.185, -0.092],
    ];
    for (const p of patas) {
      for (const t of raros) {
        const a = resolverPata(p, t);
        for (const x of [a.guinada, a.femur, a.tibia]) expect(Number.isFinite(x)).toBe(true);
        expect(dentro(a.guinada, p.rGuinada) && dentro(a.femur, p.rFemur) && dentro(a.tibia, p.rTibia)).toBe(true);
        const pie = piePorAngulos(p, a);
        for (const x of pie) expect(Number.isFinite(x)).toBe(true);
      }
      // un objetivo lejano en su dirección estira la pata hacia él
      const lejos: V3 = [p.coxa[0] + p.dir[0] * 2, -0.18, p.coxa[2] + p.dir[2] * 2];
      const a = resolverPata(p, lejos);
      expect(a.alcanzado).toBe(false);
      const pie = piePorAngulos(p, a);
      const rPie = Math.hypot(pie[0] - p.coxa[0], pie[2] - p.coxa[2]);
      expect(rPie).toBeGreaterThan(0.25);
    }
  });

  it('la zancada posible hacia delante deja sitio a la marcha', () => {
    for (let i = 0; i < 6; i++) {
      const s = excursionMaxima(patas[i], reposo(i), [0, 0, -1]);
      expect(s).toBeGreaterThan(0.04);
      expect(resolverPata(patas[i], [reposo(i)[0], reposo(i)[1], reposo(i)[2] - s * 0.99], 0).alcanzado).toBe(true);
    }
  });
});

describe('IK sin reservas (H5.2)', () => {
  it('escribe en `out` lo mismo que devuelve sin él', () => {
    const out: AngulosPata = { guinada: 0, femur: 0, tibia: 0, alcanzado: false };
    for (let i = 0; i < patas.length; i++) {
      const r = reposo(i);
      const objetivo: V3 = [r[0] + 0.03, r[1] + 0.02, r[2] - 0.04];
      const a = resolverPata(patas[i], objetivo);
      const b = resolverPata(patas[i], objetivo, 0, out);
      expect(b).toBe(out);
      expect(b).toEqual(a);
    }
  });

  it('`holgado` da lo mismo que repetir la IK con el margen', () => {
    // objetivos al azar (con semilla) alrededor del reposo de cada pata, alcanzables y no
    let x = 12345;
    const azar = () => ((x = (Math.imul(x, 1103515245) + 12345) >>> 0) / 2 ** 32);
    let comparados = 0, holgados = 0;
    for (let k = 0; k < 3000; k++) {
      const i = k % patas.length;
      const r = reposo(i);
      const objetivo: V3 = [r[0] + (azar() - 0.5) * 0.3, r[1] + (azar() - 0.5) * 0.2, r[2] + (azar() - 0.5) * 0.3];
      const margen = (2 + azar() * 6) * Math.PI / 180;
      const a = resolverPata(patas[i], objetivo);
      if (!a.alcanzado) continue;
      comparados++;
      const h = holgado(patas[i], a, margen);
      if (h) holgados++;
      expect(h).toBe(resolverPata(patas[i], objetivo, margen).alcanzado);
    }
    expect(comparados).toBeGreaterThan(300);
    expect(holgados).toBeGreaterThan(30);
    expect(comparados - holgados).toBeGreaterThan(30);
  });
});
