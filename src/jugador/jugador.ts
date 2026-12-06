import type { Entrada } from '../entrada/entrada';
import type { Vec3 } from '../nivel/tipos';
import {
  aproximar, balanceo, ControlSalto, decidirAgachado, direccionMundo, OJOS_AGACHADO, OJOS_DE_PIE,
  PASOS_POR_METRO, suavizar, VEL_ANDAR, VEL_SALTO, velocidadMaxima, type Vec2,
} from './movimiento';

/** Lo único que el jugador necesita de la física (la implementa `fisica/mundo.ts`). */
export interface Cuerpo {
  pos(): Vec3;
  colocar(x: number, y: number, z: number): void;
  mover(dx: number, dy: number, dz: number): { enSuelo: boolean };
  fijarAltura(altura: number): void;
  hayEspacio(altura: number): boolean;
}

export const ALTURA_OJOS = OJOS_DE_PIE;
export const ALTURA_PIE = 1.8;
export const ALTURA_AGACHADO = 1.2;
export const VELOCIDAD = VEL_ANDAR; // m/s
export const GRAVEDAD = 20; // m/s²
const TASA_PIES = 25; // suavizado vertical de la cámara
const TASA_OJOS = 14; // suavizado de la altura de ojos al agacharse

export class Jugador {
  yaw = 0;
  pitch = 0;
  enSuelo = false;
  agachado = false;
  corriendo = false;
  /** Balanceo de cámara al andar; se puede desactivar. */
  balanceo = true;
  /** Velocidad horizontal real (m/s). */
  vel = 0;
  private vy = 0;
  private vh: Vec2 = [0, 0];
  private alturaOjos = OJOS_DE_PIE;
  /** Altura de los pies suavizada para la cámara: la física vibra ±2 cm al andar. */
  private piesY = 0;
  private fase = 0;
  private intensidad = 0;
  private readonly salto = new ControlSalto();

  constructor(private readonly cuerpo: Cuerpo) {}

  /** Posición de los pies. */
  get pos(): Vec3 {
    return this.cuerpo.pos();
  }

  /** Posición de los ojos (con el balanceo si está activado). */
  get ojos(): Vec3 {
    const p = this.cuerpo.pos();
    let lat = 0, ver = 0;
    if (this.balanceo) [lat, ver] = balanceo(this.fase, this.intensidad);
    // derecha = (cos yaw, -sin yaw)
    return [p[0] + Math.cos(this.yaw) * lat, this.piesY + this.alturaOjos + ver, p[2] - Math.sin(this.yaw) * lat];
  }

  teletransportar(x: number, y: number, z: number): void {
    if (this.agachado) this.cuerpo.fijarAltura(ALTURA_PIE);
    this.agachado = false;
    this.corriendo = false;
    this.alturaOjos = OJOS_DE_PIE;
    this.cuerpo.colocar(x, y, z);
    this.piesY = this.cuerpo.pos()[1];
    this.vy = 0;
    this.vh = [0, 0];
    this.vel = 0;
    this.fase = 0;
    this.intensidad = 0;
    this.salto.reiniciar();
    this.enSuelo = false;
  }

  /** Un paso de simulación: toma orientación y movimiento de `entrada`. */
  paso(dt: number, entrada: Entrada): void {
    this.yaw = entrada.yaw;
    this.pitch = entrada.pitch;

    // Agacharse: no se levanta si no cabe de pie.
    const antes = this.agachado;
    this.agachado = decidirAgachado(antes, entrada.agachar, () => this.cuerpo.hayEspacio(ALTURA_PIE));
    if (this.agachado !== antes) this.cuerpo.fijarAltura(this.agachado ? ALTURA_AGACHADO : ALTURA_PIE);
    this.alturaOjos = suavizar(this.alturaOjos, this.agachado ? OJOS_AGACHADO : OJOS_DE_PIE, dt, TASA_OJOS);

    let { x, z } = entrada.mover;
    const l = Math.hypot(x, z);
    if (l > 1) { x /= l; z /= l; }
    this.corriendo = entrada.correr && !this.agachado && l > 0.1 && z > -0.1;
    const vmax = velocidadMaxima(this.agachado, this.corriendo);
    const [dx, dz] = direccionMundo(x, z, this.yaw);
    this.vh = aproximar(this.vh, [dx * vmax, dz * vmax], dt, this.enSuelo);

    // Salto (con tiempo de gracia y búfer) y gravedad.
    if (this.salto.actualizar(dt, this.enSuelo, entrada.consumirSalto())) {
      this.vy = VEL_SALTO;
      this.enSuelo = false;
    } else {
      this.vy = this.enSuelo ? -1 : this.vy - GRAVEDAD * dt;
    }

    const antes3 = this.cuerpo.pos();
    const r = this.cuerpo.mover(this.vh[0] * dt, this.vy * dt, this.vh[1] * dt);
    this.enSuelo = r.enSuelo && this.vy <= 0;
    const ahora = this.cuerpo.pos();
    // `vel` es la velocidad real (descuenta lo que absorbe una pared). `vh` se conserva tal cual:
    // realimentarla frenaba en seco ante un escalón y el autoescalón nunca cogía carrerilla.
    this.vel = Math.hypot(ahora[0] - antes3[0], ahora[2] - antes3[2]) / dt;
    if (this.enSuelo) this.vy = 0;
    else if (r.enSuelo === false && this.vy > 0 && ahora[1] - antes3[1] < this.vy * dt * 0.5) this.vy = 0; // golpe de cabeza

    this.piesY = suavizar(this.piesY, ahora[1], dt, TASA_PIES);

    // Balanceo: la fase avanza con la distancia recorrida.
    const objetivo = this.enSuelo ? Math.min(1, this.vel / VEL_ANDAR) : 0;
    this.intensidad = suavizar(this.intensidad, objetivo, dt, 10);
    if (this.enSuelo) this.fase += this.vel * dt * PASOS_POR_METRO * Math.PI * 2;
  }
}
