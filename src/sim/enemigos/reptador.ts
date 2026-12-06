// Reptador: dron de mantenimiento rápido que persigue al jugador y le golpea cuerpo a cuerpo.
// Estados: aparecer → perseguir ⇄ atacar, aturdido (daño fuerte), morir → inactivo.

import type { Vec3 } from '../../nivel/tipos';
import type { Azar } from '../azar';
import { ENEMIGOS, type DatosEnemigo, type TipoEnemigo } from '../datos/enemigos';
import type { CampoFlujo } from '../nav/flujo';
import { INALCANZABLE } from '../nav/flujo';
import type { Rejilla } from '../nav/rejilla';
import type { ColaEventos, Objetivo } from '../tipos';
import type { EstadoDron, EventoEnemigo, JugadorObjetivo } from './tipos';

/** Holgura con la que el golpe aún acierta si el jugador retrocede durante la carga, m. */
export const MARGEN_GOLPE = 0.2;
/** Diferencia de altura máxima pies-pies para poder atacar, m. */
export const ALTURA_ATAQUE = 1.0;
/** Celdas del campo de flujo que el dron mira por delante para suavizar la ruta. */
const ANTICIPO = 6;

/** Lo que el gestor comparte con cada dron en cada paso. */
export interface ContextoDron {
  readonly rejilla: Rejilla;
  readonly flujo: CampoFlujo;
  readonly eventos: ColaEventos<EventoEnemigo>;
  readonly azar: Azar;
  /** Todos los huecos del gestor (para separarse); se ignoran los que no ocupan sitio. */
  readonly drones: readonly Reptador[];
}

export class Reptador implements Objetivo {
  id = 0;
  tipo: TipoEnemigo = 'reptador';
  datos: Readonly<DatosEnemigo> = ENEMIGOS.reptador;
  estado: EstadoDron = 'inactivo';
  /** Pies del dron. */
  readonly pos: Vec3 = [0, 0, 0];
  /** Centro de la esfera de impacto (se actualiza en el sitio). */
  readonly centro: Vec3 = [0, 0, 0];
  /** Velocidad horizontal (x, z), m/s. */
  readonly vel: [number, number] = [0, 0];
  /** Orientación como el yaw de three.js (0 mira a -Z). */
  yaw = 0;
  vida = 0;
  /** Tiempo en el estado actual, s. */
  t = 0;
  /** Tiempo que falta para poder iniciar otro ataque, s. */
  enfriamiento = 0;
  /** Retardo de reacción sorteado al aparecer, s. */
  reaccion = 0;
  /** true si en el último paso iba directo al jugador por tener línea de visión. */
  directo = false;

  private eventos: ColaEventos<EventoEnemigo> | null = null;

  get radio(): number {
    return this.datos.radio;
  }
  /** Cuenta como objetivo mientras no esté muriendo ni libre. */
  get vivo(): boolean {
    return this.estado !== 'inactivo' && this.estado !== 'morir';
  }
  /** Ocupa espacio físico (los cadáveres no estorban). */
  get ocupa(): boolean {
    return this.vivo;
  }
  /** Progreso de la carga del ataque de 0 a 1 (0 fuera de `atacar`), para animar. */
  get carga(): number {
    return this.estado === 'atacar' ? Math.min(1, this.t / this.datos.cargaAtaque) : 0;
  }

  /** Pone el dron en marcha en un hueco libre. */
  activar(id: number, tipo: TipoEnemigo, x: number, y: number, z: number, ctx: ContextoDron): void {
    this.id = id;
    this.tipo = tipo;
    this.datos = ENEMIGOS[tipo];
    this.eventos = ctx.eventos;
    this.estado = 'aparecer';
    this.t = 0;
    this.vida = this.datos.vida;
    this.enfriamiento = 0;
    this.reaccion = this.sortearReaccion(ctx.azar);
    this.vel[0] = 0;
    this.vel[1] = 0;
    this.pos[0] = x;
    this.pos[1] = y;
    this.pos[2] = z;
    ctx.rejilla.resolverCirculo(this.pos, this.radio, y);
    const s = ctx.rejilla.sueloEn(this.pos[0], this.pos[2]);
    if (s > -Infinity) this.pos[1] = s;
    this.actualizarCentro();
    ctx.eventos.emitir({ tipo: 'aparece', id, enemigo: tipo, pos: this.copiaCentro() });
  }

