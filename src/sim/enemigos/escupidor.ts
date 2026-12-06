// Escupidor: dron de fuego a distancia. Se coloca a 8-14 m del jugador con línea de visión,
// carga el disparo (anticipación visible) y suelta un proyectil lento. Si el jugador se acerca
// o lo pierde de vista, busca otra posición.
// Estados: aparecer → recolocar ⇄ atacar, aturdido (daño fuerte), morir → inactivo.

import type { Vec3 } from '../../nivel/tipos';
import { ESCUPIDOR } from '../datos/enemigos';
import { Dron, type ContextoDron } from './dron';
import type { JugadorObjetivo } from './tipos';

/** Margen sobre la banda ideal dentro del cual aún dispara sin moverse, m. */
const TOLERANCIA = 1.0;
/** Segundos entre dos búsquedas de posición cuando no encuentra ninguna. */
const REPLAN = 0.35;
/** Intentos fallidos seguidos tras los que se considera acorralado. */
const ACORRALADO = 4;
/** Distancia a la que da por alcanzado su destino, m. */
const LLEGADA = 0.3;

export class Escupidor extends Dron {
  /** Destino elegido al recolocarse (válido si `hayDestino`). */
  readonly destino: [number, number] = [0, 0];
  hayDestino = false;
  /** Veces seguidas que la búsqueda no ha dado una posición mejor. */
  fallos = 0;
  /** true si en el último paso tenía línea de visión con el jugador. */
  ve = false;

  private replan = 0;
  /** Tiempo que lleva recolocándose hacia el destino actual, s. */
  private viaje = 0;
  private readonly dv: [number, number] = [0, 0];
  private readonly origen: Vec3 = [0, 0, 0];
  private readonly dir: Vec3 = [0, 0, 0];

  constructor() {
    super('escupidor');
  }

  override get carga(): number {
    return this.estado === 'atacar' ? Math.min(1, this.t / this.datos.cargaAtaque) : 0;
  }

  protected override reiniciarPropio(): void {
    this.hayDestino = false;
    this.fallos = 0;
    this.replan = 0;
    this.viaje = 0;
    this.ve = false;
  }

  paso(dt: number, jugador: JugadorObjetivo, ctx: ContextoDron): void {
    if (this.estado === 'inactivo') return;
    this.t += dt;
    if (this.enfriamiento > 0) this.enfriamiento = Math.max(0, this.enfriamiento - dt);
    const d = this.datos;
    const dv = this.dv;
    dv[0] = 0;
    dv[1] = 0;

    switch (this.estado) {
      case 'aparecer':
        if (this.t >= d.tiempoAparicion + this.reaccion) this.cambiar('recolocar');
        break;
      case 'morir':
        this.pasoMorir(dt);
        return;
      case 'aturdido':
        if (this.t >= d.tiempoAturdido) this.cambiar('recolocar');
        break;
      case 'atacar':
        this.mirarA(jugador.pos[0], jugador.pos[2]);
        if (this.t >= d.cargaAtaque) this.disparar(jugador, ctx);
        break;
      case 'recolocar':
        this.recolocar(dt, jugador, ctx, dv);
        break;
    }

    if (this.estado === 'recolocar' || this.estado === 'atacar') this.separarSuave(ctx, dv, d.velocidad);
    this.acelerar(dv[0], dv[1], dt);
    if (this.estado === 'recolocar') {
      // Con el jugador a la vista le mira aunque se mueva; si no, mira hacia donde va.
      if (this.ve) this.mirarA(jugador.pos[0], jugador.pos[2]);
      else if (this.vel[0] !== 0 || this.vel[1] !== 0) this.yaw = Math.atan2(-this.vel[0], -this.vel[1]);
    }
    this.mover(dt);
  }

  /** ¿Puede disparar desde donde está? Línea de visión y distancia dentro de la banda (con tolerancia). */
  private puedeDisparar(dist: number): boolean {
    if (!this.ve) return false;
    const minimo = this.fallos >= ACORRALADO ? ESCUPIDOR.distMinAcorralado : ESCUPIDOR.distMin - TOLERANCIA;
    return dist >= minimo && dist <= ESCUPIDOR.distMax + TOLERANCIA;
  }

