// Señales de combate que no dependen del DOM: posición de la flecha del borde de la pantalla.

/** Flecha en el borde: centro en píxeles CSS y giro (rad, 0 = apunta hacia arriba, positivo en sentido horario). */
export interface Flecha {
  x: number;
  y: number;
  angulo: number;
}

/** Drones restantes en la oleada (vivos + por llegar) a partir de los cuales se muestra la flecha. */
export const FLECHA_QUEDAN = 3;

/**
 * Flecha hacia un punto que está fuera de cuadro. `cam`: el punto en coordenadas de la cámara
 * (x derecha, y arriba, z hacia atrás: delante es z < 0). `fx`, `fy`: píxeles por unidad de tangente
 * en horizontal y vertical. `margenVertical`: arriba y abajo quedan la oleada y vida/munición. Devuelve null si el punto se ve (delante y dentro del cuadro con `margen`).
 */
export function flechaBorde(
  cam: readonly [number, number, number], fx: number, fy: number, ancho: number, alto: number, margen = 28, margenVertical = margen,
): Flecha | null {
  const [x, y, z] = cam;
  const cx = ancho / 2, cy = alto / 2;
  if (z < 0) {
    const px = (x / -z) * fx, py = (-y / -z) * fy;
    if (Math.abs(px) <= cx && Math.abs(py) <= cy) return null;
  }
  // Dirección en pantalla (y hacia abajo). Justo detrás: hacia abajo.
  let sx = x * fx, sy = -y * fy;
  const l = Math.hypot(sx, sy);
  if (l < 1e-6) { sx = 0; sy = 1; } else { sx /= l; sy /= l; }
  const mx = Math.max(1, cx - margen), my = Math.max(1, cy - margenVertical);
  const t = Math.min(Math.abs(sx) > 1e-9 ? mx / Math.abs(sx) : Infinity, Math.abs(sy) > 1e-9 ? my / Math.abs(sy) : Infinity);
  return { x: cx + sx * t, y: cy + sy * t, angulo: Math.atan2(sx, -sy) };
}
