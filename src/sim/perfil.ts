// Perfil de CPU por bloques (H5.2): cada bloque suma los milisegundos que gasta dentro de un
// fotograma; al cerrar el fotograma se guarda la suma en una ventana de los últimos `VENTANA`
// fotogramas. `window.lab.perfil()` devuelve la media y el peor de cada bloque (lo imprime `?diag`).
// Sin three ni DOM: solo `performance.now()` (que también existe en Node). No reserva memoria al medir.

/** Fotogramas que se promedian. */
export const VENTANA = 60;

const reloj: { now(): number } = globalThis.performance ?? Date;

export class Bloque {
  /** Suma del fotograma en curso, ms (o recuento, en los contadores). */
  actual = 0;
  private readonly hist = new Float64Array(VENTANA);
  private n = 0;
  private i = 0;

  constructor(readonly nombre: string) {}

  /** Suma el tiempo transcurrido desde `t0` (de `ahora()`). */
  sumar(t0: number): void {
    this.actual += reloj.now() - t0;
  }

  /** Suma una cantidad (contadores: pasos, rayos…). */
  anadir(x: number): void {
    this.actual += x;
  }

  /** Cierra el fotograma: guarda la suma y la pone a cero. */
  cerrar(): void {
    this.hist[this.i] = this.actual;
    this.i = (this.i + 1) % VENTANA;
    if (this.n < VENTANA) this.n++;
    this.actual = 0;
  }

  get media(): number {
    let s = 0;
    for (let k = 0; k < this.n; k++) s += this.hist[k];
    return this.n ? s / this.n : 0;
  }

  get peor(): number {
    let m = 0;
    for (let k = 0; k < this.n; k++) if (this.hist[k] > m) m = this.hist[k];
    return m;
  }

  reiniciar(): void {
    this.hist.fill(0);
    this.n = this.i = 0;
    this.actual = 0;
  }
}

export interface ResumenPerfil {
  /** Fotogramas promediados. */
  cuadros: number;
  /** Media de cada bloque en los últimos fotogramas, ms por fotograma (contadores: unidades). */
  ms: Record<string, number>;
  /** Peor fotograma de cada bloque. */
  peor: Record<string, number>;
}

class Perfil {
  private readonly bloques = new Map<string, Bloque>();
  private cuadros = 0;

  /** Bloque con ese nombre (se crea la primera vez; guárdalo en una constante). */
  bloque(nombre: string): Bloque {
    let b = this.bloques.get(nombre);
    if (!b) this.bloques.set(nombre, (b = new Bloque(nombre)));
    return b;
  }

  ahora(): number {
    return reloj.now();
  }

  /** Cierra el fotograma de todos los bloques. */
  cerrarCuadro(): void {
    for (const b of this.bloques.values()) b.cerrar();
    if (this.cuadros < VENTANA) this.cuadros++;
  }

  reiniciar(): void {
    for (const b of this.bloques.values()) b.reiniciar();
    this.cuadros = 0;
  }

  resumen(): ResumenPerfil {
    const ms: Record<string, number> = {};
    const peor: Record<string, number> = {};
    const nombres = [...this.bloques.keys()].sort();
    for (const n of nombres) {
      const b = this.bloques.get(n)!;
      ms[n] = b.media;
      peor[n] = b.peor;
    }
    return { cuadros: this.cuadros, ms, peor };
  }
}

/** Perfil único de la página. */
export const perfil = new Perfil();
