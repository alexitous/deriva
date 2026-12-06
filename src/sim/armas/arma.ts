import type { Vec3 } from '../../nivel/tipos';
import type { Azar } from '../azar';
import type { DatosArma } from '../datos/armas';
import type { ColaEventos, Objetivo } from '../tipos';
import type { EventoArma } from './eventos';
import type { MundoRayos } from './rayos';
import { cruz, esc, normalizar, suma } from './vec';

export type EstadoArma = 'lista' | 'disparando' | 'recargando' | 'cambiando';

/** Lo que el arma necesita del mundo. Se comparte entre todas las armas del arsenal. */
export interface ContextoArma {
  eventos: ColaEventos<EventoArma>;
  mundo: MundoRayos;
  /** Objetivos actuales (se consulta en cada disparo). */
  objetivos: () => readonly Objetivo[];
  azar: Azar;
}

export interface EntradaArma {
  /** Gatillo mantenido. La semiautomática dispara al pasar de suelto a pulsado. */
  gatillo: boolean;
  recargar: boolean;
  origen: Vec3;
  /** Dirección de la mira (se normaliza por dentro). */
  direccion: Vec3;
  /** El jugador se desplaza: usa la dispersión de andando. */
  moviendose: boolean;
}

/** Multiplicadores de las mejoras de terminal. */
export interface MejorasArma {
  dano: number;
  cadencia: number;
  cargadorExtra: number;
}

const EPS = 1e-9;
/** Una pulsación de arma semiautomática hecha un poco antes de poder disparar no se pierde. */
const BUFFER_PULSACION = 0.15;

export class Arma {
  readonly datos: DatosArma;
  readonly mejoras: MejorasArma = { dano: 1, cadencia: 1, cargadorExtra: 0 };
  /** Balas en el cargador. */
  cargador: number;
  /** Munición de reserva (Infinity en la pistola). */
  reserva: number;

  private ctx: ContextoArma;
  private espera = 0; // tiempo hasta el siguiente disparo permitido
  private tRecarga = 0; // >0 mientras recarga
  private tCambio = 0; // >0 mientras se saca el arma
  private gatilloPrevio = false;
  private pendiente = 0; // pulsación semiautomática guardada
  private avisoVacio = false;
  private extra = 0; // dispersión añadida por fuego sostenido (rad)

  constructor(datos: DatosArma, ctx: ContextoArma) {
    this.datos = datos;
    this.ctx = ctx;
    this.cargador = datos.cargador;
    this.reserva = datos.reservaInfinita ? Infinity : datos.reserva;
  }

  get capacidad(): number {
    return this.datos.cargador + this.mejoras.cargadorExtra;
  }

  get estado(): EstadoArma {
    if (this.tCambio > 0) return 'cambiando';
    if (this.tRecarga > 0) return 'recargando';
    if (this.espera > EPS) return 'disparando';
    return 'lista';
  }

  /** Progreso de la recarga de 0 a 1 (0 si no recarga). */
  get progresoRecarga(): number {
    return this.tRecarga > 0 ? 1 - this.tRecarga / this.datos.tiempoRecarga : 0;
  }

  /** Semiángulo actual del cono de dispersión. */
  dispersionActual(moviendose: boolean): number {
    const d = this.datos.dispersion;
    return (moviendose ? d.andando : d.quieto) + this.extra;
  }

  /** Empieza a sacar el arma: bloquea el disparo durante `tiempoCambio`. */
  sacar(): void {
    this.cancelarRecarga();
    this.tCambio = this.datos.tiempoCambio;
    this.espera = 0;
    this.extra = 0;
    this.pendiente = 0;
    this.gatilloPrevio = true; // evita disparar por un gatillo que ya estaba pulsado
  }

  /** Guarda el arma: la recarga en curso se pierde. */
  guardar(): void {
    this.cancelarRecarga();
  }

  cancelarRecarga(): void {
    this.tRecarga = 0;
  }

  puedeRecargar(): boolean {
    return this.tRecarga <= 0 && this.cargador < this.capacidad && this.reserva > 0;
  }

  /** Añade munición a la reserva; devuelve cuánta cabía. */
  anadirReserva(n: number): number {
    if (this.datos.reservaInfinita) return 0;
    const cabe = Math.max(0, this.datos.reservaMax - this.reserva);
    const t = Math.min(cabe, Math.max(0, Math.floor(n)));
    this.reserva += t;
    return t;
  }

