// Niveles de calidad y control adaptativo. Lógica pura (sin three ni DOM) para poder probarla.

export type NivelCalidad = 'alto' | 'medio' | 'bajo';

export interface AjustesCalidad {
  /** Fracción de `min(devicePixelRatio, 2)` a la que se dibuja. */
  escala: number;
  /** Muestras de antialiasing del búfer de escena (0 = sin MSAA). */
  msaa: number;
  /** Posprocesado propio (búfer lineal + pasada final). Sin él, three hace el tone mapping directo. */
  post: boolean;
  bloom: boolean;
  /** Grano y aberración cromática (la viñeta va siempre que haya posprocesado). */
  efectos: boolean;
  /** Sombras de la linterna. */
  sombras: boolean;
  /** Polvo en suspensión y conos de luz. */
  atmosfera: boolean;
}

/**
 * Escalones en el orden fijo en que se degrada: primero la resolución, luego bloom y
 * efectos, y al final la luz dinámica con sombras.
 */
export const ESCALONES: readonly AjustesCalidad[] = [
  { escala: 1.0, msaa: 4, post: true, bloom: true, efectos: true, sombras: true, atmosfera: true }, // alto
  { escala: 0.85, msaa: 4, post: true, bloom: true, efectos: true, sombras: true, atmosfera: true },
  { escala: 0.7, msaa: 0, post: true, bloom: true, efectos: true, sombras: true, atmosfera: true },
  { escala: 0.7, msaa: 0, post: true, bloom: false, efectos: false, sombras: true, atmosfera: true }, // medio
  { escala: 0.7, msaa: 0, post: false, bloom: false, efectos: false, sombras: true, atmosfera: true },
  { escala: 0.6, msaa: 0, post: false, bloom: false, efectos: false, sombras: false, atmosfera: false }, // bajo
];

export const INDICE_NIVEL: Record<NivelCalidad, number> = { alto: 0, medio: 3, bajo: 5 };

export function nivelDeIndice(i: number): NivelCalidad {
  if (i >= INDICE_NIVEL.bajo) return 'bajo';
  if (i >= INDICE_NIVEL.medio) return 'medio';
  return 'alto';
}

export function leerNivel(texto: string | null | undefined): NivelCalidad | null {
  return texto === 'alto' || texto === 'medio' || texto === 'bajo' ? texto : null;
}

export interface OpcionesControl {
  /** Por debajo de estos fps (media de una ventana) la ventana cuenta como mala. */
  fpsMinimo: number;
  /** Segundos de cada ventana de medida. */
  ventana: number;
  /** Ventanas malas seguidas para bajar un escalón. */
  ventanasMalas: number;
  /** Segundos que se ignoran tras un cambio (recompilación, picos de carga). */
  espera: number;
}

const POR_DEFECTO: OpcionesControl = { fpsMinimo: 50, ventana: 2, ventanasMalas: 2, espera: 3 };

/** Baja de escalón cuando los fps se mantienen bajos. Nunca sube solo. */
export class ControlCalidad {
  indice: number;
  private readonly op: OpcionesControl;
  private t = 0;
  private cuadros = 0;
  private malas = 0;
  private esperaRestante: number;

  constructor(nivel: NivelCalidad = 'alto', op: Partial<OpcionesControl> = {}) {
    this.op = { ...POR_DEFECTO, ...op };
    this.indice = INDICE_NIVEL[nivel];
    this.esperaRestante = this.op.espera;
  }

  get ajustes(): AjustesCalidad {
    return ESCALONES[this.indice];
  }

  get nivel(): NivelCalidad {
    return nivelDeIndice(this.indice);
  }

  fijar(nivel: NivelCalidad): void {
    this.indice = INDICE_NIVEL[nivel];
    this.reiniciarMedida();
  }

  /** Registra un fotograma de `dt` segundos. Devuelve true si ha cambiado el escalón. */
  cuadro(dt: number): boolean {
    if (!(dt > 0) || dt > 0.25) return false; // pestaña oculta o pausa: no cuenta
    if (this.esperaRestante > 0) {
      this.esperaRestante -= dt;
      return false;
    }
    this.t += dt;
    this.cuadros++;
    if (this.t < this.op.ventana) return false;
    const fps = this.cuadros / this.t;
    this.t = 0;
    this.cuadros = 0;
    this.malas = fps < this.op.fpsMinimo ? this.malas + 1 : 0;
    if (this.malas < this.op.ventanasMalas || this.indice >= ESCALONES.length - 1) return false;
    this.indice++;
    this.reiniciarMedida();
    return true;
  }

  private reiniciarMedida(): void {
    this.t = 0;
    this.cuadros = 0;
    this.malas = 0;
    this.esperaRestante = this.op.espera;
  }
}
