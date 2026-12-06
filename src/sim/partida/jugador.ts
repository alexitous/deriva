import type { Vec3 } from '../../nivel/tipos';
import type { JugadorObjetivo } from '../enemigos/tipos';
import type { EventoJugador } from './eventos';

export const VIDA_JUGADOR = 100;
/** Segundos sin recibir daño antes de empezar a regenerar. */
export const REGEN_RETARDO = 6;
/** Vida regenerada por segundo (lenta). */
export const REGEN_TASA = 3;
export const RADIO_JUGADOR = 0.35;

/** Estado de vida del jugador dentro de la partida. */
export class JugadorPartida implements JugadorObjetivo {
  readonly pos: Vec3 = [0, 0, 0];
  readonly ojos: Vec3 = [0, 1.65, 0];
  readonly radio = RADIO_JUGADOR;
  vida: number;
  /** Dirección horizontal de la mira (x, z) normalizada; sirve para el ángulo de los golpes. */
  readonly frente: [number, number] = [0, -1];
  private sinDano = Infinity;

  constructor(
    readonly vidaMax: number,
    private readonly emitir: (e: EventoJugador) => void,
  ) {
    this.vida = vidaMax;
  }

  get vivo(): boolean {
    return this.vida > 0;
  }

  /** `punto` es el origen del golpe (el centro del atacante). */
  recibirDano(cantidad: number, punto: Vec3): void {
    if (!this.vivo || cantidad <= 0) return;
    this.vida = Math.max(0, this.vida - cantidad);
    this.sinDano = 0;
    let dx = punto[0] - this.ojos[0];
    const dy = punto[1] - this.ojos[1];
    let dz = punto[2] - this.ojos[2];
    const l = Math.hypot(dx, dy, dz);
    const direccion: Vec3 = l < 1e-9 ? [this.frente[0], 0, this.frente[1]] : [dx / l, dy / l, dz / l];
    dx = punto[0] - this.ojos[0];
    dz = punto[2] - this.ojos[2];
    const [fx, fz] = this.frente;
    // Derecha de la mira en el sistema de three.js: (-fz, fx).
    const angulo = Math.hypot(dx, dz) < 1e-9 ? 0 : Math.atan2(dx * -fz + dz * fx, dx * fx + dz * fz);
    this.emitir({ tipo: 'jugador_herido', cantidad, vida: this.vida, direccion, angulo });
    if (this.vida <= 0) this.emitir({ tipo: 'jugador_muerto' });
  }

  /** Regeneración lenta tras unos segundos sin daño. */
  paso(dt: number): void {
    if (!this.vivo) return;
    this.sinDano += dt;
    if (this.sinDano >= REGEN_RETARDO && this.vida < this.vidaMax) {
      this.vida = Math.min(this.vidaMax, this.vida + REGEN_TASA * dt);
    }
  }

  curar(cantidad: number): void {
    if (this.vivo) this.vida = Math.min(this.vidaMax, this.vida + cantidad);
  }
}
