import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import json from '../../../public/enemigos/coloso.json';
import escJson from '../../../public/enemigos/escupidor.json';
import type { DatosColoso, DatosEscupidor } from './datos';
import { excursionPierna, prepararPiernas, resolverPierna, tobilloPlano, tobilloPorAngulos, tobilloSobreApoyo, type V3 } from './bipedo';
import { excursionMaxima, prepararPatas } from './ik';

const datos = json as unknown as DatosColoso;
const piernas = prepararPiernas(datos);
const yTorso = datos.partes.torso.pivote[1];
/** Tobillo en reposo en el espacio del torso. */
const reposo = (i: number): V3 => {
  const t = datos.piernas[i].tobillo;
  return [t[0], t[1] - yTorso, t[2]];
};
const dist = (a: V3, b: V3) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);

/** Cinemática directa con matrices de three (muslo: separación sobre z y cadera sobre x). */
function conMatrices(i: number, a: { cadera: number; rodilla: number; separacion: number; tobillo: number }): { tobillo: V3; apoyo: V3 } {
  const p = piernas[i];
  const m = new THREE.Matrix4();
  const X = new THREE.Vector3(1, 0, 0), Z = new THREE.Vector3(0, 0, 1);
  const q = new THREE.Quaternion().setFromAxisAngle(Z, a.separacion).multiply(new THREE.Quaternion().setFromAxisAngle(X, a.cadera));
  m.compose(new THREE.Vector3(...p.cadera), q, new THREE.Vector3(1, 1, 1));
  m.multiply(new THREE.Matrix4().compose(new THREE.Vector3(...p.rodilla), new THREE.Quaternion().setFromAxisAngle(X, a.rodilla), new THREE.Vector3(1, 1, 1)));
  m.multiply(new THREE.Matrix4().compose(new THREE.Vector3(...p.tobillo), new THREE.Quaternion().setFromAxisAngle(X, a.tobillo), new THREE.Vector3(1, 1, 1)));
  const t = new THREE.Vector3().setFromMatrixPosition(m);
  const ap = new THREE.Vector3(...p.apoyo).applyMatrix4(m);
  return { tobillo: [t.x, t.y, t.z], apoyo: [ap.x, ap.y, ap.z] };
}

describe('cinemática inversa de las piernas del coloso', () => {
  it('lee dos piernas con las longitudes del JSON', () => {
    expect(piernas).toHaveLength(2);
    piernas.forEach((p, i) => {
      expect(p.l1).toBeCloseTo(datos.piernas[i].longitudes.muslo, 3);
      expect(p.l2).toBeCloseTo(datos.piernas[i].longitudes.tibia, 3);
    });
  });

  it('en reposo da ángulos nulos', () => {
    for (let i = 0; i < 2; i++) {
      const a = resolverPierna(piernas[i], reposo(i));
      expect(a.alcanzado).toBe(true);
      expect(Math.abs(a.cadera)).toBeLessThan(1e-4);
      expect(Math.abs(a.rodilla)).toBeLessThan(1e-4);
      expect(Math.abs(a.separacion)).toBeLessThan(1e-4);
    }
  });

  it('ida y vuelta: el tobillo llega al objetivo (directa propia y con matrices de three)', () => {
    let n = 0;
    for (let k = 0; k < 400; k++) {
      const i = k % 2;
      const r = reposo(i);
      const obj: V3 = [r[0] + Math.sin(k * 1.7) * 0.06, r[1] + 0.12 * Math.sin(k * 0.9) + 0.05, r[2] + Math.sin(k * 2.3) * 0.35];
      const a = resolverPierna(piernas[i], obj);
      if (!a.alcanzado) continue;
      n++;
      expect(dist(tobilloPorAngulos(piernas[i], a), obj)).toBeLessThan(1e-6);
      expect(dist(conMatrices(i, { ...a, tobillo: 0 }).tobillo, obj)).toBeLessThan(1e-6);
    }
    expect(n).toBeGreaterThan(250);
  });

  it('nunca da NaN, ni con objetivos absurdos', () => {
    for (const obj of [[0, 0, 0], [9, -9, 9], [NaN, 1, Infinity], [-0.33, -2, 0]] as V3[]) {
      const a = resolverPierna(piernas[0], obj);
      expect(Number.isFinite(a.cadera) && Number.isFinite(a.rodilla) && Number.isFinite(a.separacion)).toBe(true);
    }
  });

  it('la planta queda paralela al suelo y el apoyo donde se pidió', () => {
    const p = piernas[1];
    const apoyo: V3 = [0.33, -yTorso + 0.05, -0.25];
    const tob = tobilloSobreApoyo(p, apoyo, 0);
    const a = resolverPierna(p, tob);
    expect(a.alcanzado).toBe(true);
    const t = tobilloPlano(p, 0, a);
    const r = conMatrices(1, { ...a, tobillo: t });
    expect(dist(r.apoyo, apoyo)).toBeLessThan(0.01);
  });

  it('deja una zancada de al menos 0,6 m con el torso un poco agachado', () => {
    const s = excursionPierna(piernas[0], reposo(0), 0.06);
    expect(2 * s).toBeGreaterThan(0.6);
  });
});

describe('patas del escupidor con la cinemática del reptador', () => {
  const esc = escJson as unknown as DatosEscupidor;
  const patas = prepararPatas(esc);
  it('cuatro patas que alcanzan su reposo y dejan zancada', () => {
    expect(patas).toHaveLength(4);
    const yc = esc.partes.cuerpo.pivote[1];
    for (const [i, p] of patas.entries()) {
      const rp = esc.patas[i].pie_reposo;
      expect(excursionMaxima(p, [rp[0], rp[1] - yc, rp[2]], [0, 0, -1])).toBeGreaterThan(0.05);
    }
  });
});
