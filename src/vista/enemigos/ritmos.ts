// Curvas de tiempo de las animaciones de ataque (escupidor y coloso). Lógica pura (sin three).

const clamp = (x: number, a: number, b: number) => (x < a ? a : x > b ? b : x);
export const suave = (x: number): number => { const k = clamp(x, 0, 1); return k * k * (3 - 2 * k); };

/**
 * Retroceso del cañón (0 = en su sitio, 1 = atrás del todo) `tr` s después del disparo: va atrás en
 * `ida` s (rápido, sin suavizar el arranque) y vuelve en `vuelta` s.
 */
export function retroceso(tr: number, ida: number, vuelta: number): number {
  if (!(tr >= 0) || tr >= ida + vuelta) return 0;
  if (tr < ida) return Math.sqrt(tr / ida);
  return 1 - suave((tr - ida) / vuelta);
}

/** Pulso del depósito mientras carga el disparo (`carga` 0-1): cada vez más rápido y fuerte. */
export function pulsoDeposito(carga: number, t: number): number {
  if (carga <= 0) return 0;
  const f = 2.5 + 9 * carga;
  return carga * (0.55 + 0.45 * Math.sin(t * Math.PI * 2 * f));
}

/**
 * Golpe de maza del coloso. `carga` (0-1) es la de la simulación durante la anticipación; `tg` los
 * segundos desde el golpe (el evento `ataque_golpe`, que llega al acabar la carga), o negativo.
 * Devuelve cuánto está levantada la maza (0 = reposo, 1 = arriba del todo), cuánto ha bajado hacia el
 * suelo (0-1, 1 = la maza toca el suelo) y la agachada del cuerpo (0-1).
 */
export interface FaseGolpe {
  arriba: number;
  abajo: number;
  agachado: number;
  /** Temblor de la tensión antes de soltar (0-1). */
  tension: number;
}

/** Duraciones del golpe tras la carga, s: bajada, maza en el suelo y vuelta. */
export const GOLPE = { bajada: 0.11, suelo: 0.45, vuelta: 0.7 } as const;
export const DURACION_GOLPE_COLOSO = GOLPE.bajada + GOLPE.suelo + GOLPE.vuelta;

export function faseGolpe(carga: number, tg: number): FaseGolpe {
  if (tg >= 0 && tg < DURACION_GOLPE_COLOSO) {
    if (tg < GOLPE.bajada) {
      // cae de golpe (acelerando): de arriba al suelo
      const k = (tg / GOLPE.bajada) ** 2;
      return { arriba: 1 - k, abajo: k, agachado: k, tension: 0 };
    }
    if (tg < GOLPE.bajada + GOLPE.suelo) return { arriba: 0, abajo: 1, agachado: 1, tension: 0 };
    const k = suave((tg - GOLPE.bajada - GOLPE.suelo) / GOLPE.vuelta);
    return { arriba: 0, abajo: 1 - k, agachado: 1 - k, tension: 0 };
  }
  if (carga <= 0) return { arriba: 0, abajo: 0, agachado: 0, tension: 0 };
  // anticipación larga: sube despacio los primeros dos tercios y aguanta temblando arriba
  const sube = suave(carga / 0.7);
  return { arriba: sube, abajo: 0, agachado: 0.25 * sube, tension: clamp((carga - 0.6) / 0.4, 0, 1) };
}
