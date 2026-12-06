/** Bucle de paso fijo con acumulador. Sin dependencias de DOM. */
export const PASO = 1 / 60;
export const MAX_PASOS = 3;

export class PasoFijo {
  private acumulador = 0;

  constructor(readonly paso = PASO, readonly maxPasos = MAX_PASOS) {}

  /** Acumula `dt` y llama a `sim(paso)` las veces que toque. Devuelve los pasos dados. */
  avanzar(dt: number, sim: (paso: number) => void): number {
    this.acumulador += Math.max(0, dt);
    let n = 0;
    while (this.acumulador >= this.paso - 1e-9 && n < this.maxPasos) {
      sim(this.paso);
      this.acumulador -= this.paso;
      n++;
    }
    // Si nos pasamos del máximo, se descarta el atraso para no entrar en espiral.
    if (n === this.maxPasos) this.acumulador = Math.min(this.acumulador, this.paso);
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
