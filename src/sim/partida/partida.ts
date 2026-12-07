// Partida: une arsenal, enemigos, director de oleadas y marcador en una simulación pura.

import type { Vec3 } from '../../nivel/tipos';
import { Arsenal, MundoRayos, PUNTERIA_POR_DEFECTO, evaluarPunteria } from '../armas';
import type { EntradaArsenal, EventoArma, ResultadoPunteria } from '../armas';
import { Azar } from '../azar';
import type { ArmaId } from '../datos/armas';
import type { TipoEnemigo } from '../datos/enemigos';
import { GestorEnemigos } from '../enemigos';
import { Director, Marcador } from '../oleadas';
import type { AlmacenMarca, DatosOleada, EstadoDirector, PuntoAparicion } from '../oleadas';
import { AlmacenMemoria } from '../oleadas/simular';
import { ColaEventos } from '../tipos';
import { ARTICULOS, type ArticuloId } from '../datos/economia';
import {
  Recogidas, Tienda, Torretas, aplicarAArma,
  type EfectoCompra, type EstadoEscasez, type EventoEconomia, type LineaCatalogo, type MotivoRechazo, type Recogida,
} from '../economia';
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
  /** Arma con la que se empieza, ya en la mano (por omisión se saca la primera que se lleve). */
  armaInicial?: ArmaId;
  /** Posiciones de las terminales de compra; por omisión las del nivel. */
  terminales?: readonly Vec3[];
}

/** Resultado de intentar comprar en la terminal desde la partida. */
export type CompraPartida = { ok: true; efecto: EfectoCompra } | { ok: false; motivo: MotivoRechazo | 'cerrada' };

