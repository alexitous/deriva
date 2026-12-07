import type { Vec3 } from '../../nivel/tipos';
import { Azar } from '../azar';
import { ColaEventos } from '../tipos';
import {
  CONO_VISTA, CONO_VISTA_CERCA, DIST_MIN_APARICION, DIST_MIN_CERCA, DIST_VISTA, MAX_VIVOS, OLEADAS, PREPARACION,
  type DatosOleada, type TipoEnemigo,
} from '../datos/oleadas';
import { ENEMIGOS } from '../datos/enemigos';
import type { EventoOleadas } from './eventos';
import { Marcador } from './marcador';

export type EstadoDirector = 'preparacion' | 'oleada' | 'pausa' | 'victoria' | 'derrota';

export interface PuntoAparicion {
  pos: Vec3;
  /** Etiqueta de zona (p. ej. "conducto_norte", "esclusa"). */
  zona: string;
  /** Radio libre en planta, m: solo aparecen los tipos cuyo cuerpo cabe (sin dato, todos). */
  radioLibre?: number;
}

/** Holgura (m) entre el cuerpo de un dron y el obstáculo más cercano para aparecer en un punto. */
export const HOLGURA_APARICION = 0.05;

/** El punto admite al tipo: cabe su radio más la holgura (sin dato, admite a todos). */
export function admiteTipo(punto: { radioLibre?: number }, tipo: TipoEnemigo): boolean {
  return punto.radioLibre === undefined || punto.radioLibre >= ENEMIGOS[tipo].radio + HOLGURA_APARICION - 1e-9;
}

export interface JugadorDirector {
  pos: Vec3;
  /** Orientación horizontal (0 mira a -Z). Si falta, no se descartan puntos por vista. */
  yaw?: number;
  vivo: boolean;
}

/** Lo que el juego pasa al director en cada paso. */
export interface ContextoDirector {
  /** Enemigos vivos ahora mismo. */
  vivos: number;
  jugador: JugadorDirector;
  puntos: readonly PuntoAparicion[];
  /**
   * Crea un enemigo del tipo dado en `pos`. Devuelve `false` si no pudo (el enemigo se
   * conserva en la cola y se reintenta). Cualquier otro valor cuenta como éxito.
   */
  aparecer(tipo: TipoEnemigo, pos: Vec3, zona: string): boolean | void;
}

export interface OpcionesDirector {
  semilla: number;
  marcador: Marcador;
  /** Cola de eventos; si se omite se crea una (accesible en `director.eventos`). */
  eventos?: ColaEventos<EventoOleadas>;
  oleadas?: readonly DatosOleada[];
  preparacion?: number;
}

const distancia = (a: Vec3, b: Vec3): number => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);

/** Máquina de estados de la partida: preparación → oleada → pausa → … → victoria o derrota. */
export class Director {
  estado: EstadoDirector = 'preparacion';
  /** Número de la oleada en curso o, en la pausa, de la última superada (1 = primera; 0 antes de empezar). */
  numero = 0;
  /** Segundos que faltan para la siguiente fase (preparación o pausa). */
  restante: number;
  readonly eventos: ColaEventos<EventoOleadas>;
  readonly marcador: Marcador;

  private readonly azar: Azar;
  private readonly oleadas: readonly DatosOleada[];
  private cola: TipoEnemigo[] = [];
  private acum = 0;
  private proximoIntervalo = 0;
  private objetivoPendiente = false;
  private jefeAnunciado = false;
  private usos = new Map<string, number>();
  private ultimoPunto = '';

  constructor(op: OpcionesDirector) {
    this.azar = new Azar(op.semilla);
    this.marcador = op.marcador;
    this.eventos = op.eventos ?? new ColaEventos<EventoOleadas>();
    this.marcador.cola ??= this.eventos;
    this.oleadas = op.oleadas ?? OLEADAS;
    this.restante = op.preparacion ?? PREPARACION;
  }

  get totalOleadas(): number {
    return this.oleadas.length;
  }

  /** Enemigos que aún no han aparecido en la oleada en curso. */
  get pendientes(): number {
    return this.cola.length;
  }

