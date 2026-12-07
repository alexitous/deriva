// Ciclo de una partida: paseo (sin partida) → jugando ⇄ pausa → fin (victoria o derrota) → reintentar.
// Sin three ni DOM: la interfaz y la vista leen de aquí.

import type { Vec3 } from '../nivel/tipos';
import type { EntradaCombate } from '../entrada/combate';
import { ARMAS_ORDEN, type ArmaId } from '../sim/datos/armas';
import { OLEADAS, type DatosOleada } from '../sim/datos/oleadas';
import type { TipoEnemigo } from '../sim/datos/enemigos';
import type { AlmacenMarca } from '../sim/oleadas';
import { AlmacenMemoria } from '../sim/oleadas/simular';
import { Partida, type CompraPartida, type EntradaPartida, type EventoPartida, type NivelPartida } from '../sim/partida';
import type { ArticuloId } from '../sim/datos/economia';
import { direccionMira } from './mira';

export type FaseJuego = 'paseo' | 'jugando' | 'pausa' | 'fin';

/** El objetivo exterior aún no existe: se da por cumplido solo al cabo de este tiempo (s). */
export const OBJETIVO_AUTO = 8;
/** Armas con las que se empieza; la primera de la lista es la que se lleva en la mano. */
export const ARMAS_INICIALES: readonly ArmaId[] = ['fusil', 'pistola'];
/** Velocidad horizontal (m/s) a partir de la cual el arma usa la dispersión de andando. */
const UMBRAL_MOVIENDOSE = 0.5;

/** Eventos propios del juego, además de los de la partida. */
export type EventoJuego =
  | EventoPartida
  | { tipo: 'objetivo_auto'; numero: number }
  | { tipo: 'partida_inicio' };

/** Lo que el juego necesita del jugador en cada paso. */
export interface CuerpoJugador {
  pos: Vec3;
  ojos: Vec3;
  yaw: number;
  pitch: number;
  /** Velocidad horizontal, m/s. */
  vel: number;
}

export interface OpcionesJuego {
  almacen?: AlmacenMarca;
  semilla?: number;
  /** Tope de drones simultáneos del director para este nivel (por omisión, el de cada oleada). */
  maxSimultaneo?: number;
  /** Tabla de oleadas (por omisión la del juego). */
  oleadas?: readonly DatosOleada[];
}

export interface OpcionesEmpezar {
  /** Sin oleadas: el director se queda en preparación (pruebas con drones puestos a mano). */
  sinOleadas?: boolean;
  /** Tabla de oleadas solo para esta partida (pruebas). */
  oleadas?: readonly DatosOleada[];
}

export interface Resultado {
  victoria: boolean;
  puntuacion: number;
  mejor: number;
  nuevaMarca: boolean;
  oleada: number;
  tiempo: number;
}

/** Máximo de eventos que se guardan entre dos fotogramas (con `lab.step` sin render se acumulan). */
const MAX_EVENTOS = 512;

export class Juego {
  fase: FaseJuego = 'paseo';
  partida: Partida | null = null;
  /** El jugador no pierde vida (pruebas). Se mantiene al reintentar; `lab.reset` lo quita. */
  invulnerable = false;
  /** Disparo automático (lo decide `main` según el ajuste y si hay pantalla táctil). */
  disparoAutomatico = false;
  resultado: Resultado | null = null;
  readonly almacen: AlmacenMarca;

  private readonly oleadas: readonly DatosOleada[];
  private eventos: EventoJuego[] = [];
  private tObjetivo = -1;
  private nuevaMarca = false;
  private partidas = 0;
  private readonly semilla: number;

  constructor(private readonly nivel: NivelPartida, op: OpcionesJuego = {}) {
    this.almacen = op.almacen ?? new AlmacenMemoria();
    this.semilla = op.semilla ?? 1;
    const tope = op.maxSimultaneo;
    const base = op.oleadas ?? OLEADAS;
    this.oleadas = tope ? base.map((o) => ({ ...o, maxSimultaneo: Math.min(o.maxSimultaneo, tope) })) : base;
  }

  /** Mejor marca guardada (0 si no hay). */
  get mejor(): number {
    return this.almacen.leer() ?? 0;
  }

  /** Segundos que faltan para completar solo el objetivo exterior (-1 si no hay ninguno pendiente). */
  get objetivoRestante(): number {
    return this.tObjetivo;
  }

  /** Empieza una partida nueva desde cero (también sirve para reintentar). */
  empezar(op: OpcionesEmpezar = {}): Partida {
    // Cada partida con su semilla, pero la secuencia es reproducible desde la carga.
    const p = new Partida(this.nivel, {
      semilla: this.semilla + this.partidas++ * 7919,
      almacen: this.almacen,
      oleadas: op.oleadas ?? this.oleadas,
      armas: ARMAS_INICIALES,
      // El fusil ya en la mano: se puede disparar desde el primer paso.
      armaInicial: ARMAS_INICIALES[0],
      preparacion: op.sinOleadas ? Number.MAX_VALUE : undefined,
      disparoAutomatico: this.disparoAutomatico,
    });
    const j = p.jugador;
    const recibir = j.recibirDano.bind(j);
    j.recibirDano = (cantidad: number, punto: Vec3) => {
      if (!this.invulnerable) return recibir(cantidad, punto);
      // Se avisa del golpe (indicador de daño) pero la vida no cambia.
      const vida = j.vida;
      j.vida = j.vidaMax;
      recibir(Math.min(cantidad, j.vidaMax - 1), punto);
      j.vida = vida;
    };
    this.partida = p;
    this.fase = 'jugando';
    this.resultado = null;
    this.tObjetivo = -1;
    this.nuevaMarca = false;
    this.eventos = [{ tipo: 'partida_inicio' }];
    return p;
  }