  paso(dt: number, e: EntradaArma): void {
    const d = this.datos;
    // La dispersión sostenida solo se recupera cuando el arma no está en pleno ciclo de fuego.
    if (this.espera <= EPS) {
      this.extra = Math.max(0, this.extra - (d.dispersion.sostenida / d.dispersion.recuperacion) * dt);
    }

    const pulsado = e.gatillo && !this.gatilloPrevio;
    this.gatilloPrevio = e.gatillo;
    if (!e.gatillo) this.avisoVacio = false;

    if (this.tCambio > 0) {
      this.tCambio -= dt;
      if (this.tCambio > 0) return;
      this.tCambio = 0;
    }

    if (this.tRecarga > 0) {
      this.tRecarga -= dt;
      if (this.tRecarga <= 0) this.terminarRecarga();
    }

    // Si ya estaba lista no hay arrastre; si la espera acaba dentro de este paso, el sobrante se arrastra.
    this.espera = this.espera > EPS ? this.espera - dt : 0;
    if (pulsado) this.pendiente = BUFFER_PULSACION;
    else this.pendiente = Math.max(0, this.pendiente - dt);

    if (e.recargar && this.puedeRecargar()) this.iniciarRecarga();

    if (this.tRecarga <= 0) {
      const auto = d.automatica;
      let quiere = auto ? e.gatillo : this.pendiente > 0;
      const intervalo = 1 / (d.cadencia * this.mejoras.cadencia);
      while (quiere && this.espera <= EPS && this.cargador > 0) {
        this.disparar(e);
        this.espera += intervalo;
        if (!auto) {
          this.pendiente = 0;
          quiere = false;
        }
      }
      if (quiere && this.cargador <= 0 && this.espera <= EPS) {
        if (this.reserva > 0) this.iniciarRecarga();
        else if (!this.avisoVacio) {
          this.avisoVacio = true;
          this.ctx.eventos.emitir({ tipo: 'sin_municion', arma: d.id });
        }
      }
    }
    if (this.espera < 0) this.espera = 0;

    // Recarga automática con el cargador vacío.
    if (this.cargador <= 0 && this.puedeRecargar()) this.iniciarRecarga();
  }

  private iniciarRecarga(): void {
    this.tRecarga = this.datos.tiempoRecarga;
    this.pendiente = 0;
    this.ctx.eventos.emitir({ tipo: 'recarga_inicio', arma: this.datos.id, duracion: this.datos.tiempoRecarga });
  }

  private terminarRecarga(): void {
    this.tRecarga = 0;
    const falta = this.capacidad - this.cargador;
    const toma = Math.min(falta, this.reserva);
    this.cargador += toma;
    if (this.reserva !== Infinity) this.reserva -= toma;
    this.ctx.eventos.emitir({ tipo: 'recarga_fin', arma: this.datos.id, cargador: this.cargador });
  }

  private disparar(e: EntradaArma): void {
    const d = this.datos;
    const dir = normalizar(e.direccion);
    this.cargador--;
    const disp = this.dispersionActual(e.moviendose);
    this.extra = Math.min(d.dispersion.sostenida, this.extra + d.dispersion.sostenida / d.dispersion.disparosParaMaximo);

    this.ctx.eventos.emitir({
      tipo: 'disparo',
      arma: d.id,
      origen: [e.origen[0], e.origen[1], e.origen[2]],
      direccion: dir,
      retroceso: { ...d.retrocesoVisual },
      empuje: esc(dir, -d.empuje),
    });

    // Base ortonormal de la mira para repartir la dispersión.
    const ref: Vec3 = Math.abs(dir[1]) > 0.99 ? [1, 0, 0] : [0, 1, 0];
    const der = normalizar(cruz(dir, ref));
    const arr = cruz(der, dir);
    const objetivos = this.ctx.objetivos();
    for (let i = 0; i < d.perdigones; i++) {
      const ang = disp * Math.sqrt(this.ctx.azar.sig());
      const fase = this.ctx.azar.sig() * Math.PI * 2;
      const t = Math.tan(ang);
      const dp = normalizar(suma(dir, suma(esc(der, Math.cos(fase) * t), esc(arr, Math.sin(fase) * t))));
      const imp = this.ctx.mundo.lanzar(e.origen, dp, d.alcance, objetivos);
      if (!imp) continue;
      let dano = 0;
      if (imp.objetivo) {
        dano = d.dano * this.mejoras.dano * factorCaida(d, imp.dist);
        imp.objetivo.recibirDano(dano, imp.punto);
      }
      this.ctx.eventos.emitir({
        tipo: 'impacto',
        arma: d.id,
        punto: imp.punto,
        normal: imp.normal,
        objetivo: imp.objetivo !== null,
        dano,
      });
    }
  }
}

/** Factor de daño (de `minimo` a 1) según la distancia recorrida. */
export function factorCaida(d: DatosArma, dist: number): number {
  const { inicio, fin, minimo } = d.caida;
  if (dist <= inicio) return 1;
  if (dist >= fin) return minimo;
  return 1 - (1 - minimo) * ((dist - inicio) / (fin - inicio));
}
