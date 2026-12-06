/** Lo que el jugador necesita saber de los controles; lo rellenan teclado, táctil, etc. */
export interface Entrada {
  /** x: +1 derecha; z: +1 adelante. Rango -1..1. */
  readonly mover: { x: number; z: number };
  /** Radianes. yaw 0 mira hacia -Z; positivo gira a la izquierda. */
  yaw: number;
  /** Radianes. Positivo mira hacia arriba. */
  pitch: number;
  /** Mantenido: el jugador quiere correr. */
  readonly correr: boolean;
  /** Mantenido: el jugador quiere ir agachado. */
  readonly agachar: boolean;
  /** Devuelve true una sola vez por cada pulsación de salto. */
  consumirSalto(): boolean;
}

export const LIMITE_PITCH = (89 * Math.PI) / 180;

/** Lo que aporta cada dispositivo (teclado, táctil, ganchos de prueba). */
export interface FuenteEntrada {
  x: number;
  z: number;
  correr: boolean;
  agachar: boolean;
}

export const fuenteVacia = (): FuenteEntrada => ({ x: 0, z: 0, correr: false, agachar: false });

const limitar = (v: number) => Math.max(-1, Math.min(1, v));

/** Estado de entrada único; teclado, táctil y `lab` escriben en sus fuentes y conviven. */
export class EntradaJugador implements Entrada {
  yaw = 0;
  pitch = 0;
  readonly teclado = fuenteVacia();
  readonly tactil = fuenteVacia();
  /** Entrada añadida por programa (ganchos de prueba). */
  readonly manual = fuenteVacia();
  private salto = false;

  private get fuentes(): FuenteEntrada[] {
    return [this.teclado, this.tactil, this.manual];
  }

  get mover(): { x: number; z: number } {
    let x = 0, z = 0;
    for (const f of this.fuentes) { x += f.x; z += f.z; }
    return { x: limitar(x), z: limitar(z) };
  }

  get correr(): boolean {
    return this.fuentes.some((f) => f.correr);
  }

  get agachar(): boolean {
    return this.fuentes.some((f) => f.agachar);
  }

  pedirSalto(): void {
    this.salto = true;
  }

  consumirSalto(): boolean {
    const s = this.salto;
    this.salto = false;
    return s;
  }

  girar(dYaw: number, dPitch: number): void {
    this.yaw += dYaw;
    this.pitch = Math.max(-LIMITE_PITCH, Math.min(LIMITE_PITCH, this.pitch + dPitch));
  }

  /** Suelta todo lo pulsado (p. ej. al perder el foco o reiniciar). */
  soltarTodo(): void {
    for (const f of this.fuentes) Object.assign(f, fuenteVacia());
    this.salto = false;
  }
}
