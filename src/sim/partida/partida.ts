// Partida: une arsenal, enemigos, director de oleadas y marcador en una simulación pura.

import type { Vec3 } from '../../nivel/tipos';
import { Arsenal, MundoRayos, PUNTERIA_POR_DEFECTO, evaluarPunteria } from '../armas';
import type { EntradaArsenal, EventoArma, ResultadoPunteria } from '../armas';
import { Azar } from '../azar';
import type { ArmaId } from '../datos/armas';
import { ENEMIGOS, type TipoEnemigo } from '../datos/enemigos';
import { GestorEnemigos } from '../enemigos';
import { Director, Marcador } from '../oleadas';
import type { AlmacenMarca, DatosOleada, EstadoDirector, PuntoAparicion } from '../oleadas';
import { AlmacenMemoria } from '../oleadas/simular';
import { ColaEventos } from '../tipos';
import type { EventoPartida } from './eventos';
import { VIDA_JUGADOR, JugadorPartida } from './jugador';
import { puntosAparicion, type NivelPartida } from './apariciones';

/** Lo que el exterior da a la partida en cada paso. */
export interface EntradaPartida {
  /** Posición de los pies. */
  pos: Vec3;
  /** Posición de los ojos (origen de los disparos). */
  ojos: Vec3;
  /** Dirección de la mira (no hace falta que esté normalizada). */
  mira: Vec3;
  moviendose: boolean;
  gatillo: boolean;
  recargar: boolean;
  cambiarA?: ArmaId;
  siguiente?: boolean;
}

export interface OpcionesPartida {
  semilla?: number;
  /** Dónde guardar la mejor marca (por omisión, en memoria). */
  almacen?: AlmacenMarca;
  oleadas?: readonly DatosOleada[];
  /** Segundos hasta la primera oleada. */
  preparacion?: number;
  vidaMax?: number;
  armas?: readonly ArmaId[];
  /** Disparo automático: el gatillo se pulsa solo si hay un dron en la mira con línea de visión. */
  disparoAutomatico?: boolean;
  maxActivos?: number;
  /** Puntos de aparición; por omisión los del nivel o los de reserva. */
  puntos?: readonly PuntoAparicion[];
  /**
   * Los tipos de enemigo sin comportamiento (escupidor, coloso) se sustituyen por reptadores
   * en lugar de lanzar un error. Por omisión, sí.
   */
  sustituirNoImplementados?: boolean;
}

export type FasePartida = EstadoDirector;

export interface EstadoPartida {
  vida: number;
  vidaMax: number;
  arma: ArmaId;
  cargador: number;
  /** Munición de reserva (Infinity en la pistola). */
  reserva: number;
  recargando: boolean;
  /** Número de la oleada en curso (o última superada en la pausa); 0 antes de empezar. */
  oleada: number;
  totalOleadas: number;
  enemigosVivos: number;
  /** Enemigos de la oleada que aún no han aparecido. */
  enemigosPendientes: number;
  creditos: number;
  puntuacion: number;
  multiplicador: number;
  fase: FasePartida;
  /** Segundos que faltan para la siguiente oleada (preparación y pausa). */
  restante: number;
  tiempo: number;
}

const FIN: readonly FasePartida[] = ['victoria', 'derrota'];

export class Partida {
  readonly semilla: number;
  readonly gestor: GestorEnemigos;
  readonly arsenal: Arsenal;
  readonly director: Director;
  readonly marcador: Marcador;
  readonly jugador: JugadorPartida;
  readonly mundo: MundoRayos;
  readonly puntos: readonly PuntoAparicion[];
  /** Cola única hacia el exterior. */
  readonly eventos = new ColaEventos<EventoPartida>();
  /** Disparo automático activo. */
  disparoAutomatico: boolean;
  /** Factor (0,35 a 1) por el que multiplicar la velocidad de giro de la mira; se actualiza en cada paso. */
  friccionGiro = 1;
  /** Última evaluación de punteria (objetivo en la mira, etc.). */
  punteria: ResultadoPunteria = { objetivo: null, disparoAutomatico: false, friccion: 1 };

  private readonly colaArmas = new ColaEventos<EventoArma>();
  private readonly sustituir: boolean;
  private gatilloAutoPrevio = false;
  private yaw = 0;

