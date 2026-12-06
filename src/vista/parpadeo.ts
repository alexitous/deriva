// Patrones de luz en función del tiempo (puros y deterministas: mismo t → mismo valor).

/** Ruido de valor en [0, 1) para un entero y una semilla. */
export function hash(n: number, semilla: number): number {
  let h = Math.imul(n ^ Math.imul(semilla, 0x9e3779b1), 0x85ebca6b);
  h ^= h >>> 13;
  h = Math.imul(h, 0xc2b2ae35);
  h ^= h >>> 16;
  return (h >>> 0) / 4294967296;
}

/**
 * Luminaria averiada: casi siempre encendida, con rachas de parpadeo cada pocos segundos
 * (apagones cortos, tartamudeo de cebador) y algún apagón largo. Devuelve un factor de 0 a 1.
 */
export function factorAveriada(t: number, semilla = 7): number {
  const ciclo = 4.5; // segundos por ciclo
  const c = Math.floor(t / ciclo);
  const u = t - c * ciclo;
  const inicio = 0.5 + hash(c, semilla) * 2.5; // cuándo empieza la racha dentro del ciclo
  const largo = 0.25 + hash(c, semilla + 1) * 0.9;
  if (u < inicio || u > inicio + largo) return 1;
  // dentro de la racha: tramos de 40 ms encendido/apagado al azar, con algún nivel intermedio
  const tramo = Math.floor((u - inicio) / 0.04);
  const r = hash(tramo + c * 97, semilla + 2);
  if (hash(c, semilla + 3) < 0.2) return 0.04; // apagón entero en uno de cada cinco ciclos
  return r < 0.45 ? 0.03 : r < 0.6 ? 0.35 : 1;
}

/** Baliza de emergencia: ángulo de giro (rad) y pulso del piloto (0-1). */
export function baliza(t: number): { angulo: number; pulso: number } {
  const vueltasPorSegundo = 0.55;
  const angulo = t * vueltasPorSegundo * Math.PI * 2;
  const pulso = 0.55 + 0.45 * Math.max(0, Math.cos(angulo)) ** 3;
  return { angulo, pulso };
}
