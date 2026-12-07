// LOD del reptador generado en la carga (en el navegador, sin tocar los datos): cada parte se
// simplifica con meshoptimizer (el que trae three) y las 23 partes simplificadas se funden en una
// sola geometría con el índice de su parte en `aParte`. Los drones lejanos se dibujan con ella en una
// única llamada (las matrices de cada parte las lee el sombreador de una textura; ver `material.ts`).
//
// El error se fija en metros del modelo: a más de 5 m, con el campo de visión del móvil, un píxel
// mide más de 1 cm, y el error máximo queda por debajo. meshoptimizer respeta las costuras de UV y
// de normales (no abre agujeros en ellas) y se para antes del objetivo si lo superaría.
import * as THREE from 'three';
import { MeshoptSimplifier } from 'three/examples/jsm/libs/meshopt_simplifier.module.js';

export interface OpcionesLod {
  /** Fracción de triángulos que se busca conservar. */
  proporcion: number;
  /** Error máximo de la superficie, en unidades del modelo (m). */
  errorMax: number;
  /** Triángulos mínimos por parte (las piezas pequeñas casi no se tocan). */
  minimo: number;
  /** Deja colapsar a través de costuras de UV y normales (sin abrir grietas: se mueven las dos caras). */
  permisivo?: boolean;
  /** Peso de normales y UV en el error (1 = el de por defecto). */
  pesoAtributos?: number;
}

/**
 * 1,2 cm del modelo (1,6 cm con la escala de dibujo): a 5 m, en el móvil, poco más de un píxel. El
 * modelo es de superficies duras con normales partidas en cada arista: sin `permisivo` las costuras
 * de normales bloquean casi toda la simplificación (17 124 → 9 400 triángulos); con él, ≈ 3 200.
 */
export const LOD_POR_DEFECTO: OpcionesLod = { proporcion: 0.12, errorMax: 0.012, minimo: 16, permisivo: true, pesoAtributos: 0.5 };

export interface ParteSimplificada {
  geometria: THREE.BufferGeometry;
  antes: number;
  despues: number;
  /** Error relativo que da meshoptimizer (para el informe). */
  error: number;
}

function triangulos(g: THREE.BufferGeometry): number {
  return (g.index ? g.index.count : g.getAttribute('position').count) / 3;
}

/** Espera a que esté listo el WebAssembly de meshoptimizer. */
export function prepararSimplificador(): Promise<void> {
  return MeshoptSimplifier.ready;
}

/**
 * Versión simplificada de una geometría (indexada o no) con posición, normal y UV.
 * Llamar después de `prepararSimplificador()`.
 */
export function simplificar(g: THREE.BufferGeometry, op: OpcionesLod = LOD_POR_DEFECTO): ParteSimplificada {
  const pos = g.getAttribute('position');
  const nor = g.getAttribute('normal');
  const uv = g.getAttribute('uv');
  const n = pos.count;
  const indices = new Uint32Array(g.index ? g.index.count : n);
  if (g.index) for (let i = 0; i < indices.length; i++) indices[i] = g.index.getX(i);
  else for (let i = 0; i < n; i++) indices[i] = i;
  const antes = indices.length / 3;
  // Posiciones redondeadas a la micra solo para el simplificador: los vértices duplicados en una
  // costura deben coincidir exactamente para que los trate como costura (y no como dos bordes
  // abiertos que se simplifican por separado y dejan una grieta).
  const p = new Float32Array(n * 3);
  const q = (x: number) => Math.round(x * 1e6) / 1e6;
  for (let i = 0; i < n; i++) { p[i * 3] = q(pos.getX(i)); p[i * 3 + 1] = q(pos.getY(i)); p[i * 3 + 2] = q(pos.getZ(i)); }
  const paso = (nor ? 3 : 0) + (uv ? 2 : 0);
  const atr = new Float32Array(n * paso);
  const pesos: number[] = [];
  const w = op.pesoAtributos ?? 1;
  if (nor) pesos.push(0.5 * w, 0.5 * w, 0.5 * w);
  if (uv) pesos.push(w, w);
  for (let i = 0, o = 0; i < n; i++) {
    if (nor) { atr[o++] = nor.getX(i); atr[o++] = nor.getY(i); atr[o++] = nor.getZ(i); }
    if (uv) { atr[o++] = uv.getX(i); atr[o++] = uv.getY(i); }
  }
  const objetivo = Math.min(indices.length, Math.max(op.minimo, Math.ceil(antes * op.proporcion)) * 3);
  const [idx, error] = MeshoptSimplifier.simplifyWithAttributes(
    indices, p, 3, atr, paso, pesos, null, objetivo, op.errorMax, op.permisivo ? ['ErrorAbsolute', 'Permissive'] : ['ErrorAbsolute'],
  );
  // solo los vértices que se siguen usando, en el orden en que se leen
  const [remap, unicos] = MeshoptSimplifier.compactMesh(idx);
  const out = new THREE.BufferGeometry();
  for (const nombre of ['position', 'normal', 'uv']) {
    const a = g.getAttribute(nombre);
    if (!a) continue;
    const t = a.itemSize;
    const datos = new Float32Array(unicos * t);
    for (let i = 0; i < remap.length; i++) {
      const j = remap[i];
      if (j === 0xffffffff) continue;
      for (let k = 0; k < t; k++) datos[j * t + k] = a.getComponent(i, k);
    }
    out.setAttribute(nombre, new THREE.BufferAttribute(datos, t));
  }
  out.setIndex(new THREE.BufferAttribute(idx, 1));
  return { geometria: out, antes, despues: idx.length / 3, error };
}

