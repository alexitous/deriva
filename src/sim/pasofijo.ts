/** Bucle de paso fijo con acumulador. Sin dependencias de DOM. */
import { perfil } from './perfil';

export const PASO = 1 / 60;
/**
 * Pasos como mucho por fotograma: con fps bajos el atraso se descarta y el juego va algo más lento
 * en vez de hundirse (cada paso de más alarga el fotograma siguiente: espiral).
 */
export const MAX_PASOS = 3;

const B_SIM = perfil.bloque('sim');
const B_PASOS = perfil.bloque('sim.pasos');

export class PasoFijo {
  private acumulador = 0;
  /** Pasos dados en la última llamada a `avanzar`. */
  ultimos = 0;

  constructor(readonly paso = PASO, readonly maxPasos = MAX_PASOS) {}

  /** Acumula `dt` y llama a `sim(paso)` las veces que toque. Devuelve los pasos dados. */
  avanzar(dt: number, sim: (paso: number) => void): number {
    this.acumulador += Math.max(0, dt);
    let n = 0;
    const t0 = perfil.ahora();
    while (this.acumulador >= this.paso - 1e-9 && n < this.maxPasos) {
      sim(this.paso);
      this.acumulador -= this.paso;
      n++;
    }
    // Si nos pasamos del máximo, se descarta el atraso para no entrar en espiral.
    if (n === this.maxPasos) this.acumulador = Math.min(this.acumulador, this.paso);
    if (n > 0) B_SIM.sumar(t0);
    B_PASOS.anadir(n);
    this.ultimos = n;
    return n;
  }

  /** Fracción del siguiente paso ya acumulada (0..1), útil para interpolar. */
  get alfa(): number {
    return this.acumulador / this.paso;
  }

  reiniciar(): void {
    this.acumulador = 0;
  }
}
