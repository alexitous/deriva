// Reptador: dron de mantenimiento rápido que persigue al jugador y le golpea cuerpo a cuerpo.
// Estados: aparecer → perseguir ⇄ atacar, aturdido (daño fuerte), morir → inactivo.

import { Dron, type ContextoDron } from './dron';
import type { JugadorObjetivo } from './tipos';

export type { ContextoDron } from './dron';
export { ALTURA_ATAQUE } from './dron';

/** Holgura con la que el golpe aún acierta si el jugador retrocede durante la carga, m. */
export const MARGEN_GOLPE = 0.2;

export class Reptador extends Dron {
  constructor() {
    super('reptador');
  }

  /** Progreso de la carga del ataque de 0 a 1 (0 fuera de `atacar`), para animar. */
  override get carga(): number {
    return this.estado === 'atacar' ? Math.min(1, this.t / this.datos.cargaAtaque) : 0;
  }

  private readonly dv: [number, number] = [0, 0];

  paso(dt: number, jugador: JugadorObjetivo, ctx: ContextoDron): void {
    if (this.estado === 'inactivo') return;
    this.t += dt;
    if (this.enfriamiento > 0) this.enfriamiento = Math.max(0, this.enfriamiento - dt);
    const d = this.datos;
    const dv = this.dv; // velocidad deseada
    dv[0] = 0;
    dv[1] = 0;

    switch (this.estado) {
      case 'aparecer':
        if (this.t >= d.tiempoAparicion + this.reaccion) this.cambiar('perseguir');
        break;
      case 'morir':
        this.pasoMorir(dt);
        return;
      case 'aturdido':
        if (this.t >= d.tiempoAturdido) this.cambiar('perseguir');
        break;
      case 'atacar': {
        this.mirarA(jugador.pos[0], jugador.pos[2]);
        if (this.t >= d.cargaAtaque) {
          const acierta = this.distSuperficie(jugador) <= d.alcance + MARGEN_GOLPE && this.alturaOk(jugador);
          if (acierta) jugador.recibirDano(d.dano, this.copiaCentro());
          ctx.eventos.emitir({
            tipo: 'ataque_golpe', id: this.id, modo: 'cuerpo', pos: this.copiaCentro(), dano: acierta ? d.dano : 0, acierta,
          });
          this.cambiar('perseguir');
        }
        break;
      }
      case 'perseguir': {
        const sup = this.distSuperficie(jugador);
        if (sup <= d.alcance && this.enfriamiento <= 0 && this.alturaOk(jugador)) {
          this.cambiar('atacar');
          this.enfriamiento = 1 / d.cadencia;
          this.mirarA(jugador.pos[0], jugador.pos[2]);
          ctx.eventos.emitir({
            tipo: 'ataque_inicio', id: this.id, modo: 'cuerpo', pos: this.copiaCentro(), duracion: d.cargaAtaque,
          });
          break;
        }
        // Se queda a la mitad de su alcance: pegado al jugador pero sin empujarle.
        if (sup > d.alcance * 0.5 && this.direccion(jugador)) {
          dv[0] = this.tmpDir[0] * d.velocidad;
          dv[1] = this.tmpDir[1] * d.velocidad;
        }
        break;
      }
    }

    if (this.estado === 'perseguir' || this.estado === 'atacar') this.separarSuave(ctx, dv, d.velocidad);
    this.acelerar(dv[0], dv[1], dt);
    if (this.estado === 'perseguir' && (this.vel[0] !== 0 || this.vel[1] !== 0)) {
      this.yaw = Math.atan2(-this.vel[0], -this.vel[1]);
    }
    this.mover(dt);
  }
}