  /** Libera el hueco sin eventos (reinicio). */
  desactivar(): void {
    this.estado = 'inactivo';
    this.vel[0] = 0;
    this.vel[1] = 0;
  }

  recibirDano(cantidad: number, _punto: Vec3): void {
    if (!this.vivo || cantidad <= 0) return;
    this.vida -= cantidad;
    const ev = this.eventos;
    if (this.vida <= 0) {
      this.vida = 0;
      ev?.emitir({ tipo: 'herido', id: this.id, pos: this.copiaCentro(), dano: cantidad, vida: 0, aturdido: false });
      this.cambiar('morir');
      ev?.emitir({
        tipo: 'muerte', id: this.id, enemigo: this.tipo, pos: this.copiaCentro(), creditos: this.datos.creditos,
      });
      return;
    }
    const aturde = cantidad >= this.datos.umbralAturdir;
    ev?.emitir({ tipo: 'herido', id: this.id, pos: this.copiaCentro(), dano: cantidad, vida: this.vida, aturdido: aturde });
    if (aturde) this.cambiar('aturdido'); // cancela la carga en curso
  }

  /** Un paso de simulación. */
  paso(dt: number, jugador: JugadorObjetivo, ctx: ContextoDron): void {
    if (this.estado === 'inactivo') return;
    this.t += dt;
    if (this.enfriamiento > 0) this.enfriamiento = Math.max(0, this.enfriamiento - dt);
    const d = this.datos;
    let dvx = 0; // velocidad deseada
    let dvz = 0;

    switch (this.estado) {
      case 'aparecer':
        if (this.t >= d.tiempoAparicion + this.reaccion) this.cambiar('perseguir');
        break;
      case 'morir':
        this.frenar(dt, 4);
        if (this.t >= d.tiempoMuerte) this.estado = 'inactivo';
        this.mover(dt, ctx);
        return;
      case 'aturdido':
        if (this.t >= d.tiempoAturdido) this.cambiar('perseguir');
        break;
      case 'atacar': {
        this.mirarA(jugador.pos[0], jugador.pos[2]);
        if (this.t >= d.cargaAtaque) {
          const acierta = this.distSuperficie(jugador) <= d.alcance + MARGEN_GOLPE && this.alturaOk(jugador);
          if (acierta) jugador.recibirDano(d.dano, this.copiaCentro());
          ctx.eventos.emitir({ tipo: 'ataque_golpe', id: this.id, pos: this.copiaCentro(), dano: acierta ? d.dano : 0, acierta });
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
          ctx.eventos.emitir({ tipo: 'ataque_inicio', id: this.id, pos: this.copiaCentro(), duracion: d.cargaAtaque });
          break;
        }
        // Se queda a la mitad de su alcance: pegado al jugador pero sin empujarle.
        if (sup > d.alcance * 0.5) {
          const dir = this.direccion(jugador, ctx);
          if (dir) {
            dvx = this.tmpDir[0] * d.velocidad;
            dvz = this.tmpDir[1] * d.velocidad;
          }
        }
        break;
      }
    }

    if (this.estado === 'perseguir' || this.estado === 'atacar') {
      // Separación suave para no amontonarse (la dura la aplica el gestor).
      let sx = 0;
      let sz = 0;
      for (const o of ctx.drones) {
        if (o === this || !o.ocupa) continue;
        const ex = this.pos[0] - o.pos[0];
        const ez = this.pos[2] - o.pos[2];
        const R = this.radio + o.radio + d.separacion * 2 + 0.25;
        const q = ex * ex + ez * ez;
        if (q >= R * R || q < 1e-12) continue;
        const dist = Math.sqrt(q);
        const f = (R - dist) / R / dist;
        sx += ex * f;
        sz += ez * f;
      }
      dvx += sx * d.velocidad * 1.5;
      dvz += sz * d.velocidad * 1.5;
      const m = Math.hypot(dvx, dvz);
      if (m > d.velocidad) {
        dvx *= d.velocidad / m;
        dvz *= d.velocidad / m;
      }
    }
    this.acelerar(dvx, dvz, dt);
    if (this.estado === 'perseguir' && (this.vel[0] !== 0 || this.vel[1] !== 0)) {
      this.yaw = Math.atan2(-this.vel[0], -this.vel[1]);
    }
    this.mover(dt, ctx);
  }