  private recolocar(dt: number, j: JugadorObjetivo, ctx: ContextoDron, dv: [number, number]): void {
    const d = this.datos;
    const r = this.rejilla;
    const px = j.pos[0];
    const pz = j.pos[2];
    const dist = Math.hypot(px - this.pos[0], pz - this.pos[2]);
    this.ve = r.lineaVision(this.pos[0], this.pos[2], px, pz);
    if (this.replan > 0) this.replan -= dt;

    // Posición buena: se queda y dispara cuando puede.
    if (this.puedeDisparar(dist)) {
      this.hayDestino = false;
      if (this.enfriamiento <= 0 && this.mismoPiso(j)) {
        this.cambiar('atacar');
        this.enfriamiento = 1 / d.cadencia;
        this.mirarA(px, pz);
        ctx.eventos.emitir({
          tipo: 'ataque_inicio', id: this.id, modo: 'disparo', pos: this.copiaCentro(), duracion: d.cargaAtaque,
        });
        return;
      }
      // En la banda ideal se queda quieto; algo fuera de ella (dentro de la tolerancia) se corrige.
      if (dist >= ESCUPIDOR.distMin && dist <= ESCUPIDOR.distMax) {
        this.fallos = 0;
        return;
      }
    }

    // Busca una posición mejor: la nueva búsqueda solo cuando no hay destino o se ha agotado.
    this.viaje += dt;
    if (this.hayDestino) {
      const ex = this.destino[0] - this.pos[0];
      const ez = this.destino[1] - this.pos[2];
      if (Math.hypot(ex, ez) < LLEGADA || this.viaje > 4) this.hayDestino = false;
    }
    // Si el jugador se ha movido y el destino ya no ve al jugador o queda fuera de banda, se descarta.
    if (this.hayDestino && !this.destinoValido(px, pz)) this.hayDestino = false;
    if (!this.hayDestino && this.replan <= 0) {
      this.elegirDestino(j, ctx, dist);
      this.replan = REPLAN;
    }
    if (this.hayDestino) {
      if (this.dirigirA(this.destino[0], this.destino[1])) {
        dv[0] = this.tmpDir[0] * d.velocidad;
        dv[1] = this.tmpDir[1] * d.velocidad;
      }
      return;
    }
    // Sin destino: si está lejos o sin visión, avanza por el campo de flujo hacia el jugador;
    // si está demasiado cerca, se aleja a la deriva en línea recta si hay sitio.
    if (dist > ESCUPIDOR.distMax || !this.ve) {
      if (this.direccion(j)) {
        dv[0] = this.tmpDir[0] * d.velocidad;
        dv[1] = this.tmpDir[1] * d.velocidad;
      }
    } else if (dist < ESCUPIDOR.distMin) {
      const ax = this.pos[0] - px;
      const az = this.pos[2] - pz;
      const m = Math.hypot(ax, az) || 1;
      const tx = this.pos[0] + (ax / m) * 1.5;
      const tz = this.pos[2] + (az / m) * 1.5;
      if (r.esTransitable(tx, tz) && r.lineaVision(this.pos[0], this.pos[2], tx, tz)) {
        dv[0] = (ax / m) * d.velocidad;
        dv[1] = (az / m) * d.velocidad;
      } else {
        this.fallos++;
      }
    }
  }

  /** Distancia vertical razonable para apuntar (no dispara a quien está en otro piso). */
  private mismoPiso(j: JugadorObjetivo): boolean {
    return Math.abs(j.pos[1] - this.pos[1]) <= 3;
  }

  /** ¿El destino actual sigue viendo al jugador y cae en la banda ideal? */
  private destinoValido(px: number, pz: number): boolean {
    const dd = Math.hypot(px - this.destino[0], pz - this.destino[1]);
    if (dd < ESCUPIDOR.distMin || dd > ESCUPIDOR.distMax) return false;
    return this.rejilla.lineaVision(this.destino[0], this.destino[1], px, pz);
  }

  /**
   * Prueba candidatos alrededor de sí mismo y se queda con el mejor: alcanzable en línea recta,
   * a la vista del jugador y dentro de la banda; prefiere el más cercano a la distancia media.
   */
  private elegirDestino(j: JugadorObjetivo, ctx: ContextoDron, distActual: number): void {
    const r = this.rejilla;
    const ideal = (ESCUPIDOR.distMin + ESCUPIDOR.distMax) / 2;
    let mejor = Infinity;
    let hallado = false;
    for (let k = 0; k < ESCUPIDOR.candidatos; k++) {
      const ang = ctx.azar.entre(0, Math.PI * 2);
      const rad = ctx.azar.entre(1.5, ESCUPIDOR.radioBusqueda);
      const cx = this.pos[0] + Math.cos(ang) * rad;
      const cz = this.pos[2] + Math.sin(ang) * rad;
      if (!r.esTransitable(cx, cz)) continue;
      const dd = Math.hypot(j.pos[0] - cx, j.pos[2] - cz);
      if (dd < ESCUPIDOR.distMin + 0.3 || dd > ESCUPIDOR.distMax - 0.3) continue;
      if (!r.lineaVision(this.pos[0], this.pos[2], cx, cz)) continue;
      if (!r.lineaVision(cx, cz, j.pos[0], j.pos[2])) continue;
      const puntos = Math.abs(dd - ideal) + 0.25 * rad;
      if (puntos < mejor) {
        mejor = puntos;
        this.destino[0] = cx;
        this.destino[1] = cz;
        hallado = true;
      }
    }
    this.hayDestino = hallado;
    this.viaje = 0;
    if (hallado) this.fallos = 0;
    else if (distActual < ESCUPIDOR.distMin || !this.ve) this.fallos++;
  }

  /** Final de la carga: suelta el proyectil si sigue viendo al jugador. */
  private disparar(j: JugadorObjetivo, ctx: ContextoDron): void {
    const r = this.rejilla;
    const ve = r.lineaVision(this.pos[0], this.pos[2], j.pos[0], j.pos[2]);
    this.ve = ve;
    if (ve) {
      const o = this.origen;
      o[0] = this.pos[0];
      o[1] = this.pos[1] + ESCUPIDOR.alturaBoca;
      o[2] = this.pos[2];
      const dir = this.dir;
      dir[0] = j.pos[0] - o[0];
      dir[1] = j.pos[1] + ESCUPIDOR.alturaBlanco - o[1];
      dir[2] = j.pos[2] - o[2];
      // Sale por delante del cuerpo para no chocar con su propio radio.
      const l = Math.hypot(dir[0], dir[1], dir[2]) || 1;
      o[0] += (dir[0] / l) * this.radio;
      o[2] += (dir[2] / l) * this.radio;
      ctx.proyectiles.disparar(this.id, o, dir, {
        velocidad: ESCUPIDOR.velProyectil, radio: ESCUPIDOR.radioProyectil, dano: this.datos.dano,
        radioArea: ESCUPIDOR.radioArea, vida: ESCUPIDOR.vidaProyectil,
      });
    } else {
      // Perdió de vista al jugador durante la carga: no dispara y recupera la cadencia.
      this.enfriamiento = Math.min(this.enfriamiento, 0.3);
    }
    this.cambiar('recolocar');
    this.hayDestino = false;
    this.replan = 0;
  }
}
