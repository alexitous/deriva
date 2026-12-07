// Jerarquía del reptador calculada en CPU: de la raíz, la pose y los ángulos de las patas salen las
// 23 matrices de mundo (una por malla), sin nodos de three por dron. Las partes, sus índices y la
// raíz son los de la jerarquía común (`jerarquia.ts`).
import * as THREE from 'three';
import type { DatosReptador } from './datos';
import { Jerarquia, type NodoJerarquia } from './jerarquia';
import type { Pata } from './ik';
import type { PoseReptador } from './animacion';

/** Una malla del modelo: nombre, padre (índice en `partes`, -1 = cuerpo) y pivote relativo al padre. */
export interface ParteEsqueleto extends NodoJerarquia {
  /** Qué la mueve. */
  tipo: 'cuerpo' | 'cabeza' | 'brazo_i' | 'brazo_d' | 'testigo' | 'coxa' | 'femur' | 'tibia';
  pata: number;
}

export interface AngulosPatas {
  guinada: number;
  femur: number;
  tibia: number;
}

const X = new THREE.Vector3(1, 0, 0);
const Y = new THREE.Vector3(0, 1, 0);
const UNO = new THREE.Vector3(1, 1, 1);

/** Orden de las 23 mallas: cuerpo, cabeza, brazos, testigo y, por pata, coxa, fémur y tibia. */
function orden(datos: DatosReptador): { nombres: string[]; info: Map<string, { tipo: ParteEsqueleto['tipo']; pata: number }> } {
  const nombres: string[] = [];
  const info = new Map<string, { tipo: ParteEsqueleto['tipo']; pata: number }>();
  const anadir = (n: string, tipo: ParteEsqueleto['tipo'], pata = -1) => { nombres.push(n); info.set(n, { tipo, pata }); };
  anadir('cuerpo', 'cuerpo');
  anadir('cabeza', 'cabeza');
  anadir('brazo_i', 'brazo_i');
  anadir('brazo_d', 'brazo_d');
  anadir('testigo', 'testigo');
  for (const pt of datos.patas) {
    const [c, f, t] = pt.nodos;
    anadir(c, 'coxa', pt.indice);
    anadir(f, 'femur', pt.indice);
    anadir(t, 'tibia', pt.indice);
  }
  return { nombres, info };
}

export class Esqueleto extends Jerarquia<ParteEsqueleto> {
  readonly pivoteCuerpo: THREE.Vector3;
  readonly ojo: THREE.Vector3;
  readonly testigoLuz: THREE.Vector3;
  private readonly ejes: THREE.Vector3[];
  private readonly pies: THREE.Vector3[];
  /** Índice de la tibia de cada pata (donde va el pie). */
  private readonly tibias: number[];
  private readonly iCabeza: number;
  private readonly iTestigo: number;
  private readonly m4 = new THREE.Matrix4();
  private readonly q = new THREE.Quaternion();
  private readonly q2 = new THREE.Quaternion();
  private readonly v = new THREE.Vector3();
  private readonly e = new THREE.Euler(0, 0, 0, 'YXZ');

  constructor(datos: DatosReptador, patas: Pata[]) {
    const { nombres, info } = orden(datos);
    super(datos, nombres, (n) => info.get(n)!);
    this.pivoteCuerpo = new THREE.Vector3(...datos.partes.cuerpo.pivote);
    this.ejes = patas.map((pt) => new THREE.Vector3(...pt.eje).normalize());
    this.pies = patas.map((pt) => new THREE.Vector3(...pt.pie));
    this.ojo = new THREE.Vector3(...datos.puntos.ojo.pos);
    this.testigoLuz = new THREE.Vector3(...datos.puntos.testigo_luz.pos);
    this.tibias = patas.map((pt) => this.indice.get(`pata${pt.indice}_tibia`)!);
    this.iCabeza = this.indice.get('cabeza')!;
    this.iTestigo = this.indice.get('testigo')!;
  }

  /** Matriz de mundo del cuerpo para una raíz y una pose. */
  cuerpo(raiz: THREE.Matrix4, pose: PoseReptador, out: THREE.Matrix4): THREE.Matrix4 {
    const c = pose.cuerpo;
    this.e.set(c.cabeceo, c.guinada, c.alabeo, 'YXZ');
    this.q.setFromEuler(this.e);
    this.v.set(this.pivoteCuerpo.x + c.x, this.pivoteCuerpo.y + c.y, this.pivoteCuerpo.z + c.z);
    this.m4.compose(this.v, this.q, UNO);
    return out.multiplyMatrices(raiz, this.m4);
  }

  /**
   * Las 23 matrices de mundo en `out` (en el orden de `partes`) a partir de la del cuerpo, la pose
   * de cabeza, brazos y testigo, y los ángulos de cada pata.
   */
  componerPose(cuerpo: THREE.Matrix4, pose: PoseReptador, patas: readonly AngulosPatas[], out: THREE.Matrix4[]): void {
    for (let i = 0; i < this.partes.length; i++) {
      const p = this.partes[i];
      const m = out[i];
      if (p.tipo === 'cuerpo') { m.copy(cuerpo); continue; }
      switch (p.tipo) {
        case 'cabeza':
          this.q.setFromAxisAngle(Y, pose.cabeza.guinada).multiply(this.q2.setFromAxisAngle(X, pose.cabeza.cabeceo));
          break;
        case 'brazo_i':
          this.q.setFromAxisAngle(Y, pose.brazoI.abertura).multiply(this.q2.setFromAxisAngle(X, pose.brazoI.elevacion));
          break;
        case 'brazo_d':
          // abertura positiva = hacia fuera: en el brazo derecho es giro negativo alrededor de +y
          this.q.setFromAxisAngle(Y, -pose.brazoD.abertura).multiply(this.q2.setFromAxisAngle(X, pose.brazoD.elevacion));
          break;
        case 'coxa':
          this.q.setFromAxisAngle(Y, patas[p.pata].guinada);
          break;
        case 'femur':
          this.q.setFromAxisAngle(this.ejes[p.pata], patas[p.pata].femur);
          break;
        case 'tibia':
          this.q.setFromAxisAngle(this.ejes[p.pata], patas[p.pata].tibia);
          break;
        default:
          this.q.identity();
      }
      this.m4.compose(p.pivote, this.q, UNO);
      m.multiplyMatrices(out[p.padre], this.m4);
    }
  }

  /** Pie `i` en el mundo a partir de las matrices compuestas. */
  pie(i: number, mats: THREE.Matrix4[], out: THREE.Vector3): THREE.Vector3 {
    return out.copy(this.pies[i]).applyMatrix4(mats[this.tibias[i]]);
  }

  /** Ojo en el mundo y dirección a la que mira (unitaria). */
  ojoMundo(mats: THREE.Matrix4[], pos: THREE.Vector3, dir: THREE.Vector3): void {
    const m = mats[this.iCabeza];
    pos.copy(this.ojo).applyMatrix4(m);
    dir.set(0, 0, -1).transformDirection(m);
  }

  testigoMundo(mats: THREE.Matrix4[], pos: THREE.Vector3): THREE.Vector3 {
    return pos.copy(this.testigoLuz).applyMatrix4(mats[this.iTestigo]);
  }
}
