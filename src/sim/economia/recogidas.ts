import type { Vec3 } from '../../nivel/tipos';
import type { Azar } from '../azar';
import type { ArmaId } from '../datos/armas';
import { RECOGIDAS } from '../datos/economia';
import type { ColaEventos } from '../tipos';
import type { EventoEconomia } from './eventos';

export type ClaseRecogida = 'municion' | 'vida';

export interface Recogida {
  id: number;
  clase: ClaseRecogida;
  pos: Vec3;
  /** Munición: arma a la que va (null en vida). */
  arma: ArmaId | null;
  cantidad: number;
  /** Segundos que le quedan. */
  resto: number;
  activa: boolean;
}

/** Estado del jugador que decide qué y cuánto sueltan los drones. */
export interface EstadoEscasez {
  vida: number;
  vidaMax: number;
  /** Armas con munición finita que se llevan. */
  armas: readonly { id: ArmaId; reserva: number; reservaMax: number }[];
}

/** Qué hace el juego al tomar una recogida; devuelve cuánto se aceptó (0 = no cabe, se queda). */
export type Tomador = (r: Readonly<Recogida>) => number;

/** Fondo fijo de recogidas reutilizables: sin crear objetos durante la partida. */
export class Recogidas {
  private readonly fondo: Recogida[] = Array.from({ length: RECOGIDAS.fondo }, (_, i) => ({
    id: 0, clase: 'municion' as ClaseRecogida, pos: [0, 0, 0] as Vec3, arma: null, cantidad: 0, resto: 0, activa: false,
    _i: i,
  }));
  private siguienteId = 1;

  constructor(
    private readonly azar: Azar,
    public cola?: ColaEventos<EventoEconomia>,
  ) {}

  get activas(): readonly Recogida[] {
    return this.fondo.filter((r) => r.activa);
  }

  /** Probabilidad de soltar algo con este estado (más alta si el jugador va escaso). */
  probabilidad(e: EstadoEscasez): number {
    return this.escaso(e) ? RECOGIDAS.probEscaso : RECOGIDAS.probBase;
  }

  /** Un dron muere en `pos`: con cierta probabilidad suelta munición o vida. Devuelve la recogida o null. */
  alMorirDron(pos: Vec3, e: EstadoEscasez): Recogida | null {
    if (this.azar.sig() >= this.probabilidad(e)) return null;
    const faltaVida = e.vida < e.vidaMax * RECOGIDAS.umbralEscaso;
    const conMunicion = e.armas.length > 0;
    const pVida = !conMunicion ? 1 : faltaVida ? RECOGIDAS.proporcionVidaEscaso : RECOGIDAS.proporcionVida;
    if (this.azar.sig() < pVida) return this.crear('vida', pos, null, RECOGIDAS.vida);
    // Munición para el arma con menos reserva relativa.
    let peor = e.armas[0];
    for (const a of e.armas) if (a.reserva / a.reservaMax < peor.reserva / peor.reservaMax) peor = a;
    return this.crear('municion', pos, peor.id, Math.max(1, Math.round(peor.reservaMax * RECOGIDAS.fraccionMunicion)));
  }

  /** Suelta una recogida concreta (para pruebas o eventos del nivel). */
  crear(clase: ClaseRecogida, pos: Vec3, arma: ArmaId | null, cantidad: number): Recogida {
    // Hueco libre o, si el fondo está lleno, la más antigua (la que menos tiempo le queda).
    let h = this.fondo.find((r) => !r.activa);
    if (!h) {
      h = this.fondo[0];
      for (const r of this.fondo) if (r.resto < h.resto) h = r;
      this.cola?.emitir({ tipo: 'recogida_caduca', id: h.id });
    }
    h.id = this.siguienteId++;
    h.clase = clase;
    h.pos[0] = pos[0]; h.pos[1] = pos[1]; h.pos[2] = pos[2];
    h.arma = arma;
    h.cantidad = cantidad;
    h.resto = RECOGIDAS.caducidad;
    h.activa = true;
    this.cola?.emitir({ tipo: 'recogida_aparece', id: h.id, clase, pos: [pos[0], pos[1], pos[2]] });
    return h;
  }

  /** Avanza el tiempo, caduca y deja que el jugador recoja las que tenga cerca. Devuelve las tomadas. */
  paso(dt: number, posJugador: Vec3, vivo: boolean, tomar: Tomador): Recogida[] {
    const tomadas: Recogida[] = [];
    for (const r of this.fondo) {
      if (!r.activa) continue;
      r.resto -= dt;
      if (r.resto <= 0) {
        r.activa = false;
        this.cola?.emitir({ tipo: 'recogida_caduca', id: r.id });
        continue;
      }
      if (!vivo) continue;
      const d = Math.hypot(r.pos[0] - posJugador[0], r.pos[1] - posJugador[1], r.pos[2] - posJugador[2]);
      if (d > RECOGIDAS.radioRecogida) continue;
      const aceptado = tomar(r);
      if (aceptado <= 0) continue;
      r.activa = false;
      this.cola?.emitir({ tipo: 'recogida_tomada', id: r.id, clase: r.clase, cantidad: aceptado });
      tomadas.push({ ...r, pos: [...r.pos] as Vec3 });
    }
    return tomadas;
  }

  vaciar(): void {
    for (const r of this.fondo) r.activa = false;
  }

  private escaso(e: EstadoEscasez): boolean {
    if (e.vida < e.vidaMax * RECOGIDAS.umbralEscaso) return true;
    return e.armas.some((a) => a.reserva < a.reservaMax * RECOGIDAS.umbralEscaso);
  }
}
