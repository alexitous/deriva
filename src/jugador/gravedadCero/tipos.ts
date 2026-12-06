// Estado, entrada e interfaces del movimiento en gravedad cero.
import type { ImpactoNivel } from '../../sim/armas/rayos';
import type { Vec3 } from './vec';

/** Mitad de la altura del jugador (1,8 m): el centro del cuerpo está a 0,9 m de los pies. */
export const MEDIA_ALTURA = 0.9;
/** Ojos a 1,65 m de los pies → 0,75 m por encima del centro. */
export const OJOS_SOBRE_CENTRO = 1.65 - MEDIA_ALTURA;
export const RADIO_CUERPO = 0.35;
export const LIMITE_PITCH = (89 * Math.PI) / 180;
/** "Arriba" de la estación: el horizonte al que vuelve el traje cuando flota. */
export const ARRIBA_ESTACION: Readonly<Vec3> = [0, 1, 0];

/**
 * Consulta de rayos contra el entorno (la implementará la física en H4; en los tests, cajas).
 * `dir` es unitario. Devuelve el primer impacto a menos de `max` o null.
 */
export interface Rayos {
  lanzar(origen: Vec3, dir: Vec3, max: number): ImpactoNivel | null;
}

/** Controles de un paso en gravedad cero. Lo rellenará la entrada en H4.2. */
export interface EntradaGravedadCero {
  /** Propulsores (flotando) o andar (anclado). x +1 derecha, y +1 subir, z +1 adelante. -1..1. */
  mover: { x: number; y: number; z: number };
  /** Giro de la mira en este paso (radianes). yaw + gira a la izquierda; pitch + mira arriba. */
  mirar: { yaw: number; pitch: number };
  /** Pulsación (una vez): saltar / despegarse. */
  saltar: boolean;
  /** Pulsación (una vez): alternar botas magnéticas. */
  botas: boolean;
}

export const entradaVacia = (): EntradaGravedadCero => ({
  mover: { x: 0, y: 0, z: 0 }, mirar: { yaw: 0, pitch: 0 }, saltar: false, botas: false,
});

export type EstadoBotas = 'apagadas' | 'buscando' | 'atrayendo' | 'ancladas';

/** Superficie elegida por las botas: un punto suyo y su normal (hacia el jugador). */
export interface Superficie {
  punto: Vec3;
  normal: Vec3;
}

/** Transición suave de la orientación (giro del "arriba" del jugador). */
export interface Giro {
  desde: Vec3;
  hasta: Vec3;
  eje: Vec3;
  ang: number;
  t: number;
  duracion: number;
}

export interface EstadoGravedadCero {
  /** Centro del cuerpo (los pies están a MEDIA_ALTURA según -arriba). */
  centro: Vec3;
  /** Velocidad (m/s). Anclado: velocidad de andar, tangente a la superficie. */
  vel: Vec3;
  /** "Arriba" actual del jugador (unitario, suavizado durante los giros). */
  arriba: Vec3;
  /** Rumbo: adelante horizontal respecto a `arriba` (unitario, perpendicular a él). */
  frente: Vec3;
  /** Inclinación de la mira respecto al rumbo (radianes). */
  pitch: number;
  giro: Giro | null;
  botas: EstadoBotas;
  /** Superficie a la que atraen o en la que están ancladas las botas. */
  superficie: Superficie | null;
  /** Estabilización automática 0..1 (0 = inercia pura). */
  estabilizacion: number;
  /**
   * Desfase de la cámara respecto al centro real: cuando el cuerpo salta de golpe (cambio de
   * cara en una arista) la cámara se queda donde estaba y este desfase decae a cero.
   */
  desfaseVista: Vec3;
}

export type EventoGravedadCero =
  | { tipo: 'choque'; velocidad: number; normal: Vec3 }
  | { tipo: 'atraccion'; superficie: Superficie }
  | { tipo: 'anclaje'; normal: Vec3 }
  | { tipo: 'cambio_cara'; normal: Vec3 }
  | { tipo: 'despegue'; normal: Vec3 }
  | { tipo: 'botas'; activas: boolean };

export interface ResultadoPaso {
  /** Intensidad de los propulsores usada en este paso (0..1), para el oxígeno y el sonido. */
  empuje: number;
  eventos: EventoGravedadCero[];
}
