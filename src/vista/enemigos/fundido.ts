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

export class ModeloFundido {
  readonly malla: THREE.InstancedMesh;
  readonly material: THREE.MeshStandardMaterial;
  /** Triángulos de un dron. */
  readonly triangulos: number;
  readonly partes: number;
  private readonly tex: THREE.DataTexture;
  private readonly luz: THREE.InstancedBufferAttribute[];
  private readonly emiCol: THREE.InstancedBufferAttribute;
  private readonly destello: THREE.InstancedBufferAttribute;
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
    const nuevo = (tam: number, valor: number[]) => {
      const a = new THREE.InstancedBufferAttribute(new Float32Array(capacidad * tam), tam);
      for (let i = 0; i < capacidad; i++) for (let k = 0; k < tam; k++) a.array[i * tam + k] = valor[k];
      a.setUsage(THREE.DynamicDrawUsage);
      return a;
    };
    this.luz = [nuevo(4, [1, 1, 1, 1]), nuevo(4, [1, 1, 1, 1]), nuevo(4, [1, 1, 1, 1])];
    this.emiCol = nuevo(3, [1, 1, 1]);
    this.destello = nuevo(1, [0]);
    g.setAttribute('aLuz', this.luz[0]);
    g.setAttribute('aLuzT', this.luz[1]);
    g.setAttribute('aLuzE', this.luz[2]);
    g.setAttribute('aEmiCol', this.emiCol);
    g.setAttribute('aDestello', this.destello);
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
    const i = this.n++;
    const d = this.tex.image.data as Float32Array;
    const base = i * this.partes * 16;
    for (let j = 0; j < this.partes; j++) d.set(mats[j].elements, base + j * 16);
    this.luz[0].setXYZW(i, tinte.r, tinte.g, tinte.b, ojo);
    this.luz[1].setXYZW(i, tinte.r, tinte.g, tinte.b, testigo);
    this.luz[2].setXYZW(i, tinte.r, tinte.g, tinte.b, extra);
    if (emiCol) this.emiCol.setXYZ(i, emiCol.r, emiCol.g, emiCol.b);
    else this.emiCol.setXYZ(i, 1, 1, 1);
    this.destello.setX(i, destello);
    return true;
  }

  terminar(): void {
    const n = this.n;
    this.malla.count = n;
    this.malla.visible = n > 0;
    if (!n) return;
    this.tex.needsUpdate = true;
    for (const a of this.luz) a.needsUpdate = true;
    this.emiCol.needsUpdate = true;
    this.destello.needsUpdate = true;
  }
}
