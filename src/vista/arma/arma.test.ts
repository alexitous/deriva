import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import { Muelle, envolver } from './muelle';
import { poseCambio, poseRecarga, TIEMPOS_RECARGA } from './animacion';
import { anclaje, fovVerticalRef, MIRA_REF, OJO_REF, poseBase, proyeccion } from './encuadre';

describe('muelle del arma', () => {
  it('vuelve al reposo tras un golpe', () => {
    const m = Muelle.conFrecuencia(20, 0.6);
    m.golpe(0.03);
    m.paso(1 / 60);
    expect(m.x).toBeGreaterThan(0);
    for (let i = 0; i < 120; i++) m.paso(1 / 60);
    expect(Math.abs(m.x)).toBeLessThan(1e-4);
  });

  it('el golpe con amortiguamiento crítico llega a su pico', () => {
    const m = Muelle.conFrecuencia(25, 1);
    m.golpe(0.05);
    let max = 0;
    for (let i = 0; i < 600; i++) max = Math.max(max, m.paso(1 / 600));
    expect(max).toBeCloseTo(0.05, 2);
  });

  it('los golpes seguidos se acumulan (ráfaga)', () => {
    const uno = Muelle.conFrecuencia(20, 0.6);
    const rafaga = Muelle.conFrecuencia(20, 0.6);
    let max1 = 0, max2 = 0;
    for (let i = 0; i < 30; i++) {
      if (i % 6 === 0) rafaga.golpe(0.02);
      if (i === 0) uno.golpe(0.02);
      max1 = Math.max(max1, uno.paso(1 / 60));
      max2 = Math.max(max2, rafaga.paso(1 / 60));
    }
    expect(max2).toBeGreaterThan(max1 * 1.2);
  });

  it('es estable con fotogramas largos', () => {
    const m = Muelle.conFrecuencia(30, 0.5);
    m.golpe(0.1);
    m.paso(0.25);
    expect(Number.isFinite(m.x)).toBe(true);
    expect(Math.abs(m.x)).toBeLessThan(0.2);
  });

  it('envuelve ángulos', () => {
    expect(envolver(2.5 * Math.PI)).toBeCloseTo(0.5 * Math.PI, 6);
    expect(envolver(-0.1)).toBeCloseTo(-0.1, 9);
  });
});

describe('recarga y cambio de arma', () => {
  const R = 0.17;
  it('empieza y acaba en reposo', () => {
    for (const p of [0, 1]) {
      const r = poseRecarga(p, R);
      expect(Math.abs(r.cargador)).toBeLessThan(1e-9);
      expect(r.palanca).toBe(0);
      expect(Math.abs(r.rz) + Math.abs(r.y)).toBeLessThan(1e-9);
      expect(r.cargadorVisible).toBe(true);
    }
  });

  it('saca el cargador todo su recorrido, lo suelta, mete uno nuevo y tira de la palanca', () => {
    const T = TIEMPOS_RECARGA;
    expect(poseRecarga(T.fuera, R).cargador).toBeCloseTo(R, 3);
    expect(poseRecarga(T.soltado + 0.01, R).cargadorVisible).toBe(false);
    expect(poseRecarga((T.presentado + T.dentro) / 2, R).cargador).toBeGreaterThan(0);
    expect(poseRecarga(T.dentro + 0.001, R).cargador).toBe(0);
    expect(poseRecarga(T.palancaAtras, R).palanca).toBeCloseTo(1, 2);
    expect(poseRecarga(T.palancaDelante + 0.01, R).palanca).toBe(0);
    // inclinada en medio
    expect(Math.abs(poseRecarga(0.5, R).rz)).toBeGreaterThan(0.3);
  });

  it('el cambio baja el arma a mitad y la sube al final', () => {
    expect(Math.abs(poseCambio(0).y)).toBe(0);
    expect(poseCambio(0.5).y).toBeLessThan(-0.15);
    expect(Math.abs(poseCambio(1).y)).toBeLessThan(1e-9);
  });
});

describe('encuadre', () => {
  it('reproduce la cámara de referencia: la mira de la cámara cae en el centro', () => {
    const m = poseBase();
    // El punto mirado por la cámara de referencia, pasado al espacio de la cámara, está sobre −z.
    const p = MIRA_REF.clone().applyMatrix4(m);
    expect(Math.abs(p.x)).toBeLessThan(1e-6);
    expect(Math.abs(p.y)).toBeLessThan(1e-6);
    expect(p.z).toBeLessThan(0);
    const o = OJO_REF.clone().applyMatrix4(m);
    expect(o.length()).toBeLessThan(1e-6);
  });

  it('el fov vertical de 16:9 a 75° horizontales', () => {
    expect(fovVerticalRef()).toBeCloseTo(46.4, 0);
  });

  it('ancla abajo a la derecha en pantallas anchas y estrechas', () => {
    for (const a of [844 / 390, 16 / 9, 4 / 3, 0.6]) {
      const k = anclaje(a);
      expect(k.sx * 1 + k.tx).toBeCloseTo(1, 9); // borde derecho fijo
      expect(-k.sy + k.ty).toBeCloseTo(-1, 9); // borde de abajo fijo
    }
  });

  it('en 16:9 la proyección es la de la referencia', () => {
    const p = proyeccion(new THREE.Matrix4(), 16 / 9);
    const c = new THREE.PerspectiveCamera(fovVerticalRef(), 16 / 9, 0.01, 4);
    c.updateProjectionMatrix();
    const v = new THREE.Vector3(0.1, -0.05, -0.4);
    const a = v.clone().applyMatrix4(p), b = v.clone().applyMatrix4(c.projectionMatrix);
    expect(a.distanceTo(b)).toBeLessThan(1e-6);
  });
});