  // ——— Navegación ———

  private readonly tmpDir: [number, number] = [0, 0];

  /** Calcula en `tmpDir` la dirección unitaria a seguir; false si no hay camino. */
  private direccion(jugador: JugadorObjetivo, ctx: ContextoDron): boolean {
    const r = ctx.rejilla;
    const x = this.pos[0];
    const z = this.pos[2];
    let tx = jugador.pos[0];
    let tz = jugador.pos[2];
    this.directo = r.lineaVision(x, z, tx, tz);
    if (!this.directo) {
      const f = ctx.flujo;
      const celda = r.transitableCercana(r.indice(x, z), 3);
      if (celda < 0) return false;
      let mejor = f.siguiente(celda);
      if (mejor < 0) {
        if (f.dist[celda] === INALCANZABLE) return false;
        mejor = celda; // ya está en la celda destino
      }
      // Tira de la cuerda: el punto más lejano del camino que aún se ve.
      let c = mejor;
      for (let k = 1; k < ANTICIPO; k++) {
        const n = f.siguiente(c);
        if (n < 0 || !r.lineaVision(x, z, r.centroX(n), r.centroZ(n))) break;
        c = n;
        mejor = n;
      }
      tx = r.centroX(mejor);
      tz = r.centroZ(mejor);
    }
    const dx = tx - x;
    const dz = tz - z;
    const m = Math.hypot(dx, dz);
    if (m < 1e-6) return false;
    this.tmpDir[0] = dx / m;
    this.tmpDir[1] = dz / m;
    return true;
  }

  /** Integra la velocidad respetando paredes y huecos del suelo. */
  mover(dt: number, ctx: ContextoDron): void {
    const r = ctx.rejilla;
    const p = this.pos;
    const nx = p[0] + this.vel[0] * dt;
    if (r.sueloEn(nx, p[2]) > -Infinity) p[0] = nx;
    else this.vel[0] = 0;
    const nz = p[2] + this.vel[1] * dt;
    if (r.sueloEn(p[0], nz) > -Infinity) p[2] = nz;
    else this.vel[1] = 0;
    this.asentar(ctx);
  }

  /** Saca al dron de las paredes y lo apoya en el suelo. */
  asentar(ctx: ContextoDron): void {
    const r = ctx.rejilla;
    const p = this.pos;
    r.resolverCirculo(p, this.radio, p[1]);
    const s = r.sueloEn(p[0], p[2]);
    if (s > -Infinity) p[1] = s;
    this.actualizarCentro();
  }

  // ——— Utilidades ———

  private cambiar(e: EstadoDron): void {
    this.estado = e;
    this.t = 0;
  }

  private sortearReaccion(azar: Azar): number {
    return this.datos.reaccion * azar.entre(0.7, 1.3);
  }

  private acelerar(vx: number, vz: number, dt: number): void {
    const ex = vx - this.vel[0];
    const ez = vz - this.vel[1];
    const m = Math.hypot(ex, ez);
    const max = this.datos.aceleracion * dt;
    if (m <= max) {
      this.vel[0] = vx;
      this.vel[1] = vz;
    } else {
      this.vel[0] += (ex * max) / m;
      this.vel[1] += (ez * max) / m;
    }
  }

  private frenar(dt: number, factor: number): void {
    this.acelerar(0, 0, dt * factor);
  }

  private mirarA(x: number, z: number): void {
    this.yaw = Math.atan2(-(x - this.pos[0]), -(z - this.pos[2]));
  }

  /** Distancia horizontal entre superficies dron-jugador. */
  distSuperficie(j: JugadorObjetivo): number {
    return Math.hypot(j.pos[0] - this.pos[0], j.pos[2] - this.pos[2]) - this.radio - j.radio;
  }

  private alturaOk(j: JugadorObjetivo): boolean {
    return Math.abs(j.pos[1] - this.pos[1]) <= ALTURA_ATAQUE;
  }

  actualizarCentro(): void {
    this.centro[0] = this.pos[0];
    this.centro[1] = this.pos[1] + this.datos.altura / 2;
    this.centro[2] = this.pos[2];
  }

  private copiaCentro(): Vec3 {
    return [this.centro[0], this.centro[1], this.centro[2]];
  }
}
