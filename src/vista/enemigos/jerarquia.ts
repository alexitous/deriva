// Jerarquía de un modelo de dron calculada en CPU, común a los tres tipos: cada parte tiene su origen
// en la articulación y ninguna rotación en reposo (contrato de `tools/enemigos/`), así que su matriz
// local es T(pivote + desplazamiento) · R · S. De la raíz y las transformaciones locales de la pose
// salen las matrices de mundo de todas las partes, sin nodos de three por dron.
import * as THREE from 'three';
import type { DatosModelo } from './datos';

/** Una parte: nombre, padre (índice en `partes`, -1 = la raíz del modelo) y pivote relativo al padre. */
export interface NodoJerarquia {
  nombre: string;
  padre: number;
  pivote: THREE.Vector3;
}

const Y = new THREE.Vector3(0, 1, 0);

export class Jerarquia<P extends NodoJerarquia = NodoJerarquia> {
  readonly partes: P[] = [];
  /** Índice de cada nombre de parte. */
  readonly indice = new Map<string, number>();
  /** Transformación local de cada parte respecto a su reposo (se reinicia con `reiniciar`). */
  readonly rot: THREE.Quaternion[] = [];
  readonly desp: THREE.Vector3[] = [];
  readonly esc: THREE.Vector3[] = [];
  private readonly puntos = new Map<string, { parte: number; pos: THREE.Vector3 }>();
  private readonly tmp = new THREE.Matrix4();
  private readonly qr = new THREE.Quaternion();
  private readonly vr = new THREE.Vector3();
  private readonly er = new THREE.Vector3();
  private readonly vp = new THREE.Vector3();

  /**
   * `orden`: las partes en el orden de las matrices (cada padre antes que sus hijos). `extra` añade a
   * cada parte lo que necesite el tipo.
   */
  constructor(datos: Pick<DatosModelo, 'partes' | 'puntos'>, orden: readonly string[], extra?: (nombre: string) => Omit<P, keyof NodoJerarquia>) {
    for (const nombre of orden) {
      const p = datos.partes[nombre];
      if (!p) throw new Error(`falta la parte ${nombre} en el JSON`);
      const padre = this.indice.get(p.padre) ?? -1;
      this.indice.set(nombre, this.partes.length);
      this.partes.push({ nombre, padre, pivote: new THREE.Vector3(...p.pivote), ...(extra ? extra(nombre) : {}) } as P);
      this.rot.push(new THREE.Quaternion());
      this.desp.push(new THREE.Vector3());
      this.esc.push(new THREE.Vector3(1, 1, 1));
    }
    for (const [nombre, pt] of Object.entries(datos.puntos)) {
      const parte = this.indice.get(pt.padre);
      if (parte !== undefined) this.puntos.set(nombre, { parte, pos: new THREE.Vector3(...pt.pos) });
    }
  }

  /** Índice de una parte (lanza si no existe). */
  i(nombre: string): number {
    const k = this.indice.get(nombre);
    if (k === undefined) throw new Error(`parte desconocida: ${nombre}`);
    return k;
  }

  /** Matriz de la raíz: posición, guiñada y escala uniforme. */
  raiz(x: number, y: number, z: number, yaw: number, esc: number, out: THREE.Matrix4): THREE.Matrix4 {
    this.qr.setFromAxisAngle(Y, yaw);
    return out.compose(this.vr.set(x, y, z), this.qr, this.er.set(esc, esc, esc));
  }

  /** Todas las partes en reposo. */
  reiniciar(): void {
    for (let i = 0; i < this.partes.length; i++) {
      this.rot[i].identity();
      this.desp[i].set(0, 0, 0);
      this.esc[i].set(1, 1, 1);
    }
  }

  /** Matrices de mundo de todas las partes (en `out`, en el orden de `partes`). */
  componer(raiz: THREE.Matrix4, out: THREE.Matrix4[]): void {
    for (let i = 0; i < this.partes.length; i++) {
      const p = this.partes[i];
      this.tmp.compose(this.vp.copy(p.pivote).add(this.desp[i]), this.rot[i], this.esc[i]);
      out[i].multiplyMatrices(p.padre < 0 ? raiz : out[p.padre], this.tmp);
    }
  }

  /** Un punto del JSON (`ojo`, `boca`, `pie_i`…) en el mundo, a partir de las matrices compuestas. */
  punto(nombre: string, mats: readonly THREE.Matrix4[], out: THREE.Vector3): THREE.Vector3 {
    const pt = this.puntos.get(nombre);
    if (!pt) throw new Error(`punto desconocido: ${nombre}`);
    return out.copy(pt.pos).applyMatrix4(mats[pt.parte]);
  }

  /** Parte a la que va pegado un punto del JSON y su posición relativa a ella. */
  infoPunto(nombre: string): { parte: number; pos: THREE.Vector3 } {
    const pt = this.puntos.get(nombre);
    if (!pt) throw new Error(`punto desconocido: ${nombre}`);
    return pt;
  }

  /** Posición del punto relativa a su parte (sin transformar). */
  puntoLocal(nombre: string): THREE.Vector3 {
    const pt = this.puntos.get(nombre);
    if (!pt) throw new Error(`punto desconocido: ${nombre}`);
    return pt.pos;
  }
}
