// Base común de los drones: estado, movimiento sobre la rejilla, daño y utilidades.
// Cada tipo (reptador, escupidor, coloso) añade su `paso`.

import type { Vec3 } from '../../nivel/tipos';
import type { Azar } from '../azar';
import { ENEMIGOS, type DatosEnemigo, type TipoEnemigo } from '../datos/enemigos';
import type { CampoFlujo } from '../nav/flujo';
import { INALCANZABLE } from '../nav/flujo';
import type { Rejilla } from '../nav/rejilla';
import type { ColaEventos, Objetivo } from '../tipos';
import type { Proyectiles } from './proyectiles';
import type { EstadoDron, EventoEnemigo, JugadorObjetivo } from './tipos';

/** Diferencia de altura máxima pies-pies para poder atacar cuerpo a cuerpo, m. */
export const ALTURA_ATAQUE = 1.0;
/** Altura del jugador si no la declara, m. */
export const ALTURA_JUGADOR = 1.8;
/** Celdas del campo de flujo que el dron mira por delante para suavizar la ruta. */
const ANTICIPO = 6;

/** Rejilla y campo de flujo de un radio de agente. */
export interface Navegacion {
  readonly rejilla: Rejilla;
  readonly flujo: CampoFlujo;
}

/** Lo que el gestor comparte con cada dron en cada paso. */
export interface ContextoDron {
  readonly eventos: ColaEventos<EventoEnemigo>;
  readonly azar: Azar;
  /** Todos los huecos del gestor (para separarse); se ignoran los que no ocupan sitio. */
  readonly drones: readonly Dron[];
  /**
   * Opcional: los que ocupaban sitio al empezar el paso, en el orden de `drones` (más corto de
   * recorrer; hay que seguir mirando `ocupa`).
   */
  readonly ocupantes?: readonly Dron[];
  readonly proyectiles: Proyectiles;
  /** Rejilla y flujo para agentes de ese radio (una por radio distinto). */
  navegacion(radio: number): Navegacion;
}

export abstract class Dron implements Objetivo {
  id = 0;
  tipo: TipoEnemigo;
  datos: Readonly<DatosEnemigo>;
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

  protected rejilla!: Rejilla;
  protected flujo!: CampoFlujo;
  protected eventos: ColaEventos<EventoEnemigo> | null = null;
  protected readonly tmpDir: [number, number] = [0, 0];

  /** Radio del cuerpo, m (el de sus datos; se guarda aparte porque se lee muchísimo al separarse). */
  readonly radio: number;

  constructor(tipo: TipoEnemigo) {
    this.tipo = tipo;
    this.datos = ENEMIGOS[tipo];
    this.radio = this.datos.radio;
  }
  /** Cuenta como objetivo mientras no esté muriendo ni libre. */
  get vivo(): boolean {
    return this.estado !== 'inactivo' && this.estado !== 'morir';
  }
  /** Ocupa espacio físico (los cadáveres no estorban). */
  get ocupa(): boolean {
    return this.vivo;
  }
  /** Progreso de la carga o del aviso del ataque de 0 a 1 (0 fuera de ellos), para animar. */
  get carga(): number {
    return 0;
  }
  /** Rejilla de navegación de este dron (la de su radio). */
  get nav(): Rejilla {
    return this.rejilla;
  }

  /** Un paso de simulación. */
  abstract paso(dt: number, jugador: JugadorObjetivo, ctx: ContextoDron): void;