  /** Hay un objetivo exterior sin cumplir en la oleada en curso. */
  get objetivoActivo(): boolean {
    return this.objetivoPendiente;
  }

  /** El juego avisa de que un enemigo ha muerto. */
  baja(tipo: TipoEnemigo): void {
    this.marcador.baja(tipo);
  }

  /** El juego avisa de que el jugador cumplió el objetivo exterior. */
  completarObjetivo(): void {
    if (!this.objetivoPendiente) return;
    this.objetivoPendiente = false;
    this.marcador.objetivoCumplido();
  }

  /** Acaba la pausa (o la preparación) y lanza ya la siguiente oleada en el próximo paso. */
  saltarPausa(): void {
    if (this.estado === 'pausa' || this.estado === 'preparacion') this.restante = 0;
  }

  paso(dt: number, ctx: ContextoDirector): void {
    if (this.estado === 'victoria' || this.estado === 'derrota') return;
    if (!ctx.jugador.vivo) {
      this.derrota();
      return;
    }
    this.marcador.paso(dt);
    if (this.estado === 'preparacion' || this.estado === 'pausa') {
      this.restante -= dt;
      if (this.restante <= 0) this.empezarOleada();
    } else {
      this.pasoOleada(dt, ctx);
    }
  }

  private derrota(): void {
    this.estado = 'derrota';
    const r = this.marcador.finalizar();
    this.eventos.emitir({
      tipo: 'derrota', numero: this.numero, puntuacion: r.puntuacion, tiempo: r.tiempo, nuevaMarca: r.nuevaMarca,
    });
  }

  private empezarOleada(): void {
    const datos = this.oleadas[this.numero];
    this.numero++;
    this.estado = 'oleada';
    this.acum = 0;
    this.jefeAnunciado = false;
    this.cola = this.construirCola(datos);
    this.proximoIntervalo = this.sorteoIntervalo(datos);
    // Se empieza con un primer enemigo ya listo: la oleada no arranca en silencio.
    this.acum = this.proximoIntervalo;
    this.objetivoPendiente = datos.objetivoExterior;
    this.eventos.emitir({
      tipo: 'oleada_inicio', numero: this.numero, total: this.cola.length, oleadas: this.oleadas.length,
    });
    if (datos.objetivoExterior) this.eventos.emitir({ tipo: 'objetivo_exterior', numero: this.numero });
  }

  /** Mezcla la composición; el coloso (si lo hay) entra hacia la mitad de la oleada. */
  private construirCola(datos: DatosOleada): TipoEnemigo[] {
    const normales: TipoEnemigo[] = [];
    const c = datos.composicion;
    for (let i = 0; i < c.reptador; i++) normales.push('reptador');
    for (let i = 0; i < c.escupidor; i++) normales.push('escupidor');
    for (let i = normales.length - 1; i > 0; i--) {
      const j = this.azar.entero(0, i);
      [normales[i], normales[j]] = [normales[j], normales[i]];
    }
    const colosos: TipoEnemigo[] = Array.from({ length: c.coloso }, () => 'coloso');
    normales.splice(Math.floor(normales.length / 2), 0, ...colosos);
    return normales;
  }

  private sorteoIntervalo(datos: DatosOleada): number {
    return datos.intervalo * this.azar.entre(0.8, 1.2);
  }

  private pasoOleada(dt: number, ctx: ContextoDirector): void {
    const datos = this.oleadas[this.numero - 1];
    const tope = Math.min(datos.maxSimultaneo, MAX_VIVOS);
    let vivos = ctx.vivos;
    this.acum += dt;
    let aparecio = false;
    while (this.cola.length > 0 && this.acum >= this.proximoIntervalo && vivos < tope) {
      const tipo = this.cola[0];
      const punto = this.elegirPunto(ctx, tipo);
      if (!punto) break;
      if (ctx.aparecer(tipo, punto.pos, punto.zona) === false) break;
      this.cola.shift();
      vivos++;
      aparecio = true;
      this.acum -= this.proximoIntervalo;
      this.proximoIntervalo = this.sorteoIntervalo(datos);
      if (tipo === 'coloso' && datos.jefe && !this.jefeAnunciado) {
        this.jefeAnunciado = true;
        this.eventos.emitir({ tipo: 'jefe', numero: this.numero });
      }
    }
    // Sin hueco o sin cola no se acumula tiempo para soltar una ráfaga después.
    if (this.acum > this.proximoIntervalo) this.acum = this.proximoIntervalo;

    if (!aparecio && this.cola.length === 0 && ctx.vivos === 0 && !this.objetivoPendiente) {
      this.terminarOleada(datos);
    }
  }

