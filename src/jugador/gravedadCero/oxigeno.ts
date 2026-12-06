// Oxígeno del traje: reserva en segundos, consumo, recarga presurizada, avisos y asfixia.

export const OXIGENO_MAX = 150; // s de reserva a consumo base
export const CONSUMO_BASE = 1; // s de reserva por segundo
/** Consumo extra por segundo a plena potencia de propulsores (proporcional a la intensidad). */
export const CONSUMO_PROPULSOR = 1.5;
/** Recarga por segundo dentro de una zona presurizada (llena en 6 s). */
export const RECARGA = 25;
/** Umbrales de aviso como fracción de la reserva, de mayor a menor. */
export const UMBRALES_AVISO = [0.5, 0.25, 0.1] as const;
/** Daño por segundo sin oxígeno. */
export const DANO_ASFIXIA = 12;

export type NivelOxigeno = 'normal' | 'bajo' | 'critico' | 'agotado';

export type EventoOxigeno =
  | { tipo: 'oxigeno_aviso'; umbral: number }
  | { tipo: 'oxigeno_agotado' }
  | { tipo: 'oxigeno_lleno' };

export interface CondicionesOxigeno {
  /** Intensidad de los propulsores en este paso (0..1). */
  empuje: number;
  /** Dentro de una zona presurizada (interior o esclusa con presión). */
  presurizado: boolean;
}

export class Oxigeno {
  reserva: number;
  /** Umbrales ya avisados (se rearman al recargar por encima). */
  private avisados = new Set<number>();
  private agotadoAvisado = false;

  constructor(readonly max = OXIGENO_MAX) {
    this.reserva = max;
  }

  get fraccion(): number {
    return this.reserva / this.max;
  }

  get nivel(): NivelOxigeno {
    const f = this.fraccion;
    if (f <= 0) return 'agotado';
    if (f <= UMBRALES_AVISO[2]) return 'critico';
    if (f <= UMBRALES_AVISO[1]) return 'bajo';
    return 'normal';
  }

  /** Consumo por segundo en estas condiciones (0 dentro). */
  static consumo(c: CondicionesOxigeno): number {
    return c.presurizado ? 0 : CONSUMO_BASE + CONSUMO_PROPULSOR * Math.max(0, Math.min(1, c.empuje));
  }

  /** Avanza `dt`. Devuelve el daño por asfixia de este paso y los eventos de aviso. */
  paso(dt: number, c: CondicionesOxigeno): { dano: number; eventos: EventoOxigeno[] } {
    const eventos: EventoOxigeno[] = [];
    let dano = 0;
    if (c.presurizado) {
      const antes = this.reserva;
      this.reserva = Math.min(this.max, this.reserva + RECARGA * dt);
      for (const u of UMBRALES_AVISO) if (this.fraccion > u) this.avisados.delete(u);
      if (this.reserva > 0) this.agotadoAvisado = false;
      if (antes < this.max && this.reserva >= this.max) eventos.push({ tipo: 'oxigeno_lleno' });
      return { dano, eventos };
    }
    const gasto = Oxigeno.consumo(c) * dt;
    if (this.reserva > 0) {
      const sobra = gasto - this.reserva;
      this.reserva = Math.max(0, this.reserva - gasto);
      // La parte del paso ya sin oxígeno también hace daño.
      if (sobra > 0) dano += (sobra / Oxigeno.consumo(c)) * DANO_ASFIXIA;
    } else {
      dano += DANO_ASFIXIA * dt;
    }
    for (const u of UMBRALES_AVISO) {
      if (this.fraccion <= u && !this.avisados.has(u)) {
        this.avisados.add(u);
        eventos.push({ tipo: 'oxigeno_aviso', umbral: u });
      }
    }
    if (this.reserva <= 0 && !this.agotadoAvisado) {
      this.agotadoAvisado = true;
      eventos.push({ tipo: 'oxigeno_agotado' });
    }
    return { dano, eventos };
  }

  rellenar(): void {
    this.reserva = this.max;
    this.avisados.clear();
    this.agotadoAvisado = false;
  }
}
