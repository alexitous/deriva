// Tabla de armas del vertical slice (docs/PROYECTO.md, sección 4.4).
// Valores provisionales: se ajustarán al probar. Ángulos en radianes, tiempos en segundos,
// distancias en metros.

export type ArmaId = 'pistola' | 'fusil' | 'escopeta';

export interface DatosArma {
  id: ArmaId;
  nombre: string;
  /** Daño por proyectil (cada perdigón de la escopeta hace este daño). */
  dano: number;
  /** Disparos por segundo. */
  cadencia: number;
  /** true: mantener el gatillo dispara sin parar; false: un disparo por pulsación. */
  automatica: boolean;
  cargador: number;
  /** Munición de reserva inicial (fuera del cargador). Se ignora si `reservaInfinita`. */
  reserva: number;
  reservaMax: number;
  reservaInfinita: boolean;
  tiempoRecarga: number;
  /** Tiempo hasta poder disparar tras sacar el arma. */
  tiempoCambio: number;
  /** Semiángulo del cono de dispersión. */
  dispersion: {
    quieto: number;
    andando: number;
    /** Dispersión extra máxima al sostener el fuego. */
    sostenida: number;
    /** Disparos seguidos para llegar al máximo de `sostenida`. */
    disparosParaMaximo: number;
    /** Segundos que tarda en recuperarse del todo la dispersión sostenida. */
    recuperacion: number;
  };
  perdigones: number;
  /** Distancia máxima del rayo. */
  alcance: number;
  /** Caída de daño: factor 1 hasta `inicio`, baja linealmente hasta `minimo` en `fin`. */
  caida: { inicio: number; fin: number; minimo: number };
  /** Retroceso visual para la vista: patada (m hacia atrás del arma) y subida de mira (rad). */
  retrocesoVisual: { patada: number; subida: number };
  /** Cambio de velocidad (m/s) que recibe el jugador hacia atrás en gravedad cero. */
  empuje: number;
}

const GRADO = Math.PI / 180;

export const ARMAS: Readonly<Record<ArmaId, DatosArma>> = {
  pistola: {
    id: 'pistola',
    nombre: 'Pistola de servicio',
    dano: 24,
    cadencia: 4,
    automatica: false,
    cargador: 12,
    reserva: 0,
    reservaMax: 0,
    reservaInfinita: true,
    tiempoRecarga: 1.8,
    tiempoCambio: 0.35,
    dispersion: {
      quieto: 0.1 * GRADO,
      andando: 0.8 * GRADO,
      sostenida: 1.5 * GRADO,
      disparosParaMaximo: 4,
      recuperacion: 0.4,
    },
    perdigones: 1,
    alcance: 80,
    caida: { inicio: 25, fin: 80, minimo: 0.6 },
    retrocesoVisual: { patada: 0.05, subida: 1.2 * GRADO },
    empuje: 0.15,
  },
  fusil: {
    id: 'fusil',
    // M74-A «Cerbero»: el arma principal. Cargador de 45 y tres cargadores de reserva al empezar.
    nombre: 'Fusil de fusión M74-A «Cerbero»',
    dano: 14,
    cadencia: 10,
    automatica: true,
    cargador: 45,
    reserva: 135,
    reservaMax: 270,
    reservaInfinita: false,
    tiempoRecarga: 2.1,
    tiempoCambio: 0.5,
    dispersion: {
      quieto: 0.3 * GRADO,
      andando: 1.2 * GRADO,
      sostenida: 3.5 * GRADO,
      disparosParaMaximo: 15,
      recuperacion: 0.5,
    },
    perdigones: 1,
    alcance: 100,
    caida: { inicio: 30, fin: 100, minimo: 0.5 },
    retrocesoVisual: { patada: 0.03, subida: 0.7 * GRADO },
    empuje: 0.25,
  },
  escopeta: {
    id: 'escopeta',
    nombre: 'Escopeta de remaches',
    dano: 11,
    cadencia: 1.2,
    automatica: false,
    cargador: 6,
    reserva: 18,
    reservaMax: 36,
    reservaInfinita: false,
    tiempoRecarga: 2.8,
    tiempoCambio: 0.6,
    dispersion: {
      quieto: 4.5 * GRADO,
      andando: 5.5 * GRADO,
      sostenida: 1.5 * GRADO,
      disparosParaMaximo: 3,
      recuperacion: 0.8,
    },
    perdigones: 8,
    alcance: 25,
    caida: { inicio: 5, fin: 20, minimo: 0.15 },
    retrocesoVisual: { patada: 0.2, subida: 6 * GRADO },
    empuje: 6,
  },
};

export const ARMAS_ORDEN: readonly ArmaId[] = ['pistola', 'fusil', 'escopeta'];
