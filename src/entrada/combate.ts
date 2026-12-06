/** Órdenes de combate: gatillo mantenido, recarga y cambio de arma. Teclado/ratón, táctil y `lab` conviven. */
export class EntradaCombate {
  /** Gatillo del ratón (botón izquierdo con el puntero bloqueado). */
  raton = false;
  /** Botón de disparo táctil. */
  tactil = false;
  /** Gatillo por programa (ganchos de prueba). */
  manual = false;
  private recarga = false;
  private indice: number | null = null;
  private ciclo = 0;

  get gatillo(): boolean {
    return this.raton || this.tactil || this.manual;
  }

  pedirRecarga(): void {
    this.recarga = true;
  }

  /** Devuelve true una sola vez por petición de recarga. */
  consumirRecarga(): boolean {
    const r = this.recarga;
    this.recarga = false;
    return r;
  }

  /** Arma por posición (0 = primera de `ARMAS_ORDEN`). */
  pedirArma(indice: number): void {
    this.indice = indice;
    this.ciclo = 0;
  }

  /** Siguiente (+1) o anterior (-1) de las armas que se llevan. */
  pedirCiclo(sentido: number): void {
    this.ciclo += Math.sign(sentido);
    this.indice = null;
  }

  /** Cambio pedido desde la última llamada (y lo borra). */
  consumirCambio(): { indice: number | null; ciclo: number } {
    const c = { indice: this.indice, ciclo: this.ciclo };
    this.indice = null;
    this.ciclo = 0;
    return c;
  }

  soltarTodo(): void {
    this.raton = this.tactil = this.manual = false;
    this.recarga = false;
    this.indice = null;
    this.ciclo = 0;
  }
}
