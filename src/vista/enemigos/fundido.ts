// Dron "fundido": todas las partes de un modelo (completas o simplificadas) en una sola geometría
// instanciada. La matriz de cada parte de cada dron se escribe en una textura (una fila por instancia,
// cuatro téxeles por parte) que lee el sombreador (variante `fundido` de `material.ts`), así que todos
// los drones de un tipo cuestan una llamada de dibujo, tengan las partes que tengan.
//
// Lo usan el LOD del reptador (sus 23 partes simplificadas) y el escupidor y el coloso (completos y
// simplificados): con una `InstancedMesh` por parte, como el reptador cercano, sus 18 + 16 partes no
// cabrían en las 100 llamadas junto al nivel y los reptadores.
import * as THREE from 'three';
import { fundir } from './lod';
import type { UniformeMatrices } from './material';

/** Canales de luz por instancia: 0 = general (ojo), 1 = testigo, 2 = extra (depósito, núcleo). */
export type Canal = 0 | 1 | 2;

function triangulos(g: THREE.BufferGeometry): number {
  return (g.index ? g.index.count : g.getAttribute('position').count) / 3;
}

/** Datos por instancia intercalados (un solo búfer, una sola subida por fotograma). */
const PASO_INSTANCIA = 16; // aLuz 4 · aLuzT 4 · aLuzE 4 · aEmiCol 3 · aDestello 1

/**
 * Marca que solo hay que subir los `n` primeros elementos de un búfer (un rango que se reutiliza:
 * three lo vacía tras subirlo y no reserva nada por fotograma).
 */
export function subirRango(b: { updateRanges: { start: number; count: number }[]; needsUpdate: boolean }, rango: { start: number; count: number }, n: number): void {
  if (n <= 0) return;
  rango.start = 0;
  rango.count = n;
  b.updateRanges.length = 0;
  b.updateRanges.push(rango);
  b.needsUpdate = true;
}

export class ModeloFundido {
  readonly malla: THREE.InstancedMesh;
  readonly material: THREE.MeshStandardMaterial;
  /** Triángulos de un dron. */
  readonly triangulos: number;
  readonly partes: number;
  private readonly tex: THREE.DataTexture;
  private readonly datos: Float32Array;
  private readonly instancias: THREE.InstancedInterleavedBuffer;
  private readonly rango = { start: 0, count: 0 };
  private n = 0;

  /**
   * `geos`: geometría de cada parte en sus coordenadas locales (en el orden de las matrices que se
   * pasarán a `poner`); `canales`: canal de luz de cada parte.
   */
  constructor(
    geos: THREE.BufferGeometry[], canales: readonly Canal[], readonly capacidad: number,
    crearMaterial: (matrices: UniformeMatrices) => THREE.MeshStandardMaterial, nombre: string,
  ) {
    this.partes = geos.length;
    const g = fundir(geos);
    // canal de cada vértice según su parte
    const parte = g.getAttribute('aParte');
    const canal = new Float32Array(parte.count);
    for (let i = 0; i < parte.count; i++) canal[i] = canales[Math.round(parte.getX(i))] ?? 0;
    g.setAttribute('aCanal', new THREE.BufferAttribute(canal, 1));
    const d = new Float32Array(capacidad * PASO_INSTANCIA);
    for (let i = 0; i < capacidad; i++) d.fill(1, i * PASO_INSTANCIA, i * PASO_INSTANCIA + 15);
    this.instancias = new THREE.InstancedInterleavedBuffer(d, PASO_INSTANCIA);
    this.instancias.setUsage(THREE.DynamicDrawUsage);
    this.datos = d;
    g.setAttribute('aLuz', new THREE.InterleavedBufferAttribute(this.instancias, 4, 0));
    g.setAttribute('aLuzT', new THREE.InterleavedBufferAttribute(this.instancias, 4, 4));
    g.setAttribute('aLuzE', new THREE.InterleavedBufferAttribute(this.instancias, 4, 8));
    g.setAttribute('aEmiCol', new THREE.InterleavedBufferAttribute(this.instancias, 3, 12));
    g.setAttribute('aDestello', new THREE.InterleavedBufferAttribute(this.instancias, 1, 15));
    const t = new THREE.DataTexture(new Float32Array(this.partes * 4 * capacidad * 4), this.partes * 4, capacidad, THREE.RGBAFormat, THREE.FloatType);
    t.magFilter = t.minFilter = THREE.NearestFilter;
    t.generateMipmaps = false;
    t.needsUpdate = true;
    this.tex = t;
    this.material = crearMaterial({ value: t });
    const m = new THREE.InstancedMesh(g, this.material, capacidad);
    m.frustumCulled = false; // las instancias se mueven: la esfera de la geometría no vale
    m.count = 0;
    m.visible = false;
    m.name = nombre;
    this.malla = m;
    this.triangulos = geos.reduce((a, x) => a + triangulos(x), 0);
  }

  /** Drones puestos en este fotograma. */
  get cuantos(): number {
    return this.n;
  }

  get llamadas(): number {
    return this.n > 0 ? 1 : 0;
  }

  empezar(): void {
    this.n = 0;
  }

  /**
   * Añade un dron: matrices de mundo de sus partes, tinte de la zona, emisivo de cada canal (ojo,
   * testigo, extra), color del emisivo extra y destello. Devuelve false si no queda sitio.
   */
  poner(mats: readonly THREE.Matrix4[], tinte: THREE.Color, ojo: number, testigo: number, extra: number, emiCol: THREE.Color | null, destello: number): boolean {
    if (this.n >= this.capacidad) return false;
    const d = this.tex.image.data as Float32Array;
    const base = this.n * this.partes * 16;
    for (let j = 0; j < this.partes; j++) d.set(mats[j].elements, base + j * 16);
    return this.instancia(tinte, ojo, testigo, extra, emiCol, destello);
  }

  /** Como `poner`, con las matrices ya aplanadas (16 números por parte, en orden). */
  ponerPlano(mats: Float32Array, tinte: THREE.Color, ojo: number, testigo: number, extra: number, emiCol: THREE.Color | null, destello: number): boolean {
    if (this.n >= this.capacidad) return false;
    (this.tex.image.data as Float32Array).set(mats.subarray(0, this.partes * 16), this.n * this.partes * 16);
    return this.instancia(tinte, ojo, testigo, extra, emiCol, destello);
  }

  private instancia(tinte: THREE.Color, ojo: number, testigo: number, extra: number, emiCol: THREE.Color | null, destello: number): boolean {
    const d = this.datos;
    const o = this.n++ * PASO_INSTANCIA;
    const r = tinte.r, g = tinte.g, b = tinte.b;
    d[o] = r; d[o + 1] = g; d[o + 2] = b; d[o + 3] = ojo;
    d[o + 4] = r; d[o + 5] = g; d[o + 6] = b; d[o + 7] = testigo;
    d[o + 8] = r; d[o + 9] = g; d[o + 10] = b; d[o + 11] = extra;
    if (emiCol) { d[o + 12] = emiCol.r; d[o + 13] = emiCol.g; d[o + 14] = emiCol.b; } else { d[o + 12] = d[o + 13] = d[o + 14] = 1; }
    d[o + 15] = destello;
    return true;
  }

  terminar(): void {
    const n = this.n;
    this.malla.count = n;
    this.malla.visible = n > 0;
    if (!n) return;
    // la textura de matrices se sube entera (una llamada); de los datos por instancia, solo los usados
    this.tex.needsUpdate = true;
    subirRango(this.instancias, this.rango, n * PASO_INSTANCIA);
  }
}
