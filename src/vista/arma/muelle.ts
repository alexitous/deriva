// Muelles amortiguados para el movimiento del arma en primera persona. Lógica pura (sin three).

/** Paso máximo de integración: el fotograma real puede durar mucho más (se subdivide). */
const PASO_MAX = 1 / 240;

/** Muelle de un grado de libertad: x tiende a `objetivo` con rigidez `k` (1/s²) y amortiguamiento `c` (1/s). */
export class Muelle {
  x = 0;
  v = 0;

  constructor(public k: number, public c: number) {}

  /** Muelle con frecuencia propia `w` (rad/s) y razón de amortiguamiento `zeta` (1 = crítico). */
  static conFrecuencia(w: number, zeta: number): Muelle {
    return new Muelle(w * w, 2 * zeta * w);
  }

  /** Frecuencia propia (rad/s). */
  get w(): number {
    return Math.sqrt(this.k);
  }

  /** Avanza `dt` segundos (semi-implícito, subdividido). */
  paso(dt: number, objetivo = 0): number {
    if (!(dt > 0)) return this.x;
    const n = Math.min(64, Math.ceil(dt / PASO_MAX));
    const h = dt / n;
    for (let i = 0; i < n; i++) {
      const a = -this.k * (this.x - objetivo) - this.c * this.v;
      this.v += a * h;
      this.x += this.v * h;
    }
    return this.x;
  }

  /**
   * Golpe de velocidad que, partiendo del reposo, lleva el muelle a un máximo de unos `pico`
   * (exacto con amortiguamiento crítico: el máximo de x(t) = v₀·t·e^(−wt) es v₀ / (w·e)).
   */
  golpe(pico: number): void {
    this.v += pico * this.w * Math.E;
  }

  reiniciar(): void {
    this.x = 0;
    this.v = 0;
  }
}

/** Suavizado exponencial independiente de la duración del fotograma. */
export function suavizar(actual: number, objetivo: number, dt: number, tasa: number): number {
  return objetivo + (actual - objetivo) * Math.exp(-tasa * Math.max(0, dt));
}

export function limitar(x: number, a: number, b: number): number {
  return x < a ? a : x > b ? b : x;
}

/** Ángulo envuelto a (−π, π]. */
export function envolver(a: number): number {
  a = (a + Math.PI) % (2 * Math.PI);
  if (a < 0) a += 2 * Math.PI;
  return a - Math.PI;
}
