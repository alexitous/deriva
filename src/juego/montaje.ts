// Monta la partida en la página: juego, HUD, pantallas, vista provisional, pausa y puntero.
// `main.ts` solo llama a `paso` (en el paso fijo) y a `dibujar` (antes de cada render).

import type { DatosNivel, Vec3 } from '../nivel/tipos';
import type { EntradaCombate } from '../entrada/combate';
import type { EntradaJugador } from '../entrada/entrada';
import type { Ajustes } from '../entrada/sensibilidad';
import type { Jugador } from '../jugador/jugador';
import type { Vista } from '../vista/vista';
import { VistaProvisional } from '../vista/provisional';
import { VistaArma } from '../vista/arma';
import { VistaReptadores } from '../vista/enemigos/reptadores';
import { VistaEscupidores } from '../vista/enemigos/escupidores';
import { VistaColosos } from '../vista/enemigos/colosos';
import { EfectosDrones } from '../vista/enemigos/efectos';
import { Azar } from '../sim/azar';
import { Hud } from '../interfaz/hud';
import { Pantallas } from '../interfaz/pantallas';
import { Tienda } from '../interfaz/tienda';
import type { ArticuloId } from '../sim/datos/economia';
import type { CompraPartida } from '../sim/partida';
import { ARMAS_ORDEN, type ArmaId } from '../sim/datos/armas';
import type { TipoEnemigo } from '../sim/datos/enemigos';
import { almacenMarcaLocal } from './almacen';
import { Juego, type FaseJuego, type OpcionesEmpezar } from './juego';
import { mirarA } from './mira';

/** Velocidad (m/s) a partir de la cual la mira se abre por moverse. */
const UMBRAL_MOVIENDOSE = 0.5;

export interface DepsCombate {
  datos: DatosNivel;
  vista: Vista;
  jugador: Jugador;
  entrada: EntradaJugador;
  combate: EntradaCombate;
  lienzo: HTMLCanvasElement;
  /** `?capture`: sin pantalla de inicio (el paseo se prueba sin partida) ni pausa automática. */
  captura: boolean;
  /** Hay controles táctiles (el disparo automático solo se usa con ellos). */
  tactil: boolean;
  ajustes(): Ajustes;
  /** Devuelve al jugador al inicio y suelta los controles. */
  reiniciarJugador(): void;
}

export interface ResumenPartida {
  fase: FaseJuego;
  /** Fase del director (preparacion, oleada, pausa, victoria, derrota) o null sin partida. */
  faseOleadas: string | null;
  vida: number;
  vidaMax: number;
  arma: ArmaId | null;
  armas: ArmaId[];
  cargador: number;
  /** Reserva (-1 = infinita). */
  reserva: number;
  recargando: boolean;
  oleada: number;
  enemigosVivos: number;
  enemigosPendientes: number;
  /** Huecos ocupados por drones (vivos o muriendo). */
  drones: number;
  /** Drones vivos: id, tipo, estado y centro de impacto. */
  lista: { id: number; tipo: TipoEnemigo; estado: string; vida: number; centro: Vec3 }[];
  creditos: number;
  puntuacion: number;
  mejor: number;
  disparoAutomatico: boolean;
  invulnerable: boolean;
  /** Id del dron en la mira (ayuda de puntería) o null. */
  objetivo: number | null;
  friccion: number;
  resultado: { victoria: boolean; puntuacion: number; mejor: number; nuevaMarca: boolean } | null;
  /** Recogidas en el suelo. */
  recogidas: { id: number; clase: 'municion' | 'vida'; pos: Vec3; cantidad: number; resto: number }[];
  /** Recogidas que dibuja la vista provisional en este fotograma. */
  recogidasDibujadas: number;
  /** Tienda: se puede abrir (entre oleadas, junto a la terminal), está abierta, y se ve el botón. */
  tienda: { disponible: boolean; abierta: boolean; boton: boolean; saltar: boolean };
  /** Torretas colocadas. */
  torretas: number;
  /** Último aviso pequeño del HUD (recogida o compra). */
  avisoRecogida: string;
  hud: boolean;
  pantalla: 'inicio' | 'pausa' | 'fin' | null;
}

export type CombateMontado = ReturnType<typeof instalarCombate>;