  /** Pone el dron en marcha en un hueco libre. */
  activar(id: number, x: number, y: number, z: number, ctx: ContextoDron): void {
    this.id = id;
    this.eventos = ctx.eventos;
    const nav = ctx.navegacion(this.radio);
    this.rejilla = nav.rejilla;
    this.flujo = nav.flujo;
    this.estado = 'aparecer';
    this.t = 0;
    this.vida = this.datos.vida;
    this.enfriamiento = 0;
    this.reaccion = this.datos.reaccion * ctx.azar.entre(0.7, 1.3);
    this.vel[0] = 0;
    this.vel[1] = 0;
    this.pos[0] = x;
    this.pos[1] = y;
    this.pos[2] = z;
    this.rejilla.resolverCirculo(this.pos, this.radio, y);
    const s = this.rejilla.sueloEn(this.pos[0], this.pos[2]);
    if (s > -Infinity) this.pos[1] = s;
    this.reiniciarPropio();
    this.actualizarCentro();
    ctx.eventos.emitir({ tipo: 'aparece', id, enemigo: this.tipo, pos: this.copiaCentro() });
  }

  /** Cada tipo borra aquí su estado propio al activarse. */
  protected reiniciarPropio(): void {}

  /** Libera el hueco sin eventos (reinicio). */
  desactivar(): void {
    this.estado = 'inactivo';
    this.vel[0] = 0;
    this.vel[1] = 0;
  }

  /** Daño realmente aplicado; el coloso lo multiplica si el golpe llega por la espalda. */
  protected danoEfectivo(cantidad: number, _punto: Vec3): number {
    return cantidad;
  }
  protected espaldaUltima = false;

  /** Se ha aturdido: cada tipo cancela lo que estuviera haciendo. */
  protected alAturdir(): void {
    this.cambiar('aturdido');
  }

  recibirDano(cantidad: number, punto: Vec3): void {
    if (!this.vivo || cantidad <= 0) return;
    this.espaldaUltima = false;
    cantidad = this.danoEfectivo(cantidad, punto);
    const espalda = this.espaldaUltima ? true : undefined;
    this.vida -= cantidad;
    const ev = this.eventos;
    if (this.vida <= 0) {
      this.vida = 0;
      ev?.emitir({ tipo: 'herido', id: this.id, pos: this.copiaCentro(), dano: cantidad, vida: 0, aturdido: false, espalda });
      this.cambiar('morir');
      ev?.emitir({
        tipo: 'muerte', id: this.id, enemigo: this.tipo, pos: this.copiaCentro(), creditos: this.datos.creditos,
      });
      return;
    }
    const aturde = cantidad >= this.datos.umbralAturdir;
    ev?.emitir({ tipo: 'herido', id: this.id, pos: this.copiaCentro(), dano: cantidad, vida: this.vida, aturdido: aturde, espalda });
    if (aturde) this.alAturdir(); // cancela la carga en curso
  }

  // ——— Navegación ———

