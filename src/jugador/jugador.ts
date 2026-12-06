import type { Entrada } from '../entrada/entrada';
import type { Vec3 } from '../nivel/tipos';

/** Lo único que el jugador necesita de la física (la implementa `fisica/mundo.ts`). */
export interface Cuerpo {
  pos(): Vec3;
  colocar(x: number, y: number, z: number): void;
  mover(dx: number, dy: number, dz: number): { enSuelo: boolean };
}

export const ALTURA_OJOS = 1.65;
export const VELOCIDAD = 4; // m/s
export const GRAVEDAD = 20; // m/s²

export class Jugador {
  yaw = 0;
  pitch = 0;
  enSuelo = false;
  private vy = 0;

  constructor(private readonly cuerpo: Cuerpo) {}

  /** Posición de los pies. */
  get pos(): Vec3 {
    return this.cuerpo.pos();
  }

  /** Posición de los ojos. */
  get ojos(): Vec3 {
    const p = this.cuerpo.pos();
    return [p[0], p[1] + ALTURA_OJOS, p[2]];
  }

  teletransportar(x: number, y: number, z: number): void {
    this.cuerpo.colocar(x, y, z);
    this.vy = 0;
    this.enSuelo = false;
  }

  /** Un paso de simulación: toma orientación y movimiento de `entrada`. */
  paso(dt: number, entrada: Entrada): void {
    this.yaw = entrada.yaw;
    this.pitch = entrada.pitch;
    let { x, z } = entrada.mover;
    const l = Math.hypot(x, z);
    if (l > 1) { x /= l; z /= l; }
    const s = Math.sin(this.yaw), c = Math.cos(this.yaw);
    // adelante = (-sin yaw, -cos yaw); derecha = (cos yaw, -sin yaw)
    const vx = (x * c - z * s) * VELOCIDAD;
    const vz = (-x * s - z * c) * VELOCIDAD;
    this.vy = this.enSuelo ? -1 : this.vy - GRAVEDAD * dt;
    const r = this.cuerpo.mover(vx * dt, this.vy * dt, vz * dt);
    this.enSuelo = r.enSuelo;
    if (this.enSuelo) this.vy = 0;
  }
}