  constructor(nivel: NivelPartida, op: OpcionesPartida = {}) {
    this.semilla = op.semilla ?? 1;
    this.sustituir = op.sustituirNoImplementados ?? true;
    this.disparoAutomatico = op.disparoAutomatico ?? false;
    this.mundo = new MundoRayos(nivel.colisiones);
    this.gestor = new GestorEnemigos(nivel, { semilla: this.semilla, maxActivos: op.maxActivos });
    // Cada módulo tiene su semilla derivada para que no se pisen los sorteos.
    this.arsenal = new Arsenal(
      this.colaArmas, this.mundo, () => this.gestor.vivos, new Azar(this.semilla ^ 0x5eed), op.armas,
    );
    this.marcador = new Marcador(op.almacen ?? new AlmacenMemoria());
    this.director = new Director({
      semilla: this.semilla ^ 0xd1ec, marcador: this.marcador, oleadas: op.oleadas, preparacion: op.preparacion,
    });
    this.jugador = new JugadorPartida(op.vidaMax ?? VIDA_JUGADOR, (e) => this.eventos.emitir(e));
    this.puntos = op.puntos ?? puntosAparicion(nivel, this.gestor.rejilla);
    this.jugador.pos.splice(0, 3, ...nivel.inicio.pos);
    this.jugador.ojos.splice(0, 3, nivel.inicio.pos[0], nivel.inicio.pos[1] + 1.65, nivel.inicio.pos[2]);
    this.yaw = nivel.inicio.yaw;
  }

  get fase(): FasePartida {
    return this.director.estado;
  }
  get terminada(): boolean {
    return FIN.includes(this.director.estado);
  }

  /** Un paso de simulación: armas → impactos → enemigos → daño al jugador → director → marcador. */
  paso(dt: number, e: EntradaPartida): void {
    if (this.terminada) return;
    const j = this.jugador;
    j.pos.splice(0, 3, ...e.pos);
    j.ojos.splice(0, 3, ...e.ojos);
    const hl = Math.hypot(e.mira[0], e.mira[2]);
    if (hl > 1e-3) {
      j.frente[0] = e.mira[0] / hl;
      j.frente[1] = e.mira[2] / hl;
      this.yaw = Math.atan2(-e.mira[0], -e.mira[2]);
    }

    // 1. Puntería y armas. Los impactos sobre drones se aplican dentro del disparo.
    const arma = this.arsenal.actual;
    this.punteria = evaluarPunteria(
      e.ojos, e.mira, this.gestor.vivos, this.mundo, { ...PUNTERIA_POR_DEFECTO, alcance: arma.datos.alcance },
    );
    this.friccionGiro = this.punteria.friccion;
    let gatillo = e.gatillo;
    if (this.disparoAutomatico && j.vivo) {
      // Una semiautomática necesita soltar entre disparos: se alterna el gatillo.
      const auto = this.punteria.disparoAutomatico && (arma.datos.automatica || !this.gatilloAutoPrevio);
      this.gatilloAutoPrevio = auto;
      gatillo = gatillo || auto;
    }
    const entradaArma: EntradaArsenal = {
      gatillo, recargar: e.recargar, origen: e.ojos, direccion: e.mira,
      moviendose: e.moviendose, cambiarA: e.cambiarA, siguiente: e.siguiente,
    };
    this.arsenal.paso(dt, entradaArma);
    this.volcer(this.colaArmas);

    // 2. Enemigos; sus golpes llegan a `jugador.recibirDano` y emiten sus eventos.
    this.gestor.paso(dt, j);
    j.paso(dt);
    this.volcer(this.gestor.eventos, true);

    // 3. Director y marcador.
    this.director.paso(dt, {
      vivos: this.gestor.vivos.length,
      jugador: { pos: j.pos, yaw: this.yaw, vivo: j.vivo },
      puntos: this.puntos,
      aparecer: (tipo, pos) => this.aparecer(tipo, pos),
    });
    this.volcer(this.gestor.eventos);
    this.volcer(this.director.eventos);
  }

  /** El jugador cumplió el objetivo exterior de la oleada (sin él, la oleada no termina). */
  completarObjetivo(): void {
    this.director.completarObjetivo();
  }

  /** Resumen para la interfaz y los tests. */
  estado(): EstadoPartida {
    const a = this.arsenal.actual;
    return {
      vida: this.jugador.vida,
      vidaMax: this.jugador.vidaMax,
      arma: a.datos.id,
      cargador: a.cargador,
      reserva: a.reserva,
      recargando: a.estado === 'recargando',
      oleada: this.director.numero,
      totalOleadas: this.director.totalOleadas,
      enemigosVivos: this.gestor.vivos.length,
      enemigosPendientes: this.director.pendientes,
      creditos: this.marcador.creditos,
      puntuacion: this.marcador.puntuacion,
      multiplicador: this.marcador.multiplicador,
      fase: this.director.estado,
      restante: this.director.restante,
      tiempo: this.marcador.tiempo,
    };
  }

  private aparecer(tipo: TipoEnemigo, pos: Vec3): boolean {
    if (!ENEMIGOS[tipo].implementado) {
      if (!this.sustituir) throw new Error(`Enemigo sin implementar: ${tipo}`);
      tipo = 'reptador';
    }
    return this.gestor.aparecer(tipo, pos) !== null;
  }

  /** Pasa los eventos de un módulo a la cola única; las muertes de drones suman baja y puntos. */
  private volcer(cola: ColaEventos<EventoPartida>, bajas = false): void {
    for (const ev of cola.vaciar()) {
      if (bajas && ev.tipo === 'muerte') this.director.baja(ev.enemigo);
      this.eventos.emitir(ev);
    }
  }
}