  /** Calcula en `tmpDir` la dirección unitaria hacia el jugador por el campo de flujo; false si no hay camino. */
  protected direccion(jugador: JugadorObjetivo): boolean {
    const r = this.rejilla;
    const x = this.pos[0];
    const z = this.pos[2];
    let tx = jugador.pos[0];
    let tz = jugador.pos[2];
    this.directo = r.lineaVision(x, z, tx, tz);
    if (!this.directo) {
      const f = this.flujo;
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
    return this.dirigirA(tx, tz);
  }

  /** Pone en `tmpDir` la dirección unitaria hacia (tx, tz); false si ya está encima. */
  protected dirigirA(tx: number, tz: number): boolean {
    const dx = tx - this.pos[0];
    const dz = tz - this.pos[2];
    const m = Math.hypot(dx, dz);
    if (m < 1e-6) return false;
    this.tmpDir[0] = dx / m;
    this.tmpDir[1] = dz / m;
    return true;
  }

  /**
   * Suma a la velocidad deseada una repulsión suave de los vecinos para no amontonarse
   * (la separación dura la aplica el gestor) y la limita a `max`.
   */
  protected separarSuave(ctx: ContextoDron, dv: [number, number], max: number): void {
    const d = this.datos;
    let sx = 0;
    let sz = 0;
    const lista = ctx.ocupantes ?? ctx.drones;
    const p = this.pos;
    const ra = this.radio, sep = d.separacion * 2;
    for (let i = 0; i < lista.length; i++) {
      const o = lista[i];
      if (o === this || !o.ocupa) continue;
      const ex = p[0] - o.pos[0];
      const ez = p[2] - o.pos[2];
      const R = ra + o.radio + sep + 0.25;
      const q = ex * ex + ez * ez;
      if (q >= R * R || q < 1e-12) continue;
      const dist = Math.sqrt(q);
      const f = (R - dist) / R / dist;
      sx += ex * f;
      sz += ez * f;
    }
    dv[0] += sx * d.velocidad * 1.5;
    dv[1] += sz * d.velocidad * 1.5;
    const m = Math.hypot(dv[0], dv[1]);
    if (m > max) {
      dv[0] *= max / m;
      dv[1] *= max / m;
    }
  }

  /**
   * Integra la velocidad respetando paredes y huecos del suelo.
   * Devuelve true si algo le ha frenado o empujado (pared, borde del suelo).
   */
  mover(dt: number): boolean {
    const r = this.rejilla;
    const p = this.pos;
    let choca = false;
    const nx = p[0] + this.vel[0] * dt;
    if (r.sueloEn(nx, p[2]) > -Infinity) p[0] = nx;
    else {
      this.vel[0] = 0;
      choca = true;
    }
    const nz = p[2] + this.vel[1] * dt;
    if (r.sueloEn(p[0], nz) > -Infinity) p[2] = nz;
    else {
      this.vel[1] = 0;
      choca = true;
    }
    return this.asentar() || choca;
  }

  /** Saca al dron de las paredes y lo apoya en el suelo. Devuelve true si ha tenido que corregir. */
  asentar(): boolean {
    const r = this.rejilla;
    const p = this.pos;
    const tocado = r.resolverCirculo(p, this.radio, p[1]);
    const s = r.sueloEn(p[0], p[2]);
    if (s > -Infinity) p[1] = s;
    this.actualizarCentro();
    return tocado;
  }

  // ——— Utilidades ———

  protected cambiar(e: EstadoDron): void {
    this.estado = e;
    this.t = 0;
  }

  protected acelerar(vx: number, vz: number, dt: number, aceleracion = this.datos.aceleracion): void {
    const ex = vx - this.vel[0];
    const ez = vz - this.vel[1];
    const m = Math.hypot(ex, ez);
    const max = aceleracion * dt;
    if (m <= max) {
      this.vel[0] = vx;
      this.vel[1] = vz;
    } else {
      this.vel[0] += (ex * max) / m;
      this.vel[1] += (ez * max) / m;
    }
  }

  protected frenar(dt: number, factor: number): void {
    this.acelerar(0, 0, dt * factor);
  }

  protected mirarA(x: number, z: number): void {
    this.yaw = Math.atan2(-(x - this.pos[0]), -(z - this.pos[2]));
  }

  /** Distancia horizontal entre superficies dron-jugador. */
  distSuperficie(j: JugadorObjetivo): number {
    return Math.hypot(j.pos[0] - this.pos[0], j.pos[2] - this.pos[2]) - this.radio - j.radio;
  }

  protected alturaOk(j: JugadorObjetivo): boolean {
    return Math.abs(j.pos[1] - this.pos[1]) <= ALTURA_ATAQUE;
  }

  /** Efectos comunes de la fase `morir`: frena y libera el hueco al acabar la animación. */
  protected pasoMorir(dt: number): void {
    this.frenar(dt, 4);
    if (this.t >= this.datos.tiempoMuerte) this.estado = 'inactivo';
    this.mover(dt);
  }

  actualizarCentro(): void {
    this.centro[0] = this.pos[0];
    this.centro[1] = this.pos[1] + this.datos.altura / 2;
    this.centro[2] = this.pos[2];
  }

  protected copiaCentro(): Vec3 {
    return [this.centro[0], this.centro[1], this.centro[2]];
  }
}