  /** Quita la partida y vuelve al paseo, como recién cargado. */
  abandonar(): void {
    this.partida = null;
    this.fase = 'paseo';
    this.resultado = null;
    this.tObjetivo = -1;
    this.eventos = [];
  }

  pausar(on: boolean): void {
    if (on && this.fase === 'jugando') this.fase = 'pausa';
    else if (!on && this.fase === 'pausa') this.fase = 'jugando';
  }

  /** El jugador puede moverse (paseo o partida en marcha). */
  get mueveJugador(): boolean {
    return this.fase === 'paseo' || this.fase === 'jugando';
  }

  /** Se puede abrir la tienda: partida en marcha, entre oleadas y junto a una terminal. */
  get tiendaDisponible(): boolean {
    return this.fase === 'jugando' && !!this.partida?.tiendaDisponible;
  }

  /** Compra en la terminal (solo si la tienda está disponible). */
  comprar(id: ArticuloId): CompraPartida {
    const p = this.partida;
    if (!p || !this.tiendaDisponible) return { ok: false, motivo: 'cerrada' };
    const r = p.comprar(id);
    for (const ev of p.eventos.vaciar()) this.anotar(ev);
    return r;
  }

  /** Lanza ya la siguiente oleada (en la pausa o la preparación con cuenta atrás). */
  saltarPausa(): boolean {
    const p = this.partida;
    if (!p || this.fase !== 'jugando' || !this.pausaSaltable) return false;
    p.saltarPausa();
    return true;
  }

  /** Hay una cuenta atrás hasta la siguiente oleada que se puede saltar. */
  get pausaSaltable(): boolean {
    const p = this.partida;
    if (!p) return false;
    const f = p.director.estado;
    return (f === 'pausa' || f === 'preparacion') && p.director.restante < 1e6;
  }

  /** Pone un dron a mano (pruebas). Devuelve false si no hay partida o no queda hueco. */
  aparecer(tipo: TipoEnemigo, pos: Vec3): boolean {
    if (!this.partida || this.fase === 'fin') return false;
    return this.partida.gestor.aparecer(tipo, pos) !== null;
  }

  /** Un paso fijo de la partida. Consume las órdenes de combate aunque no haya partida. */
  paso(dt: number, j: CuerpoJugador, c: EntradaCombate): void {
    const recargar = c.consumirRecarga();
    const cambio = c.consumirCambio();
    const p = this.partida;
    if (!p || this.fase !== 'jugando') return;

    let cambiarA: ArmaId | undefined;
    if (cambio.indice !== null) {
      const id = ARMAS_ORDEN[cambio.indice];
      if (id && p.arsenal.llevadas.includes(id)) cambiarA = id;
    } else if (cambio.ciclo !== 0) {
      const l = p.arsenal.llevadas;
      const i = l.indexOf(p.arsenal.actual.datos.id);
      const n = l.length;
      if (n > 1) cambiarA = l[(((i + cambio.ciclo) % n) + n) % n];
    }

    p.disparoAutomatico = this.disparoAutomatico;
    const e: EntradaPartida = {
      pos: j.pos,
      ojos: j.ojos,
      mira: direccionMira(j.yaw, j.pitch),
      moviendose: j.vel > UMBRAL_MOVIENDOSE,
      gatillo: c.gatillo,
      recargar,
      cambiarA,
    };
    p.paso(dt, e);

    for (const ev of p.eventos.vaciar()) {
      this.anotar(ev);
      if (ev.tipo === 'objetivo_exterior') this.tObjetivo = OBJETIVO_AUTO;
      if (ev.tipo === 'victoria' || ev.tipo === 'derrota') this.nuevaMarca = ev.nuevaMarca;
    }
    if (this.tObjetivo >= 0) {
      this.tObjetivo -= dt;
      if (this.tObjetivo <= 0) {
        this.tObjetivo = -1;
        p.completarObjetivo();
        this.anotar({ tipo: 'objetivo_auto', numero: p.director.numero });
        for (const ev of p.eventos.vaciar()) this.anotar(ev);
      }
    }

    if (p.terminada) {
      const est = p.estado();
      const victoria = p.fase === 'victoria';
      this.resultado = {
        victoria,
        puntuacion: est.puntuacion,
        mejor: this.mejor,
        nuevaMarca: this.nuevaMarca,
        oleada: est.oleada,
        tiempo: est.tiempo,
      };
      this.fase = 'fin';
      this.tObjetivo = -1;
    }
  }

  /** Eventos desde la última llamada (para la interfaz y la vista; se vacían). */
  vaciarEventos(): EventoJuego[] {
    const e = this.eventos;
    this.eventos = [];
    return e;
  }

  private anotar(e: EventoJuego): void {
    if (this.eventos.length >= MAX_EVENTOS) this.eventos.shift();
    this.eventos.push(e);
  }
}
