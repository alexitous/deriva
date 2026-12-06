import type { ColaEventos } from '../tipos';
import {
  CREDITOS_BAJA, CREDITOS_OBJETIVO, CREDITOS_OLEADA, MULTIPLICADOR_MAX, PUNTOS_BAJA,
  PUNTOS_OLEADA, RACHA_ESCALON, VENTANA_RACHA, type TipoEnemigo,
} from '../datos/oleadas';
import type { EventoOleadas } from './eventos';

/** Dónde se guarda la mejor marca (en el juego, un envoltorio de localStorage). */
export interface AlmacenMarca {
  /** Mejor puntuación guardada, o null si no hay. */
  leer(): number | null;
  escribir(puntuacion: number): void;
}

export interface Resultado {
  puntuacion: number;
  tiempo: number;
  mejor: number;
  nuevaMarca: boolean;
}

/** Créditos, puntuación con multiplicador por rachas, tiempo de partida y mejor marca. */
export class Marcador {
  creditos = 0;
  puntuacion = 0;
  bajas = 0;
  tiempo = 0;
  racha = 0;
  private sinBajas = 0;
  private resultado: Resultado | null = null;

  constructor(
    private readonly almacen: AlmacenMarca,
    /** Cola donde se emiten los eventos `creditos`; el director la conecta a la suya si falta. */
    public cola?: ColaEventos<EventoOleadas>,
  ) {}

  /** Multiplicador actual: 1 + 0,5 por cada `RACHA_ESCALON` bajas seguidas, hasta el máximo. */
  get multiplicador(): number {
    return Math.min(MULTIPLICADOR_MAX, 1 + 0.5 * Math.floor(this.racha / RACHA_ESCALON));
  }

  /** Mejor marca guardada (0 si no hay). */
  get mejor(): number {
    return this.almacen.leer() ?? 0;
  }

  /** Avanza el reloj de la partida y deshace la racha si pasa mucho sin bajas. */
  paso(dt: number): void {
    if (this.resultado) return;
    this.tiempo += dt;
    this.sinBajas += dt;
    if (this.racha > 0 && this.sinBajas > VENTANA_RACHA) this.racha = 0;
  }

  baja(tipo: TipoEnemigo): void {
    if (this.resultado) return;
    this.racha++;
    this.sinBajas = 0;
    this.bajas++;
    // El multiplicador cuenta la racha incluida esta baja.
    this.puntuacion += Math.round(PUNTOS_BAJA[tipo] * this.multiplicador);
    this.dar(CREDITOS_BAJA[tipo]);
  }

  oleadaSuperada(): void {
    if (this.resultado) return;
    this.puntuacion += PUNTOS_OLEADA;
    this.dar(CREDITOS_OLEADA);
  }

  objetivoCumplido(): void {
    if (this.resultado) return;
    this.dar(CREDITOS_OBJETIVO);
  }

  /** Gasta créditos en una terminal. Devuelve false (sin cambios) si no alcanzan. */
  gastar(cantidad: number): boolean {
    if (cantidad < 0 || cantidad > this.creditos) return false;
    if (cantidad > 0) this.dar(-cantidad);
    return true;
  }

  /** Cierra la partida. Solo escribe la mejor marca si se supera. Se puede llamar varias veces. */
  finalizar(): Resultado {
    if (this.resultado) return this.resultado;
    const previa = this.almacen.leer();
    const nuevaMarca = this.puntuacion > (previa ?? 0);
    if (nuevaMarca) this.almacen.escribir(this.puntuacion);
    this.resultado = {
      puntuacion: this.puntuacion,
      tiempo: this.tiempo,
      mejor: nuevaMarca ? this.puntuacion : previa ?? 0,
      nuevaMarca,
    };
    return this.resultado;
  }

  private dar(cantidad: number): void {
    this.creditos += cantidad;
    this.cola?.emitir({ tipo: 'creditos', cantidad, total: this.creditos });
  }
}