/**
 * Funde geometrías (con posición, normal y UV) en una sola, con `aParte` = el índice de cada una
 * en la lista. Cada parte conserva sus coordenadas locales.
 */
export function fundir(partes: THREE.BufferGeometry[]): THREE.BufferGeometry {
  let nv = 0, ni = 0;
  for (const g of partes) { nv += g.getAttribute('position').count; ni += g.index ? g.index.count : g.getAttribute('position').count; }
  const pos = new Float32Array(nv * 3), nor = new Float32Array(nv * 3), uv = new Float32Array(nv * 2), parte = new Float32Array(nv);
  const idx = nv > 65535 ? new Uint32Array(ni) : new Uint16Array(ni);
  let v0 = 0, i0 = 0;
  partes.forEach((g, k) => {
    const p = g.getAttribute('position'), nn = g.getAttribute('normal'), u = g.getAttribute('uv');
    for (let i = 0; i < p.count; i++) {
      const o = v0 + i;
      pos[o * 3] = p.getX(i); pos[o * 3 + 1] = p.getY(i); pos[o * 3 + 2] = p.getZ(i);
      if (nn) { nor[o * 3] = nn.getX(i); nor[o * 3 + 1] = nn.getY(i); nor[o * 3 + 2] = nn.getZ(i); }
      if (u) { uv[o * 2] = u.getX(i); uv[o * 2 + 1] = u.getY(i); }
      parte[o] = k;
    }
    if (g.index) for (let i = 0; i < g.index.count; i++) idx[i0 + i] = g.index.getX(i) + v0;
    else for (let i = 0; i < p.count; i++) idx[i0 + i] = i + v0;
    i0 += g.index ? g.index.count : p.count;
    v0 += p.count;
  });
  const out = new THREE.BufferGeometry();
  out.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  out.setAttribute('normal', new THREE.BufferAttribute(nor, 3));
  out.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
  out.setAttribute('aParte', new THREE.BufferAttribute(parte, 1));
  out.setIndex(new THREE.BufferAttribute(idx, 1));
  return out;
}

export interface LodReptador {
  geometria: THREE.BufferGeometry;
  /** Triángulos del dron completo y del simplificado. */
  antes: number;
  despues: number;
  partes: ParteSimplificada[];
}

/** Cede el hilo (un `setTimeout` 0): deja dibujar y atender la entrada entre dos trozos de trabajo. */
export function ceder(): Promise<void> {
  return new Promise((r) => setTimeout(r, 0));
}

/** Milisegundos de trabajo seguido como mucho antes de ceder el hilo al generar el LOD. */
const TROZO_MS = 8;

/**
 * LOD de todas las partes (en el orden dado) fundido en una geometría. Se genera por trozos: cada
 * parte se simplifica de una vez, pero entre partes se cede el hilo si se pasa de `TROZO_MS` (H5.2:
 * en el móvil simplificar las 23 partes de golpe bloqueaba el hilo varios cientos de ms).
 */
export async function crearLod(partes: THREE.BufferGeometry[], op: OpcionesLod = LOD_POR_DEFECTO): Promise<LodReptador> {
  await prepararSimplificador();
  const simples: ParteSimplificada[] = [];
  let t0 = performance.now();
  for (const g of partes) {
    if (performance.now() - t0 > TROZO_MS) { await ceder(); t0 = performance.now(); }
    simples.push(simplificar(g, op));
  }
  return {
    geometria: fundir(simples.map((s) => s.geometria)),
    antes: partes.reduce((a, g) => a + triangulos(g), 0),
    despues: simples.reduce((a, s) => a + s.despues, 0),
    partes: simples,
  };
}