  private terminarOleada(datos: DatosOleada): void {
    this.eventos.emitir({ tipo: 'oleada_fin', numero: this.numero });
    this.marcador.oleadaSuperada();
    if (this.numero >= this.oleadas.length) {
      this.estado = 'victoria';
      const r = this.marcador.finalizar();
      this.eventos.emitir({ tipo: 'victoria', puntuacion: r.puntuacion, tiempo: r.tiempo, nuevaMarca: r.nuevaMarca });
      return;
    }
    this.estado = 'pausa';
    this.restante = datos.pausa;
    this.eventos.emitir({ tipo: 'pausa_inicio', segundos: datos.pausa, siguiente: this.numero + 1 });
  }

  /**
   * Punto lejos del jugador y fuera de su vista inmediata. Entre los válidos reparte: el menos
   * usado, sin repetir el anterior. Si ninguno está a `DIST_MIN_APARICION` (nivel pequeño), valen
   * los que estén a `DIST_MIN_CERCA` fuera de su campo visual y el más lejano si está a esa
   * distancia. Si tampoco hay ninguno, el más lejano. Solo cuentan los puntos donde cabe `tipo`
   * (si el nivel no tiene ninguno para él, valen todos: mejor un sitio justo que no aparecer).
   */
  private elegirPunto(ctx: ContextoDirector, tipo: TipoEnemigo): PuntoAparicion | null {
    const { jugador } = ctx;
    const caben = ctx.puntos.filter((pt) => admiteTipo(pt, tipo));
    const puntos = caben.length > 0 ? caben : ctx.puntos;
    if (puntos.length === 0) return null;
    // Clave estable del punto (los índices cambian según el tipo filtre unos u otros).
    const clave = (i: number) => `${puntos[i].zona}:${puntos[i].pos.join(',')}`;
    const p = jugador.pos;
    const validos: number[] = [];
    const cerca: number[] = [];
    let lejano = 0;
    let dMax = -1;
    const enVista = (pt: PuntoAparicion, cono: number): boolean => {
      if (jugador.yaw === undefined) return false;
      const dx = pt.pos[0] - p[0], dz = pt.pos[2] - p[2];
      const horiz = Math.hypot(dx, dz);
      if (horiz <= 1e-6) return false;
      const cos = (dx * -Math.sin(jugador.yaw) + dz * -Math.cos(jugador.yaw)) / horiz;
      return Math.acos(Math.min(1, Math.max(-1, cos))) < cono;
    };
    puntos.forEach((pt, i) => {
      const d = distancia(pt.pos, p);
      if (d > dMax) {
        dMax = d;
        lejano = i;
      }
      if (d >= DIST_MIN_CERCA && !enVista(pt, CONO_VISTA_CERCA)) cerca.push(i);
      if (d < DIST_MIN_APARICION) return;
      if (d < DIST_VISTA && enVista(pt, CONO_VISTA)) return;
      validos.push(i);
    });
    if (validos.length === 0) {
      if (dMax >= DIST_MIN_CERCA && !cerca.includes(lejano)) cerca.push(lejano);
      validos.push(...cerca);
    }
    let elegido: number;
    if (validos.length === 0) {
      elegido = lejano;
    } else {
      let candidatos = validos.length > 1 ? validos.filter((i) => clave(i) !== this.ultimoPunto) : validos;
      const minUsos = Math.min(...candidatos.map((i) => this.usos.get(clave(i)) ?? 0));
      candidatos = candidatos.filter((i) => (this.usos.get(clave(i)) ?? 0) === minUsos);
      elegido = this.azar.elegir(candidatos);
      this.usos.set(clave(elegido), minUsos + 1);
    }
    this.ultimoPunto = clave(elegido);
    return puntos[elegido];
  }
}
