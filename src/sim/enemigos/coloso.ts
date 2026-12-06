// Coloso: dron pesado. Lento y con mucha vida; golpe de área con anticipación larga y embestida
// en línea recta cuando tiene al jugador a la vista a media distancia (se esquiva de lado; si choca
// con una pared queda aturdido). Punto débil: la espalda.
// Estados: aparecer → perseguir ⇄ atacar | embestir_aviso → embestir, aturdido, morir → inactivo.

import type { Vec3 } from '../../nivel/tipos';
import { COLOSO } from '../datos/enemigos';
import { Dron, type ContextoDron } from './dron';
import type { JugadorObjetivo } from './tipos';

/** Una puerta que el coloso puede romper (H3 definirá su forma real). */
export interface PuertaRompible {
  readonly id: number;
}

export class Coloso extends Dron {
  /** Dirección fijada al terminar el aviso de la embestida (unitaria, en x y z). */
  readonly dirEmbestida: [number, number] = [0, 0];
  /** Distancia recorrida en la embestida actual, m. */
  recorrido = 0;
  /** Segundos hasta poder volver a embestir. */
  enfriamientoEmbestida = 0;

  private golpeado = false;
  private readonly dv: [number, number] = [0, 0];

  constructor() {
    super('coloso');
  }

  /** Progreso del golpe de área o del aviso de la embestida, de 0 a 1. */
  override get carga(): number {
    if (this.estado === 'atacar') return Math.min(1, this.t / this.datos.cargaAtaque);
    if (this.estado === 'embestir_aviso') return Math.min(1, this.t / COLOSO.embAviso);
    return 0;
  }

  protected override reiniciarPropio(): void {
    this.recorrido = 0;
    this.golpeado = false;
    // Al aparecer no embiste de inmediato.
    this.enfriamientoEmbestida = 2;
  }

  /** Vector unitario hacia donde mira, en planta (x, z). */
  frente(out: [number, number]): [number, number] {
    out[0] = -Math.sin(this.yaw);
    out[1] = -Math.cos(this.yaw);
    return out;
  }

  private readonly tmpFrente: [number, number] = [0, 0];

  /** Punto débil: el golpe que llega por detrás hace más daño. */
  protected override danoEfectivo(cantidad: number, punto: Vec3): number {
    const dx = punto[0] - this.pos[0];
    const dz = punto[2] - this.pos[2];
    const m = Math.hypot(dx, dz);
    if (m < 1e-6) return cantidad;
    const f = this.frente(this.tmpFrente);
    const cos = (dx * f[0] + dz * f[1]) / m;
    if (cos > COLOSO.cosEspalda) return cantidad;
    this.espaldaUltima = true;
    return cantidad * COLOSO.multEspalda;
  }

  protected override alAturdir(): void {
    this.aturdimientoPared = false;
    this.cambiar('aturdido'); // cancela golpe, aviso o embestida
    this.vel[0] = 0;
    this.vel[1] = 0;
  }

  /**
   * Gancho para H3: el coloso rompe una puerta que le cierra el paso. Todavía no hace nada;
   * devuelve false para indicar que no se ha roto.
   */
  romperPuerta(_puerta: PuertaRompible): boolean {
    return false;
  }

  paso(dt: number, jugador: JugadorObjetivo, ctx: ContextoDron): void {
    if (this.estado === 'inactivo') return;
    this.t += dt;
    if (this.enfriamiento > 0) this.enfriamiento = Math.max(0, this.enfriamiento - dt);
    if (this.enfriamientoEmbestida > 0) this.enfriamientoEmbestida = Math.max(0, this.enfriamientoEmbestida - dt);
    const d = this.datos;
    const dv = this.dv;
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
        if (this.t >= this.tAturdido()) this.cambiar('perseguir');
        break;
      case 'atacar':
        this.mirarA(jugador.pos[0], jugador.pos[2]);
        if (this.t >= d.cargaAtaque) this.golpeArea(jugador, ctx);
        break;
      case 'embestir_aviso':
        // Apunta al jugador hasta el último instante: quien se mueve después, esquiva.
        this.mirarA(jugador.pos[0], jugador.pos[2]);
        if (this.t >= COLOSO.embAviso) this.iniciarEmbestida(jugador);
        break;
      case 'embestir':
        this.pasoEmbestida(dt, jugador, ctx);
        return;
      case 'perseguir':
        this.perseguir(jugador, ctx, dv);
        break;
    }