export function instalarCombate(d: DepsCombate) {
  const juego = new Juego(d.datos, { almacen: almacenMarcaLocal() });
  const provisional = new VistaProvisional();
  d.vista.anadir(provisional.grupo);
  // Escupidor y coloso con su modelo (H2.3c), con sombras, halos y chispas compartidos con el reptador.
  // El escupidor se anima antes que la vista provisional: sus proyectiles se dibujan desde la boca real.
  const efectos = new EfectosDrones(24, new Azar(0x5ba7), 320);
  d.vista.anadir(efectos.grupo);
  const escupidores = new VistaEscupidores(d.vista, d.datos, efectos);
  const colosos = new VistaColosos(d.vista, d.datos, efectos);
  d.vista.anadir(escupidores.grupo);
  d.vista.anadir(colosos.grupo);
  d.vista.alDibujar((cam, t) => escupidores.actualizar(cam, t));
  d.vista.alDibujar((cam, t) => colosos.actualizar(cam, t));
  provisional.ajusteProyectil = (id, pos, out) => escupidores.ajustarProyectil(id, pos, out);
  d.vista.alDibujar((cam, t) => provisional.actualizar(cam, t));
  // última cámara dibujada (para que las pruebas sepan dónde cae un punto en pantalla)
  let camara: import('three').PerspectiveCamera | null = null;
  d.vista.alDibujar((cam) => { camara = cam; });
  // Arma en primera persona (H1.2b): su fogonazo sustituye al provisional, que se saca de la vista.
  const arma = new VistaArma(d.vista, d.datos, d.jugador);
  provisional.grupo.getObjectByName('fogonazo')?.layers.set(31);
  d.vista.alDibujar((cam, t) => arma.actualizar(cam, t));
  void arma.cargar(import.meta.env.BASE_URL + 'armas/');
  // Las trazadoras salen de la boca real del arma.
  provisional.origenTrazas = (cam, out) => arma.bocaEnMundo(cam, out);
  // Reptador con su modelo (H1.4b): la vista provisional deja de dibujarlo si carga.
  const reptadores = new VistaReptadores(d.vista, d.datos, efectos);
  d.vista.anadir(reptadores.grupo);
  d.vista.alDibujar((cam, t) => reptadores.actualizar(cam, t));
  void reptadores.cargar(import.meta.env.BASE_URL + 'enemigos/').then((ok) => { if (ok) provisional.ocultar.add('reptador'); });
  // Si un modelo no carga se sigue viendo su forma provisional.
  void escupidores.cargar(import.meta.env.BASE_URL + 'enemigos/').then((ok) => { if (ok) provisional.ocultar.add('escupidor'); });
  void colosos.cargar(import.meta.env.BASE_URL + 'enemigos/').then((ok) => { if (ok) provisional.ocultar.add('coloso'); });
  const hud = new Hud();
  const raton = () => !d.tactil && !d.captura;
  const bloquear = () => { if (raton() && document.pointerLockElement !== d.lienzo) d.lienzo.requestPointerLock?.(); };
  const soltarPuntero = () => { if (document.pointerLockElement) document.exitPointerLock?.(); };

  // Terminal de compra: con ratón, abrirla suelta el puntero sin pausar; cerrarla lo vuelve a coger.
  const tienda = new Tienda(juego, {
    abrir: () => abrirTienda(true),
    cerrar: () => abrirTienda(false),
    comprar: (id) => { comprar(id); },
    saltar: () => { juego.saltarPausa(); abrirTienda(false); },
  });
  function abrirTienda(on: boolean): void {
    if (on === tienda.abierta) return;
    if (on && !juego.tiendaDisponible) return;
    tienda.abierta = on;
    if (on) {
      d.combate.soltarTodo();
      soltarPuntero();
    } else if (juego.fase === 'jugando') bloquear();
    tienda.actualizar();
  }
  function comprar(id: ArticuloId): CompraPartida {
    const r = juego.comprar(id);
    tienda.actualizar();
    return r;
  }

  function empezar(op: OpcionesEmpezar = {}): void {
    d.reiniciarJugador();
    d.combate.soltarTodo();
    juego.empezar(op);
    hud.limpiar();
    provisional.limpiar();
    arma.limpiar();
    reptadores.limpiar();
    escupidores.limpiar();
    colosos.limpiar();
  }
  function pausar(on: boolean): void {
    juego.pausar(on);
    d.combate.soltarTodo();
    if (on) soltarPuntero();
  }

  const pantallas = new Pantallas(juego, {
    empezar: () => { empezar(); bloquear(); },
    continuar: () => { pausar(false); bloquear(); },
    pausar: () => pausar(true),
    abandonar: () => { juego.abandonar(); d.reiniciarJugador(); },
  });
  pantallas.mostrarInicio = !d.captura;

  addEventListener('keydown', (e) => {
    if (e.repeat) return;
    if (e.code === 'KeyE' && juego.fase === 'jugando') {
      abrirTienda(!tienda.abierta);
    } else if (e.code === 'Escape' && tienda.abierta) {
      abrirTienda(false);
    } else if (e.code === 'KeyP' || e.code === 'Escape') {
      if (juego.fase === 'jugando') pausar(true);
      else if (juego.fase === 'pausa' && e.code === 'KeyP') { pausar(false); bloquear(); }
    } else if ((e.code === 'Enter' || e.code === 'Space') && juego.fase === 'paseo' && pantallas.mostrarInicio) {
      empezar();
      bloquear();
    }
  });
  if (!d.captura) {
    // Perder el puntero (Esc) o la pestaña pausa la partida.
    document.addEventListener('pointerlockchange', () => {
      if (!d.tactil && document.pointerLockElement !== d.lienzo && juego.fase === 'jugando' && !tienda.abierta) pausar(true);
    });
    document.addEventListener('visibilitychange', () => { if (document.hidden && juego.fase === 'jugando') pausar(true); });
  }

  let faseAnterior: FaseJuego = juego.fase;

  return {
    juego,
    provisional,
    /** Arma en primera persona. */
    armaVista: arma,
    /** Reptadores con su modelo. */
    reptadores,
    /** Escupidores y colosos con su modelo. */
    escupidores,
    colosos,
    /** Sombras, halos y chispas de todos los drones. */
    efectos,
    /** Órdenes de combate (gatillo, recarga, arma). */
    controles: d.combate,
    /** Ayuda de puntería: factor de la velocidad de giro táctil. */
    friccion: (): number => (juego.fase === 'jugando' ? juego.partida?.friccionGiro ?? 1 : 1),
    mueveJugador: (): boolean => juego.mueveJugador,

    /** Un paso fijo de la partida (después de mover al jugador). */
    paso(dt: number): void {
      juego.disparoAutomatico = d.tactil && d.ajustes().disparoAuto;
      const j = d.jugador;
      juego.paso(dt, { pos: j.pos, ojos: j.ojos, yaw: j.yaw, pitch: j.pitch, vel: j.vel }, d.combate);
    },

    /** Antes de cada render: HUD, pantallas y eventos para la vista provisional. */
    dibujar(tiempo: number): void {
      const ev = juego.vaciarEventos();
      provisional.recibir(juego.partida, ev);
      arma.recibir(juego.partida, ev);
      reptadores.recibir(juego.partida, ev);
      escupidores.recibir(juego.partida, ev);
      colosos.recibir(juego.partida, ev);
      hud.actualizar(juego, ev, tiempo, provisional.escalaMira, d.jugador.vel > UMBRAL_MOVIENDOSE);
      if (juego.fase !== faseAnterior) {
        if (juego.fase === 'fin') { soltarPuntero(); d.combate.soltarTodo(); }
        faseAnterior = juego.fase;
      }
      pantallas.actualizar();
      const abierta = tienda.abierta;
      tienda.actualizar();
      // Se cerró sola (se alejó o empezó la oleada): con ratón se recupera el puntero.
      if (abierta && !tienda.abierta && juego.fase === 'jugando') bloquear();
    },

    /** Como recién cargado: sin partida, jugador en el inicio, controles sueltos. */
    reiniciarTodo(): void {
      juego.abandonar();
      juego.invulnerable = false;
      d.reiniciarJugador();
      d.combate.soltarTodo();
      hud.limpiar();
      provisional.recibir(null, []);
      provisional.limpiar();
      arma.recibir(null, []);
      arma.limpiar();
      reptadores.recibir(null, []);
      reptadores.limpiar();
      escupidores.recibir(null, []);
      escupidores.limpiar();
      colosos.recibir(null, []);
      colosos.limpiar();
      tienda.abierta = false;
      tienda.actualizar();
      pantallas.actualizar();
    },

    /** Abre o cierra la tienda (solo se abre si está disponible). Devuelve si queda abierta. */
    tienda(on: boolean): boolean {
      abrirTienda(on);
      return tienda.abierta;
    },
    comprar,
    /** Lanza ya la siguiente oleada. */
    saltarPausa(): boolean {
      const ok = juego.saltarPausa();
      if (ok) abrirTienda(false);
      return ok;
    },

    empezar,
    pausar,

    /** Pone un dron (empieza una partida sin oleadas si no la hay). */
    aparecer(tipo: TipoEnemigo, pos: Vec3): boolean {
      if (!juego.partida || juego.fase === 'fin') empezar({ sinOleadas: true });
      return juego.aparecer(tipo, pos);
    },

    /** Arma por número (1-3, como las teclas) o por id. */
    arma(n: number | ArmaId): void {
      const i = typeof n === 'number' ? n - 1 : ARMAS_ORDEN.indexOf(n);
      if (i >= 0) d.combate.pedirArma(i);
    },

    /** Punto del mundo en píxeles CSS del lienzo con la última cámara dibujada (null si queda detrás). */
    proyectar(p: Vec3): [number, number] | null {
      if (!camara) return null;
      const c = camara as import('three').PerspectiveCamera;
      c.updateMatrixWorld();
      const e = c.matrixWorldInverse.elements, pr = c.projectionMatrix.elements;
      const x = e[0] * p[0] + e[4] * p[1] + e[8] * p[2] + e[12];
      const y = e[1] * p[0] + e[5] * p[1] + e[9] * p[2] + e[13];
      const z = e[2] * p[0] + e[6] * p[1] + e[10] * p[2] + e[14];
      if (z >= 0) return null;
      const nx = (pr[0] * x + pr[8] * z) / -z, ny = (pr[5] * y + pr[9] * z) / -z;
      const r = d.lienzo.getBoundingClientRect();
      return [r.left + (nx * 0.5 + 0.5) * r.width, r.top + (0.5 - ny * 0.5) * r.height];
    },

    /** Daña un dron (pruebas): `espalda` hace que el golpe llegue desde detrás (punto débil del coloso). */
    danar(id: number, cantidad: number, espalda = false): boolean {
      const dr = juego.partida?.gestor.drones.find((x) => x.id === id && x.vivo);
      if (!dr) return false;
      const s = espalda ? 1 : -1;
      const punto: Vec3 = [dr.centro[0] + s * Math.sin(dr.yaw) * 2, dr.centro[1], dr.centro[2] + s * Math.cos(dr.yaw) * 2];
      dr.recibirDano(cantidad, punto);
      return true;
    },

    /** Mira hacia un punto desde los ojos del jugador. */
    apuntarA(punto: Vec3): { yaw: number; pitch: number } {
      const m = mirarA(d.jugador.ojos, punto);
      d.entrada.yaw = d.jugador.yaw = m.yaw;
      d.entrada.pitch = d.jugador.pitch = m.pitch;
      return m;
    },

    resumen(): ResumenPartida {
      const p = juego.partida;
      const e = p?.estado();
      const r = juego.resultado;
      const pantalla = !pantallas.inicio.hidden ? 'inicio' : !pantallas.pausa.hidden ? 'pausa' : !pantallas.fin.hidden ? 'fin' : null;
      return {
        fase: juego.fase,
        faseOleadas: e?.fase ?? null,
        vida: e?.vida ?? 0,
        vidaMax: e?.vidaMax ?? 0,
        arma: e?.arma ?? null,
        armas: p ? [...p.arsenal.llevadas] : [],
        cargador: e?.cargador ?? 0,
        reserva: e ? (e.reserva === Infinity ? -1 : e.reserva) : 0,
        recargando: e?.recargando ?? false,
        oleada: e?.oleada ?? 0,
        enemigosVivos: e?.enemigosVivos ?? 0,
        enemigosPendientes: e?.enemigosPendientes ?? 0,
        drones: p?.gestor.activos ?? 0,
        lista: (p?.gestor.vivos ?? []).map((x) => ({ id: x.id, tipo: x.tipo, estado: x.estado, vida: x.vida, centro: [...x.centro] as Vec3 })),
        creditos: e?.creditos ?? 0,
        puntuacion: e?.puntuacion ?? 0,
        mejor: juego.mejor,
        disparoAutomatico: juego.disparoAutomatico,
        invulnerable: juego.invulnerable,
        objetivo: p?.punteria.objetivo?.id ?? null,
        friccion: p?.friccionGiro ?? 1,
        resultado: r && { victoria: r.victoria, puntuacion: r.puntuacion, mejor: r.mejor, nuevaMarca: r.nuevaMarca },
        recogidas: (p?.recogidas.activas ?? []).map((x) => ({ id: x.id, clase: x.clase, pos: [...x.pos] as Vec3, cantidad: x.cantidad, resto: x.resto })),
        recogidasDibujadas: provisional.recogidasDibujadas,
        tienda: { disponible: juego.tiendaDisponible, abierta: tienda.abierta, boton: !tienda.boton.hidden, saltar: !tienda.saltar.hidden },
        torretas: p?.torretas.lista.length ?? 0,
        avisoRecogida: hud.ultimaRecogida,
        hud: !hud.raiz.hidden,
        pantalla,
      };
    },
  };
}
