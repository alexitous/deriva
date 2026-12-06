import type { Vec3 } from '../nivel/tipos';

/** Algo a lo que se puede disparar o golpear: un dron, el jugador, una torreta. */
export interface Objetivo {
  readonly id: number;
  /** Centro de la esfera de impacto, en coordenadas de juego. */
  readonly centro: Vec3;
  readonly radio: number;
  readonly vivo: boolean;
  recibirDano(cantidad: number, punto: Vec3): void;
}

/** Resultado de lanzar un rayo contra el nivel y los objetivos. */
export interface Impacto {
  dist: number;
  punto: Vec3;
  normal: Vec3;
  /** Objetivo alcanzado, o null si el rayo dio en el nivel. */
  objetivo: Objetivo | null;
}

/** Hechos que la simulación produce y la vista o el sonido consumen. Cada módulo añade los suyos. */
export interface EventoBase {
  tipo: string;
}

/** Cola que la simulación llena en cada paso y la vista vacía en cada fotograma. */
export class ColaEventos<E extends EventoBase> {
  private cola: E[] = [];
  emitir(e: E): void {
    this.cola.push(e);
  }
  /** Devuelve los eventos pendientes y vacía la cola. */
  vaciar(): E[] {
    const c = this.cola;
    this.cola = [];
    return c;
  }
}
