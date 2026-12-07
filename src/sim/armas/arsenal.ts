import { Azar } from '../azar';
import { ARMAS, ARMAS_ORDEN, type ArmaId } from '../datos/armas';
import type { ColaEventos, Objetivo } from '../tipos';
import { Arma, type EntradaArma } from './arma';
import type { EventoArma } from './eventos';
import type { MundoRayos } from './rayos';

export interface EntradaArsenal extends EntradaArma {
  /** Cambiar a esta arma (si se lleva). */
  cambiarA?: ArmaId;
  /** Pasar a la siguiente arma que se lleve. */
  siguiente?: boolean;
}

/** Las armas que lleva el jugador. Solo la actual avanza en cada paso. */
export class Arsenal {
  private armas = new Map<ArmaId, Arma>();
  private orden: ArmaId[] = [];
  private actualId: ArmaId;
  private readonly ctx;

  constructor(
    eventos: ColaEventos<EventoArma>,
    mundo: MundoRayos,
    objetivos: () => readonly Objetivo[],
    azar: Azar,
    llevadas: readonly ArmaId[] = ARMAS_ORDEN,
    /**
     * Arma con la que se empieza, ya en la mano y lista para disparar. Sin ella se saca la primera
     * de `ARMAS_ORDEN` que se lleve (con su tiempo de cambio).
     */
    inicial?: ArmaId,
  ) {
    this.ctx = { eventos, mundo, objetivos, azar };
    for (const id of ARMAS_ORDEN) if (llevadas.includes(id)) this.anadir(id);
    if (inicial && this.armas.has(inicial)) {
      this.actualId = inicial;
    } else {
      this.actualId = this.orden[0] ?? 'pistola';
      this.actual.sacar();
    }
  }

  get actual(): Arma {
    return this.armas.get(this.actualId)!;
  }
  get llevadas(): readonly ArmaId[] {
    return this.orden;
  }
  arma(id: ArmaId): Arma | undefined {
    return this.armas.get(id);
  }

  /** Añade un arma al arsenal (no hace nada si ya se lleva). */
  anadir(id: ArmaId): void {
    if (this.armas.has(id)) return;
    this.armas.set(id, new Arma(ARMAS[id], this.ctx));
    this.orden = ARMAS_ORDEN.filter((i) => this.armas.has(i));
  }

  /** Cambia de arma; cancela la recarga de la actual. Devuelve false si no se pudo. */
  cambiar(id: ArmaId): boolean {
    if (id === this.actualId || !this.armas.has(id)) return false;
    const de = this.actualId;
    this.actual.guardar();
    this.actualId = id;
    this.actual.sacar();
    this.ctx.eventos.emitir({ tipo: 'cambio_arma', de, a: id, duracion: this.actual.datos.tiempoCambio });
    return true;
  }

  siguiente(): boolean {
    if (this.orden.length < 2) return false;
    const i = this.orden.indexOf(this.actualId);
    return this.cambiar(this.orden[(i + 1) % this.orden.length]);
  }

  /** Recoge munición para un arma; devuelve cuánta se aceptó (el resto se queda en el suelo). */
  recogerMunicion(id: ArmaId, cantidad: number): number {
    return this.armas.get(id)?.anadirReserva(cantidad) ?? 0;
  }

  paso(dt: number, e: EntradaArsenal): void {
    if (e.cambiarA) this.cambiar(e.cambiarA);
    else if (e.siguiente) this.siguiente();
    this.actual.paso(dt, e);
  }
}
