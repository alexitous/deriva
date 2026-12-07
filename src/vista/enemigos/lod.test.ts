import * as THREE from 'three';
// @ts-expect-error: el proyecto no incluye los tipos de Node (solo lo usa este test)
import fs from 'fs';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { describe, expect, it } from 'vitest';
import { crearLod, fundir, LOD_POR_DEFECTO, prepararSimplificador, simplificar } from './lod';

/** Aristas con una sola cara, uniendo vértices por posición (las costuras de UV no cuentan). */
function bordes(g: THREE.BufferGeometry): number {
  const p = g.getAttribute('position');
  const r = (x: number) => Math.round(x * 1e5) + 0; // + 0: sin «-0»
  const clave = (i: number) => `${r(p.getX(i))},${r(p.getY(i))},${r(p.getZ(i))}`;
  const idx = g.index!;
  const cuenta = new Map<string, number>();
  for (let t = 0; t < idx.count; t += 3) {
    const v = [clave(idx.getX(t)), clave(idx.getX(t + 1)), clave(idx.getX(t + 2))];
    if (v[0] === v[1] || v[1] === v[2] || v[0] === v[2]) continue;
    for (let k = 0; k < 3; k++) {
      const a = v[k], b = v[(k + 1) % 3];
      const e = a < b ? `${a}|${b}` : `${b}|${a}`;
      cuenta.set(e, (cuenta.get(e) ?? 0) + 1);
    }
  }
  let n = 0;
  for (const c of cuenta.values()) if (c === 1) n++;
  return n;
}

const tri = (g: THREE.BufferGeometry) => g.index!.count / 3;

describe('LOD del reptador', () => {
  it('la esfera simplificada conserva la mitad o menos de triángulos y no abre agujeros', async () => {
    await prepararSimplificador();
    const g = new THREE.SphereGeometry(0.1, 48, 24);
    expect(bordes(g)).toBe(0);
    const s = simplificar(g, { proporcion: 0.2, errorMax: 0.004, minimo: 12 });
    expect(s.despues).toBeLessThanOrEqual(s.antes * 0.5);
    expect(s.despues).toBeGreaterThan(20);
    expect(bordes(s.geometria)).toBe(0);
    // la superficie no se aleja de la esfera más que el error pedido (con margen)
    const p = s.geometria.getAttribute('position');
    for (let i = 0; i < p.count; i++) expect(Math.abs(Math.hypot(p.getX(i), p.getY(i), p.getZ(i)) - 0.1)).toBeLessThan(1e-4);
  });

  it('no abre grietas en las costuras de UV (toro: costura en las dos direcciones)', async () => {
    await prepararSimplificador();
    const g = new THREE.TorusGeometry(0.1, 0.03, 24, 48);
    const s = simplificar(g, { proporcion: 0.2, errorMax: 0.004, minimo: 12 });
    expect(s.despues).toBeLessThanOrEqual(s.antes * 0.5);
    expect(bordes(s.geometria)).toBe(0);
  });

  it('con un error máximo pequeño se para antes del objetivo', async () => {
    await prepararSimplificador();
    const g = new THREE.TorusKnotGeometry(0.1, 0.03, 128, 16);
    const fino = simplificar(g, { proporcion: 0.05, errorMax: 0.0002, minimo: 12 });
    const grueso = simplificar(g, { proporcion: 0.05, errorMax: 0.01, minimo: 12 });
    expect(fino.despues).toBeGreaterThan(grueso.despues);
  });

  it('fundir numera las partes y desplaza los índices', () => {
    const a = new THREE.BoxGeometry(1, 1, 1), b = new THREE.BoxGeometry(2, 2, 2);
    const f = fundir([a, b]);
    const parte = f.getAttribute('aParte');
    expect(f.getAttribute('position').count).toBe(48);
    expect(tri(f)).toBe(24);
    expect(parte.getX(0)).toBe(0);
    expect(parte.getX(47)).toBe(1);
    // el primer triángulo de la segunda caja usa sus propios vértices
    expect(f.index!.getX(36)).toBeGreaterThanOrEqual(24);
  });

  it('crearLod suma los triángulos de todas las partes', async () => {
    const partes = [new THREE.SphereGeometry(0.1, 32, 16), new THREE.CylinderGeometry(0.02, 0.02, 0.3, 24, 6)];
    const lod = await crearLod(partes, { proporcion: 0.25, errorMax: 0.003, minimo: 12 });
    expect(lod.antes).toBe(tri(partes[0]) + tri(partes[1]));
    expect(lod.despues).toBe(tri(lod.geometria));
    expect(lod.despues).toBeLessThanOrEqual(lod.antes * 0.5);
  });

  it('el reptador real: la cuarta parte de triángulos o menos y ninguna arista abierta nueva', async () => {
    const buf = fs.readFileSync('public/enemigos/reptador.glb');
    const ab = buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength);
    const gltf = await new GLTFLoader().parseAsync(ab, '');
    const geos: THREE.BufferGeometry[] = [];
    gltf.scene.traverse((o) => { if ((o as THREE.Mesh).isMesh) geos.push((o as THREE.Mesh).geometry); });
    expect(geos.length).toBe(23);
    const lod = await crearLod(geos, LOD_POR_DEFECTO);
    expect(lod.antes).toBe(17124);
    expect(lod.despues).toBeLessThanOrEqual(lod.antes * 0.25);
    lod.partes.forEach((p, i) => expect(bordes(p.geometria)).toBeLessThanOrEqual(bordes(geos[i])));
  });
});
