// Curvas de las animaciones por código del arma: recarga en tres tiempos y cambio de arma.
// Lógica pura (sin three): devuelve desplazamientos que `arma.ts` aplica a los nodos.

import { limitar } from './muelle';

/** Pose del arma entera respecto a su sitio, en ejes de la cámara (x derecha, y arriba, z atrás). */
export interface PoseArma {
  x: number;
  y: number;
  z: number;
  /** Giro alrededor de x (positivo = boca arriba), de y (positivo = boca a la izquierda) y de z (alabeo). */
  rx: number;
  ry: number;
  rz: number;
}

export interface PoseRecarga extends PoseArma {
  /** Distancia del cargador a su sitio a lo largo de `extraccion`, m. */
  cargador: number;
  /** El cargador se ve (false mientras cae fuera de cuadro y sale el nuevo). */
  cargadorVisible: boolean;
  /** Fracción del recorrido de la palanca (0 delante, 1 atrás del todo). */
  palanca: number;
}

export const POSE_CERO: Readonly<PoseArma> = { x: 0, y: 0, z: 0, rx: 0, ry: 0, rz: 0 };

/** Fracciones de la recarga en las que ocurre cada cosa (también para disparar sacudidas). */
export const TIEMPOS_RECARGA = {
  /** Fin de inclinar el arma. */
  inclinada: 0.15,
  /** El cargador sale del pozo (recorrido completo). */
  fuera: 0.34,
  /** El viejo cae fuera de cuadro y desaparece. */
  soltado: 0.42,
  /** El nuevo llega a la boca del pozo. */
  presentado: 0.56,
  /** Golpe: cargador dentro. */
  dentro: 0.66,
  /** Palanca atrás del todo. */
  palancaAtras: 0.78,
  /** Golpe de palanca (vuelve delante). */
  palancaDelante: 0.82,
  /** Empieza a enderezarse. */
  enderezar: 0.86,
} as const;

const suave = (t: number) => {
  t = limitar(t, 0, 1);
  return t * t * (3 - 2 * t);
};
const entrar = (t: number) => {
  t = limitar(t, 0, 1);
  return t * t;
};
const salir = (t: number) => {
  t = limitar(t, 0, 1);
  return 1 - (1 - t) * (1 - t);
};
/** Fracción de [a, b] recorrida en p. */
const tramo = (p: number, a: number, b: number) => limitar((p - a) / (b - a), 0, 1);

/**
 * Recarga en tres tiempos (inclinar y sacar, meter el nuevo, golpe de palanca) para un progreso
 * `p` de 0 a 1. `recorrido` es el recorrido del cargador en `fusil.json`.
 */
export function poseRecarga(p: number, recorrido: number): PoseRecarga {
  const T = TIEMPOS_RECARGA;
  p = limitar(p, 0, 1);
  // Inclinación: entra al principio, sale al final; mientras, un leve vaivén con los golpes.
  const inc = suave(tramo(p, 0, T.inclinada)) * (1 - suave(tramo(p, T.enderezar, 1)));
  // El arma se cantea con la parte de arriba hacia fuera (a la derecha) y la boca algo alta, para
  // enseñar el pozo del cargador sin tapar el centro de la pantalla.
  let x = -0.05 * inc, y = 0.05 * inc, z = 0.01 * inc;
  let rx = 0.22 * inc, ry = 0.22 * inc, rz = -0.5 * inc;

  // Cargador: sale (rápido al final), cae fuera de cuadro, sube el nuevo, entra con un golpe seco.
  let cargador = 0, cargadorVisible = true;
  if (p < T.inclinada) cargador = 0;
  else if (p < T.fuera) cargador = recorrido * entrar(tramo(p, T.inclinada, T.fuera));
  else if (p < T.soltado) cargador = recorrido + 0.5 * entrar(tramo(p, T.fuera, T.soltado));
  else if (p < T.presentado) {
    cargador = 0.32 - (0.32 - recorrido * 0.35) * salir(tramo(p, T.soltado, T.presentado));
    cargadorVisible = p > T.soltado + 0.02;
  } else if (p < T.dentro) cargador = recorrido * 0.35 * (1 - entrar(tramo(p, T.presentado, T.dentro)));
  else cargador = 0;
  if (p >= T.soltado - 0.005 && p <= T.soltado + 0.02) cargadorVisible = false;

  // La mano empuja el cargador: el arma acompaña hacia arriba justo al meterlo.
  const empuje = tramo(p, T.presentado, T.dentro);
  y += 0.012 * Math.sin(Math.PI * empuje) * inc;

  // Palanca: atrás con calma, adelante de golpe.
  let palanca = 0;
  if (p >= T.dentro && p < T.palancaAtras) palanca = suave(tramo(p, T.dentro + 0.03, T.palancaAtras));
  else if (p >= T.palancaAtras && p < T.palancaDelante) palanca = 1 - entrar(tramo(p, T.palancaAtras, T.palancaDelante));
  // Al tirar de la palanca el arma gira un poco hacia el jugador.
  const tirar = palanca * inc;
  ry += 0.05 * tirar;
  rz -= 0.06 * tirar;
  x -= 0.008 * tirar;

  return { x, y, z, rx, ry, rz, cargador, cargadorVisible, palanca };
}

/** Cambio de arma: baja durante la primera mitad y sube durante la segunda (`p` de 0 a 1). */
export function poseCambio(p: number): PoseArma {
  p = limitar(p, 0, 1);
  const k = p < 0.5 ? suave(p / 0.5) : 1 - suave((p - 0.5) / 0.5);
  return { x: 0.02 * k, y: -0.22 * k, z: 0.05 * k, rx: -0.7 * k, ry: -0.15 * k, rz: 0.25 * k };
}

/** Suma `b·f` a `a` (en el sitio). */
export function sumarPose<T extends PoseArma>(a: T, b: PoseArma, f = 1): T {
  a.x += b.x * f;
  a.y += b.y * f;
  a.z += b.z * f;
  a.rx += b.rx * f;
  a.ry += b.ry * f;
  a.rz += b.rz * f;
  return a;
}