    if (this.estado === 'perseguir' || this.estado === 'atacar') this.separarSuave(ctx, dv, d.velocidad);
    this.acelerar(dv[0], dv[1], dt);
    if (this.estado === 'perseguir' && (this.vel[0] !== 0 || this.vel[1] !== 0)) {
      this.yaw = Math.atan2(-this.vel[0], -this.vel[1]);
    }
    this.mover(dt);
  }

  /** Duración del aturdimiento actual: el de un choque contra pared es largo. */
  private aturdimientoPared = false;
  private tAturdido(): number {
    return this.aturdimientoPared ? COLOSO.tiempoAturdidoPared : this.datos.tiempoAturdido;
  }

  private perseguir(j: JugadorObjetivo, ctx: ContextoDron, dv: [number, number]): void {
    const d = this.datos;
    this.aturdimientoPared = false;
    const sup = this.distSuperficie(j);
    if (sup <= d.alcance && this.enfriamiento <= 0 && this.alturaOk(j)) {
      this.cambiar('atacar');
      this.enfriamiento = 1 / d.cadencia;
      this.mirarA(j.pos[0], j.pos[2]);
      ctx.eventos.emitir({
        tipo: 'ataque_inicio', id: this.id, modo: 'area', pos: this.copiaCentro(), duracion: d.cargaAtaque,
      });
      return;
    }
    // Embestida: jugador a la vista, a media distancia y en el mismo nivel.
    if (
      this.enfriamientoEmbestida <= 0 && sup >= COLOSO.embMin && sup <= COLOSO.embMax && this.alturaOk(j) &&
      this.rejilla.lineaVision(this.pos[0], this.pos[2], j.pos[0], j.pos[2])
    ) {
      this.cambiar('embestir_aviso');
      this.vel[0] = 0;
      this.vel[1] = 0;
      this.mirarA(j.pos[0], j.pos[2]);
      ctx.eventos.emitir({
        tipo: 'ataque_inicio', id: this.id, modo: 'embestida', pos: this.copiaCentro(), duracion: COLOSO.embAviso,
      });
      return;
    }
    if (sup > d.alcance * 0.6 && this.direccion(j)) {
      dv[0] = this.tmpDir[0] * d.velocidad;
      dv[1] = this.tmpDir[1] * d.velocidad;
    }
  }

  /** Final de la carga del golpe: daña al jugador si sigue dentro del radio de área. */
  private golpeArea(j: JugadorObjetivo, ctx: ContextoDron): void {
    const d = this.datos;
    const acierta = this.distSuperficie(j) <= COLOSO.radioArea && this.alturaOk(j);
    if (acierta) j.recibirDano(d.dano, this.copiaCentro());
    ctx.eventos.emitir({
      tipo: 'ataque_golpe', id: this.id, modo: 'area', pos: this.copiaCentro(), dano: acierta ? d.dano : 0, acierta,
    });
    this.cambiar('perseguir');
  }

  private iniciarEmbestida(j: JugadorObjetivo): void {
    const dx = j.pos[0] - this.pos[0];
    const dz = j.pos[2] - this.pos[2];
    const m = Math.hypot(dx, dz) || 1;
    this.dirEmbestida[0] = dx / m;
    this.dirEmbestida[1] = dz / m;
    this.yaw = Math.atan2(-dx, -dz);
    this.recorrido = 0;
    this.golpeado = false;
    this.cambiar('embestir');
  }

  private pasoEmbestida(dt: number, j: JugadorObjetivo, ctx: ContextoDron): void {
    const v = COLOSO.embVelocidad;
    this.acelerar(this.dirEmbestida[0] * v, this.dirEmbestida[1] * v, dt, COLOSO.embAceleracion);
    const x0 = this.pos[0];
    const z0 = this.pos[2];
    const choca = this.mover(dt);
    this.recorrido += Math.hypot(this.pos[0] - x0, this.pos[2] - z0);

    // ¿Arrolla al jugador? Una sola vez por embestida.
    if (!this.golpeado && this.alturaOk(j) && this.distSuperficie(j) <= 0.05) {
      this.golpeado = true;
      j.recibirDano(COLOSO.embDano, this.copiaCentro());
      ctx.eventos.emitir({
        tipo: 'ataque_golpe', id: this.id, modo: 'embestida', pos: this.copiaCentro(), dano: COLOSO.embDano, acierta: true,
      });
      // Tras arrollar al jugador la embestida termina (no le empuja hasta la pared).
      this.vel[0] = 0;
      this.vel[1] = 0;
      this.enfriamientoEmbestida = COLOSO.embEnfriamiento;
      this.cambiar('perseguir');
      return;
    }
    if (choca) {
      this.vel[0] = 0;
      this.vel[1] = 0;
      this.aturdimientoPared = true;
      this.enfriamientoEmbestida = COLOSO.embEnfriamiento;
      this.cambiar('aturdido');
      ctx.eventos.emitir({
        tipo: 'embestida_choque', id: this.id, pos: this.copiaCentro(), duracion: COLOSO.tiempoAturdidoPared,
      });
      return;
    }
    if (this.recorrido >= COLOSO.embRecorrido) {
      this.enfriamientoEmbestida = COLOSO.embEnfriamiento;
      ctx.eventos.emitir({
        tipo: 'ataque_golpe', id: this.id, modo: 'embestida', pos: this.copiaCentro(), dano: 0, acierta: false,
      });
      this.cambiar('perseguir');
    }
  }
}