/** Artículos que la partida no ofrece todavía (el oxígeno espera a la salida al exterior). */
const FUERA_DE_VENTA: readonly ArticuloId[] = ['oxigeno'];
/** Distancias (m) y giros (rad) respecto a la mira donde se prueba a colocar una torreta comprada. */
const DIST_TORRETA = [1.2, 0.8];
const GIROS_TORRETA = [0, 0.8, -0.8, 1.6, -1.6, 2.4, -2.4, Math.PI];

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
  /** Munición y vida que sueltan los drones. */
  readonly recogidas: Recogidas;
  /** Terminal de compra (créditos del marcador). */
  readonly tienda: Tienda;
  readonly torretas: Torretas;
  /** Última evaluación de punteria (objetivo en la mira, etc.). */
  punteria: ResultadoPunteria = { objetivo: null, disparoAutomatico: false, friccion: 1 };

  private readonly colaArmas = new ColaEventos<EventoArma>();
  private readonly colaEconomia = new ColaEventos<EventoEconomia>();
  private gatilloAutoPrevio = false;
  private yaw = 0;

  constructor(nivel: NivelPartida, op: OpcionesPartida = {}) {
    this.semilla = op.semilla ?? 1;
    this.disparoAutomatico = op.disparoAutomatico ?? false;
    this.mundo = new MundoRayos(nivel.colisiones);
    this.gestor = new GestorEnemigos(nivel, { semilla: this.semilla, maxActivos: op.maxActivos });
    // Cada módulo tiene su semilla derivada para que no se pisen los sorteos.
    this.arsenal = new Arsenal(
      this.colaArmas, this.mundo, () => this.gestor.vivos, new Azar(this.semilla ^ 0x5eed), op.armas, op.armaInicial,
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
    this.recogidas = new Recogidas(new Azar(this.semilla ^ 0x9e7a), this.colaEconomia);
    const terminales = op.terminales ?? (nivel.terminales ?? []).map((t) => t.pos);
    this.tienda = new Tienda(this.marcador, terminales, this.colaEconomia);
    for (const id of this.arsenal.llevadas) this.tienda.armas.add(id);
    this.torretas = new Torretas(this.mundo, this.colaEconomia);
  }

  /** La terminal vende en la pausa entre oleadas (nunca antes de la primera), con el jugador vivo. */
  get tiendaEnHorario(): boolean {
    // Solo en la pausa tras una oleada: en la preparación de la primera aún no hay nada que comprar
    // (sin créditos) y el botón distraía de lo que viene.
    return this.director.estado === 'pausa' && this.director.numero >= 1 && this.jugador.vivo;
  }

  /** Se puede abrir la tienda ahora: entre oleadas y junto a una terminal. */
  get tiendaDisponible(): boolean {
    return this.tiendaEnHorario && this.tienda.cercaDeTerminal(this.jugador.pos);
  }

  /** Artículos a la venta con el motivo por el que no se pueden comprar ahora (null si se puede). */
  catalogo(): LineaCatalogo[] {
    return this.tienda.catalogo(this.contextoCompra())
      .filter((l) => !FUERA_DE_VENTA.includes(l.articulo.id))
      .map((l) => ({ articulo: l.articulo, motivo: l.motivo ?? this.motivoExtra(l.articulo.id) }));
  }

  /** Compra en la terminal: gasta créditos y aplica el efecto (munición, vida, mejora, arma, torreta). */
  comprar(id: ArticuloId): CompraPartida {
    if (!this.tiendaEnHorario || FUERA_DE_VENTA.includes(id)) return { ok: false, motivo: 'cerrada' };
    const extra = this.tienda.puedeComprar(id, this.contextoCompra()).ok ? this.motivoExtra(id) : null;
    if (extra) {
      this.colaEconomia.emitir({ tipo: 'compra_rechazada', articulo: id, motivo: extra });
      this.volcer(this.colaEconomia);
      return { ok: false, motivo: extra };
    }
    const r = this.tienda.comprar(id, this.contextoCompra());
    if (r.ok) this.aplicarCompra(r.efecto);
    this.volcer(this.colaEconomia);
    this.volcer(this.director.eventos);
    return r;
  }

  /** Empieza ya la siguiente oleada (botón de saltarse la pausa). */
  saltarPausa(): void {
    this.director.saltarPausa();
  }

  /** Lo que la tienda y las recogidas necesitan saber del jugador. */
  escasez(): EstadoEscasez {
    const armas = this.arsenal.llevadas
      .map((id) => this.arsenal.arma(id)!)
      .filter((a) => !a.datos.reservaInfinita)
      .map((a) => ({ id: a.datos.id, reserva: a.reserva, reservaMax: a.datos.reservaMax }));
    return { vida: this.jugador.vida, vidaMax: this.jugador.vidaMax, armas };
  }

  private contextoCompra() {
    return { pos: this.jugador.pos, vida: this.jugador.vida, vidaMax: this.jugador.vidaMax };
  }

  /** Lo que la tienda no comprueba: munición con la reserva llena (se perderían los créditos). */
  private motivoExtra(id: ArticuloId): MotivoRechazo | null {
    if (ARTICULOS[id].tipo === 'municion') {
      const llenas = this.escasez().armas.every((a) => a.reserva >= a.reservaMax);
      if (llenas) return 'lleno';
    }
    return null;
  }

  private aplicarCompra(e: EfectoCompra): void {
    switch (e.tipo) {
      case 'municion':
        for (const [id, n] of Object.entries(e.porArma) as [ArmaId, number][]) this.arsenal.recogerMunicion(id, n);
        break;
      case 'vida':
        this.jugador.curar(e.cantidad);
        break;
      case 'mejora':
        for (const id of this.arsenal.llevadas) aplicarAArma(this.arsenal.arma(id)!, e.niveles);
        break;
      case 'arma':
        this.arsenal.anadir(e.arma);
        aplicarAArma(this.arsenal.arma(e.arma)!, this.tienda.niveles);
        break;
      case 'torreta':
        if (this.tienda.usarTorreta()) this.torretas.colocar(this.sitioTorreta());
        break;
      case 'oxigeno':
        break;
    }
  }

  /** Cerca del jugador (delante si se puede), en una celda por la que pasan los drones; si no, a sus pies. */
  private sitioTorreta(): Vec3 {
    const j = this.jugador;
    const r = this.gestor.rejilla;
    for (const g of GIROS_TORRETA) {
      const c = Math.cos(g), s = Math.sin(g);
      const fx = j.frente[0] * c - j.frente[1] * s;
      const fz = j.frente[0] * s + j.frente[1] * c;
      for (const d of DIST_TORRETA) {
        const x = j.pos[0] + fx * d;
        const z = j.pos[2] + fz * d;
        if (r.esTransitable(x, z)) return [x, r.sueloEn(x, z), z];
      }
    }
    return [j.pos[0], j.pos[1], j.pos[2]];
  }

  /** Un dron ha muerto: quizá suelta munición o vida, en el suelo bajo su centro. */
  private soltar(pos: Vec3): void {
    const suelo: Vec3 = [pos[0], this.gestor.rejilla.sueloEn(pos[0], pos[2]), pos[2]];
    this.recogidas.alMorirDron(suelo, this.escasez());
  }

  /** El jugador pasa por encima de una recogida: la toma si le sirve. */
  private tomar(r: Readonly<Recogida>): number {
    if (r.clase === 'municion') return r.arma ? this.arsenal.recogerMunicion(r.arma, r.cantidad) : 0;
    const j = this.jugador;
    const falta = Math.min(r.cantidad, j.vidaMax - j.vida);
    if (falta <= 0) return 0;
    j.curar(falta);
    return Math.ceil(falta);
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
    this.torretas.paso(dt, this.gestor.vivos);
    this.gestor.paso(dt, j);
    j.paso(dt);
    this.volcer(this.gestor.eventos, true);
    this.recogidas.paso(dt, j.pos, j.vivo, (r) => this.tomar(r));
    this.volcer(this.colaEconomia);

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
    return this.gestor.aparecer(tipo, pos) !== null;
  }

  /** Pasa los eventos de un módulo a la cola única; las muertes de drones suman baja y puntos. */
  private volcer(cola: ColaEventos<EventoPartida>, bajas = false): void {
    for (const ev of cola.vaciar()) {
      if (bajas && ev.tipo === 'muerte') {
        this.director.baja(ev.enemigo);
        this.soltar(ev.pos);
      }
      this.eventos.emitir(ev);
    }
  }
}
