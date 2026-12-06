/** Generador aleatorio con semilla (mulberry32). Todo lo aleatorio de la simulación pasa por aquí. */
export class Azar {
  private s: number;
  constructor(semilla: number) {
    this.s = semilla >>> 0;
  }
  /** Número en [0, 1). */
  sig(): number {
    this.s = (this.s + 0x6d2b79f5) >>> 0;
    let t = this.s;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  }
  /** Número en [a, b). */
  entre(a: number, b: number): number {
    return a + (b - a) * this.sig();
  }
  /** Entero en [a, b]. */
  entero(a: number, b: number): number {
    return Math.floor(this.entre(a, b + 1));
  }
  elegir<T>(lista: readonly T[]): T {
    return lista[Math.floor(this.sig() * lista.length)];
  }
}
