// Jerarquía del reptador calculada en CPU: de la raíz, la pose y los ángulos de las patas salen las
// 23 matrices de mundo (una por malla), sin nodos de three por dron.
import * as THREE from 'three';
import type { DatosReptador } from './datos';
import type { Pata } from './ik';
import type { PoseReptador } from './animacion';

/** Una malla del modelo: nombre, padre (índice en `partes`, -1 = cuerpo) y pivote relativo al padre. */
export interface ParteEsqueleto {
  nombre: string;
  padre: number;
  pivote: THREE.Vector3;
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

export class Esqueleto {
  readonly partes: ParteEsqueleto[] = [];
  /** Índice de cada nombre de malla. */
  readonly indice = new Map<string, number>();
  readonly pivoteCuerpo: THREE.Vector3;
  readonly ojo: THREE.Vector3;
  readonly testigoLuz: THREE.Vector3;
  private readonly ejes: THREE.Vector3[];
  private readonly pies: THREE.Vector3[];
  private readonly tmp = new THREE.Matrix4();
  private readonly q = new THREE.Quaternion();
  private readonly q2 = new THREE.Quaternion();
  private readonly v = new THREE.Vector3();
  private readonly e = new THREE.Euler(0, 0, 0, 'YXZ');

  constructor(datos: DatosReptador, private readonly patas: Pata[]) {
    const p = datos.partes;
    this.pivoteCuerpo = new THREE.Vector3(...p.cuerpo.pivote);
    const anadir = (nombre: string, padre: string | null, tipo: ParteEsqueleto['tipo'], pata = -1) => {
      this.indice.set(nombre, this.partes.length);
      this.partes.push({
        nombre,
        padre: padre ? this.indice.get(padre)! : -1,
        pivote: new THREE.Vector3(...p[nombre].pivote),
        tipo,
        pata,
      });
    };
    anadir('cuerpo', null, 'cuerpo');
    anadir('cabeza', 'cuerpo', 'cabeza');
    anadir('brazo_i', 'cuerpo', 'brazo_i');
    anadir('brazo_d', 'cuerpo', 'brazo_d');
    anadir('testigo', 'cuerpo', 'testigo');
    for (const pt of datos.patas) {
      const [c, f, t] = pt.nodos;
      anadir(c, 'cuerpo', 'coxa', pt.indice);
      anadir(f, c, 'femur', pt.indice);
      anadir(t, f, 'tibia', pt.indice);
    }
    this.ejes = patas.map((pt) => new THREE.Vector3(...pt.eje).normalize());
    this.pies = patas.map((pt) => new THREE.Vector3(...pt.pie));
    this.ojo = new THREE.Vector3(...datos.puntos.ojo.pos);
    this.testigoLuz = new THREE.Vector3(...datos.puntos.testigo_luz.pos);
  }

  /** Matriz de la raíz: posición, guiñada y escala uniforme. */
  raiz(x: number, y: number, z: number, yaw: number, esc: number, out: THREE.Matrix4): THREE.Matrix4 {
    this.q.setFromAxisAngle(Y, yaw);
    return out.compose(this.v.set(x, y, z), this.q, this.v2.set(esc, esc, esc));
  }
  private readonly v2 = new THREE.Vector3();

  /** Matriz de mundo del cuerpo para una raíz y una pose. */
  cuerpo(raiz: THREE.Matrix4, pose: PoseReptador, out: THREE.Matrix4): THREE.Matrix4 {
    const c = pose.cuerpo;
    this.e.set(c.cabeceo, c.guinada, c.alabeo, 'YXZ');
    this.q.setFromEuler(this.e);
    this.v.set(this.pivoteCuerpo.x + c.x, this.pivoteCuerpo.y + c.y, this.pivoteCuerpo.z + c.z);
    this.tmp.compose(this.v, this.q, UNO);
    return out.multiplyMatrices(raiz, this.tmp);
  }

  /**
   * Las 23 matrices de mundo en `out` (en el orden de `partes`) a partir de la del cuerpo, la pose
   * de cabeza, brazos y testigo, y los ángulos de cada pata.
   */
  componer(cuerpo: THREE.Matrix4, pose: PoseReptador, patas: readonly AngulosPatas[], out: THREE.Matrix4[]): void {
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
      this.tmp.compose(p.pivote, this.q, UNO);
      m.multiplyMatrices(out[p.padre], this.tmp);
    }
  }

  /** Pie `i` en el mundo a partir de las matrices compuestas. */
  pie(i: number, mats: THREE.Matrix4[], out: THREE.Vector3): THREE.Vector3 {
    const tibia = this.indice.get(`pata${this.patas[i].indice}_tibia`)!;
    return out.copy(this.pies[i]).applyMatrix4(mats[tibia]);
  }

  /** Ojo en el mundo y dirección a la que mira (unitaria). */
  ojoMundo(mats: THREE.Matrix4[], pos: THREE.Vector3, dir: THREE.Vector3): void {
    const m = mats[this.indice.get('cabeza')!];
    pos.copy(this.ojo).applyMatrix4(m);
    dir.set(0, 0, -1).transformDirection(m);
  }

  testigoMundo(mats: THREE.Matrix4[], pos: THREE.Vector3): THREE.Vector3 {
    return pos.copy(this.testigoLuz).applyMatrix4(mats[this.indice.get('testigo')!]);
  }
}
