// Tabla de economía del vertical slice (docs/PROYECTO.md, secciones 4.1, 4.4 y 4.6).
// Valores provisionales. Créditos de una partida completa: ≈3.870 (bajas 3.170 + 10 oleadas
// × 50 + 2 objetivos × 100); una partida media (cae hacia
// la oleada 6-7, ≈450 s) junta ≈2.000-2.100; el catálogo (cada artículo una vez) suma ≈6.200.
// Tiempos en segundos, distancias en metros.

import type { ArmaId } from './armas';

export type MejoraId = 'dano' | 'cargador' | 'cadencia';
export const MEJORAS_IDS: readonly MejoraId[] = ['dano', 'cargador', 'cadencia'];
export const NIVEL_MAX_MEJORA = 3;

/** Multiplicador acumulado por nivel (índice 0 = nivel 0, sin mejora). */
export const MULT_MEJORA: Readonly<Record<MejoraId, readonly number[]>> = {
  dano: [1, 1.15, 1.3, 1.5],
  cargador: [1, 1.25, 1.5, 2],
  cadencia: [1, 1.1, 1.2, 1.35],
};

export type ArticuloId =
  | 'municion' | 'botiquin'
  | 'dano_1' | 'dano_2' | 'dano_3'
  | 'cargador_1' | 'cargador_2' | 'cargador_3'
  | 'cadencia_1' | 'cadencia_2' | 'cadencia_3'
  | 'oxigeno' | 'fusil' | 'escopeta' | 'torreta';

export type TipoArticulo = 'municion' | 'botiquin' | 'mejora' | 'oxigeno' | 'arma' | 'torreta';

export interface DatosArticulo {
  id: ArticuloId;
  nombre: string;
  precio: number;
  tipo: TipoArticulo;
  /** Se puede comprar varias veces (munición, botiquín, torreta). */
  repetible: boolean;
  mejora?: MejoraId;
  nivel?: number;
  arma?: ArmaId;
}

const mejora = (m: MejoraId, nombre: string, precios: readonly number[]): DatosArticulo[] =>
  precios.map((precio, i) => ({
    id: `${m}_${i + 1}` as ArticuloId,
    nombre: `${nombre} ${'I'.repeat(i + 1)}`,
    precio, tipo: 'mejora', repetible: false, mejora: m, nivel: i + 1,
  }));

export const CATALOGO: readonly DatosArticulo[] = [
  // Un cargador del fusil por 90 CR (2 CR por bala): ajustado con el bot de `juego/bot.ts` (H2.7).
  { id: 'municion', nombre: 'Munición', precio: 90, tipo: 'municion', repetible: true },
  { id: 'botiquin', nombre: 'Botiquín', precio: 90, tipo: 'botiquin', repetible: true },
  ...mejora('dano', 'Daño', [180, 360, 600]),
  ...mejora('cargador', 'Cargador', [120, 240, 420]),
  ...mejora('cadencia', 'Cadencia', [180, 360, 600]),
  { id: 'oxigeno', nombre: 'Tanque de oxígeno ampliado', precio: 300, tipo: 'oxigeno', repetible: false },
  { id: 'fusil', nombre: 'Fusil de pulsos', precio: 450, tipo: 'arma', repetible: false, arma: 'fusil' },
  { id: 'escopeta', nombre: 'Escopeta de remaches', precio: 420, tipo: 'arma', repetible: false, arma: 'escopeta' },
  { id: 'torreta', nombre: 'Torreta automática', precio: 520, tipo: 'torreta', repetible: true },
];

export const ARTICULOS: Readonly<Record<ArticuloId, DatosArticulo>> =
  Object.fromEntries(CATALOGO.map((a) => [a.id, a])) as Record<ArticuloId, DatosArticulo>;

/** Distancia máxima a una terminal para poder comprar. */
export const DIST_TERMINAL = 2;
/** Munición que da un paquete de la terminal, por arma (solo a las que se llevan y no son infinitas). */
export const MUNICION_COMPRA: Readonly<Partial<Record<ArmaId, number>>> = { fusil: 45, escopeta: 12 };
/** Vida que cura un botiquín. */
export const VIDA_BOTIQUIN = 50;
/** Multiplicador del tiempo de oxígeno con el tanque ampliado. */
export const MULT_OXIGENO = 1.5;
/** Torretas que se pueden comprar como máximo en una partida. */
export const TORRETAS_MAX = 3;

// Recogidas (soltadas por los drones).
export const RECOGIDAS = {
  /** Probabilidad base de soltar algo al morir un dron. */
  probBase: 0.12,
  /** Probabilidad si el jugador va escaso (≤ `umbralEscaso` de reserva o de vida). */
  probEscaso: 0.4,
  umbralEscaso: 0.3,
  /** Cuando suelta, probabilidad de que sea vida (si no, munición) — sube si falta vida. */
  proporcionVida: 0.3,
  proporcionVidaEscaso: 0.7,
  /** Fracción de la reserva máxima que da una recogida de munición (27 balas de fusil). */
  fraccionMunicion: 0.1,
  vida: 25,
  /** Segundos hasta que caduca. */
  caducidad: 30,
  /** Distancia a la que se recoge. */
  radioRecogida: 1.2,
  /** Tamaño del fondo fijo de recogidas simultáneas. */
  fondo: 16,
} as const;

export const TORRETA = {
  alcance: 18,
  /** Disparos por segundo. */
  cadencia: 3,
  dano: 8,
  municion: 60,
  /** Altura del cañón sobre el punto de colocación. */
  alturaCanon: 0.6,
  /** Como mucho este número de torretas activas a la vez. */
  maxActivas: 3,
} as const;

export const GRANADA = {
  enfriamiento: 12,
  /** Velocidad inicial (m/s) relativa a la mira. */
  velocidad: 13,
  /** Gravedad (m/s²) en interior; en gravedad cero se pasa 0. */
  gravedad: 9.8,
  /** Segundos desde el lanzamiento hasta explotar. */
  mecha: 1.5,
  /** Fracción de velocidad normal que se conserva en el rebote, y de la tangencial. */
  rebote: 0.45,
  friccion: 0.7,
  radio: 5,
  dano: 110,
  /** Daño mínimo (fracción) en el borde del radio. */
  minimoBorde: 0,
  /** Fracción del daño que recibe el jugador. */
  factorJugador: 0.5,
} as const;
