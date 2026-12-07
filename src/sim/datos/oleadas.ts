// Tabla de oleadas del vertical slice (docs/PROYECTO.md, secciones 4.1, 4.5 y 4.6).
// Valores provisionales: se equilibrarán con `simularPartida`. Tiempos en segundos.

import { ENEMIGOS, type TipoEnemigo } from './enemigos';

export type { TipoEnemigo };

export interface DatosOleada {
  /** Enemigos de cada tipo que aparecen en la oleada. */
  composicion: Record<TipoEnemigo, number>;
  /** Segundos medios entre apariciones (varía ±20 % con el azar). */
  intervalo: number;
  /** Máximo de enemigos vivos a la vez (nunca más de `MAX_VIVOS`). */
  maxSimultaneo: number;
  /** La oleada trae un coloso como jefe (debe haber al menos uno en la composición). */
  jefe: boolean;
  /** Hay que cumplir un objetivo en el exterior para darla por superada. */
  objetivoExterior: boolean;
  /** Pausa tras la oleada (20-30 s). */
  pausa: number;
}

/** Tope absoluto de enemigos vivos a la vez (presupuesto móvil). */
export const MAX_VIVOS = 15;

/** Segundos entre empezar la partida y la primera oleada. */
export const PREPARACION = 10;

const o = (
  reptador: number, escupidor: number, coloso: number,
  intervalo: number, maxSimultaneo: number, pausa: number,
  extra: { jefe?: boolean; objetivoExterior?: boolean } = {},
): DatosOleada => ({
  composicion: { reptador, escupidor, coloso },
  intervalo, maxSimultaneo, pausa,
  jefe: extra.jefe ?? false,
  objetivoExterior: extra.objetivoExterior ?? false,
});

export const OLEADAS: readonly DatosOleada[] = [
  o(8, 0, 0, 3.0, 6, 20),
  o(12, 0, 0, 2.8, 7, 20),
  o(10, 3, 0, 2.6, 8, 22),
  o(14, 4, 0, 2.5, 9, 24, { objetivoExterior: true }),
  o(12, 5, 1, 2.4, 10, 26, { jefe: true }),
  o(18, 6, 0, 2.2, 11, 26),
  o(16, 8, 0, 2.1, 12, 28, { objetivoExterior: true }),
  o(20, 10, 0, 2.0, 13, 28),
  o(22, 12, 0, 1.9, 14, 30),
  o(20, 12, 2, 1.8, 15, 30, { jefe: true }),
];

// Puntuación y créditos (sección 4.6).
/** Créditos por baja: una sola fuente, la tabla de enemigos. */
export const CREDITOS_BAJA: Readonly<Record<TipoEnemigo, number>> = {
  reptador: ENEMIGOS.reptador.creditos,
  escupidor: ENEMIGOS.escupidor.creditos,
  coloso: ENEMIGOS.coloso.creditos,
};
export const PUNTOS_BAJA: Record<TipoEnemigo, number> = { reptador: 100, escupidor: 200, coloso: 1500 };
export const CREDITOS_OLEADA = 50;
export const CREDITOS_OBJETIVO = 100;
export const PUNTOS_OLEADA = 500;
/** Segundos sin bajas tras los que se pierde la racha. */
export const VENTANA_RACHA = 4;
/** Bajas seguidas por cada escalón de multiplicador (+0,5 cada uno). */
export const RACHA_ESCALON = 5;
export const MULTIPLICADOR_MAX = 4;

// Aparición.
/** Distancia mínima (m) entre un punto de aparición y el jugador. */
export const DIST_MIN_APARICION = 18;
/** Un punto dentro del cono de visión (semiángulo, rad) y más cerca de esta distancia se descarta. */
export const CONO_VISTA = 0.6;
export const DIST_VISTA = 35;
/**
 * Nivel pequeño (ningún punto a `DIST_MIN_APARICION`): vale un punto a esta distancia o más que esté
 * fuera del campo visual (semiángulo `CONO_VISTA_CERCA`, algo más que la mitad de los 90° de la
 * cámara), o el más lejano de todos si también está a esta distancia (el fondo del pasillo).
 */
export const DIST_MIN_CERCA = 6;
export const CONO_VISTA_CERCA = 0.95;
