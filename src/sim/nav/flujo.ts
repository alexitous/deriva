// Campo de flujo hacia un destino (el jugador): Dijkstra sobre la rejilla con 8 vecinos.
// Los agentes leen la distancia de las celdas vecinas y bajan por el gradiente.

import type { Rejilla } from './rejilla';

/** Costes enteros: recto 5, diagonal 7 (≈ 5·√2). */
const RECTO = 5;
const DIAG = 7;
export const INALCANZABLE = 0x7fffffff;

export class CampoFlujo {
  readonly rejilla: Rejilla;
  /** Distancia en unidades de coste (5 por celda recta) al destino; INALCANZABLE si no hay camino. */
  readonly dist: Int32Array;
  /** Celda destino del último cálculo, o -1. */
  destino = -1;
  /** Veces que se ha recalculado (para tests y depuración). */
  recalculos = 0;
  /** Mínimo de segundos entre dos recálculos. */
  intervaloMin: number;

  private reloj = 0;
  private ultimo = -Infinity;
  // Montículo binario preasignado: pares (coste, celda).
  private heapC: Int32Array;
  private heapI: Int32Array;
  private heapN = 0;
  private readonly vecDx = [1, -1, 0, 0, 1, 1, -1, -1];
  private readonly vecDz = [0, 0, 1, -1, 1, -1, 1, -1];

  constructor(rejilla: Rejilla, intervaloMin = 0.25) {
    this.rejilla = rejilla;
    this.intervaloMin = intervaloMin;
    const n = rejilla.ancho * rejilla.fondo;
    this.dist = new Int32Array(n).fill(INALCANZABLE);
    this.heapC = new Int32Array(n * 4 + 8);
    this.heapI = new Int32Array(n * 4 + 8);
  }

  /**
   * Avanza el reloj y recalcula si el destino ha cambiado de celda y ha pasado el
   * intervalo mínimo. Devuelve true si ha recalculado.
   */
  actualizar(dt: number, x: number, z: number): boolean {
    this.reloj += dt;
    const r = this.rejilla;
    const celda = r.transitableCercana(r.indice(x, z));
    if (celda === this.destino && this.recalculos > 0) return false;
    // Si el destino cambió demasiado pronto, se recalcula en una llamada posterior.
    if (this.reloj - this.ultimo < this.intervaloMin) return false;
    this.calcular(celda);
    this.ultimo = this.reloj;
    return true;
  }

  /** Obliga a recalcular en la próxima llamada a `actualizar` (el campo estaba dormido). */
  forzar(): void {
    this.ultimo = -Infinity;
    this.destino = -1;
  }

  /** Olvida el destino y el reloj (al reiniciar la partida). */
  reiniciar(): void {
    this.reloj = 0;
    this.ultimo = -Infinity;
    this.destino = -1;
    this.recalculos = 0;
    this.dist.fill(INALCANZABLE);
  }

  /** Dijkstra completo desde la celda `origen` (o todo inalcanzable si es -1). */
  calcular(origen: number): void {
    const r = this.rejilla;
    const d = this.dist;
    const t = r.transitable;
    const w = r.ancho;
    const f = r.fondo;
    d.fill(INALCANZABLE);
    this.destino = origen;
    this.recalculos++;
    if (origen < 0) return;
    this.heapN = 0;
    d[origen] = 0;
    this.meter(0, origen);
    while (this.heapN > 0) {
      const c = this.heapC[0];
      const i = this.sacar();
      if (c > d[i]) continue;
      const x = i % w;
      const z = (i - x) / w;
      for (let k = 0; k < 8; k++) {
        const nx = x + this.vecDx[k];
        const nz = z + this.vecDz[k];
        if (nx < 0 || nz < 0 || nx >= w || nz >= f) continue;
        const j = nz * w + nx;
        if (!t[j]) continue;
        let coste = RECTO;
        if (k >= 4) {
          // Sin cortar esquinas: las dos celdas laterales deben estar libres.
          if (!t[z * w + nx] || !t[nz * w + x]) continue;
          coste = DIAG;
        }
        const nd = c + coste;
        if (nd < d[j]) {
          d[j] = nd;
          this.meter(nd, j);
        }
      }
    }
  }

  /**
   * Siguiente celda bajando por el campo desde la celda `i` (la vecina con menor
   * distancia, sin cortar esquinas), o -1 si `i` es el destino o no hay camino.
   */
  siguiente(i: number): number {
    const r = this.rejilla;
    const w = r.ancho;
    const t = r.transitable;
    const d = this.dist;
    if (i < 0) return -1;
    const x = i % w;
    const z = (i - x) / w;
    let mejor = -1;
    let mejorD = t[i] ? d[i] : INALCANZABLE;
    for (let k = 0; k < 8; k++) {
      const nx = x + this.vecDx[k];
      const nz = z + this.vecDz[k];
      if (nx < 0 || nz < 0 || nx >= w || nz >= r.fondo) continue;
      const j = nz * w + nx;
      if (!t[j] || d[j] >= mejorD) continue;
      if (k >= 4 && (!t[z * w + nx] || !t[nz * w + x])) continue;
      mejor = j;
      mejorD = d[j];
    }
    return mejor;
  }

  private meter(c: number, i: number): void {
    let n = this.heapN++;
    if (n >= this.heapC.length) this.crecer();
    const hc = this.heapC;
    const hi = this.heapI;
    while (n > 0) {
      const p = (n - 1) >> 1;
      if (hc[p] <= c) break;
      hc[n] = hc[p];
      hi[n] = hi[p];
      n = p;
    }
    hc[n] = c;
    hi[n] = i;
  }

  private sacar(): number {
    const hc = this.heapC;
    const hi = this.heapI;
    const res = hi[0];
    const n = --this.heapN;
    const c = hc[n];
    const i = hi[n];
    let k = 0;
    for (;;) {
      let h = 2 * k + 1;
      if (h >= n) break;
      if (h + 1 < n && hc[h + 1] < hc[h]) h++;
      if (hc[h] >= c) break;
      hc[k] = hc[h];
      hi[k] = hi[h];
      k = h;
    }
    hc[k] = c;
    hi[k] = i;
    return res;
  }

  private crecer(): void {
    const c = new Int32Array(this.heapC.length * 2);
    const i = new Int32Array(this.heapI.length * 2);
    c.set(this.heapC);
    i.set(this.heapI);
    this.heapC = c;
    this.heapI = i;
  }
}
