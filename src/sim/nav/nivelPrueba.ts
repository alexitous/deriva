// Niveles sintéticos para los tests de navegación y enemigos (no se usan en el juego).

import type { CajaColision, Vec3 } from '../../nivel/tipos';
import type { NivelNav } from './rejilla';

const caja = (x1: number, y1: number, z1: number, x2: number, y2: number, z2: number): CajaColision => ({
  min: [x1, y1, z1] as Vec3,
  max: [x2, y2, z2] as Vec3,
});

/**
 * 20 × 20 m. Sala al sur (z de 0 a 10) con una columna en x 2..3, z 3..4.
 * Pared en z = 0 con una puerta en x -1..1 que da a un pasillo de 2 m hacia el norte.
 * Hueco en el suelo de la sala en x 6..8, z 6..8.
 */
export function nivelSalaPasillo(): NivelNav {
  const H = 3;
  return {
    limites: { min: [-10, 0, -10], max: [10, H, 10] },
    colisiones: [
      // Suelo con un agujero en x 6..8, z 6..8.
      caja(-10, -0.5, -10, 10, 0, 6),
      caja(-10, -0.5, 6, 6, 0, 10),
      caja(8, -0.5, 6, 10, 0, 10),
      caja(6, -0.5, 8, 8, 0, 10),
      // Techo.
      caja(-10, H, -10, 10, H + 0.5, 10),
      // Muros exteriores.
      caja(-10, 0, 9.8, 10, H, 10),
      caja(-10, 0, -10, 10, H, -9.8),
      caja(-10, 0, -10, -9.8, H, 10),
      caja(9.8, 0, -10, 10, H, 10),
      // Pared de la sala con puerta.
      caja(-10, 0, -0.1, -1, H, 0.1),
      caja(1, 0, -0.1, 10, H, 0.1),
      // Pasillo.
      caja(-1.2, 0, -10, -1, H, -0.1),
      caja(1, 0, -10, 1.2, H, -0.1),
      // Columna.
      caja(2, 0, 3, 3, H, 4),
    ],
  };
}

/**
 * Estación de 60 × 60 m: cuadrícula de 6 × 6 salas de 10 m unidas por puertas de 2 m,
 * con una columna en cada sala. Para medir el presupuesto de tiempo.
 */
export function nivelEstacion60(): NivelNav {
  const H = 3;
  const c: CajaColision[] = [caja(-30, -0.5, -30, 30, 0, 30), caja(-30, H, -30, 30, H + 0.5, 30)];
  for (let k = 0; k <= 6; k++) {
    const p = -30 + k * 10;
    for (let s = 0; s < 6; s++) {
      const a = -30 + s * 10;
      const exterior = k === 0 || k === 6;
      if (exterior) {
        c.push(caja(a, 0, p - 0.15, a + 10, H, p + 0.15)); // pared a lo largo de X
        c.push(caja(p - 0.15, 0, a, p + 0.15, H, a + 10)); // pared a lo largo de Z
      } else {
        c.push(caja(a, 0, p - 0.15, a + 4, H, p + 0.15), caja(a + 6, 0, p - 0.15, a + 10, H, p + 0.15));
        c.push(caja(p - 0.15, 0, a, p + 0.15, H, a + 4), caja(p - 0.15, 0, a + 6, p + 0.15, H, a + 10));
      }
    }
  }
  for (let i = 0; i < 6; i++) {
    for (let j = 0; j < 6; j++) {
      const x = -30 + i * 10 + 3;
      const z = -30 + j * 10 + 6;
      c.push(caja(x, 0, z, x + 1, H, z + 1));
    }
  }
  return { limites: { min: [-30, 0, -30], max: [30, H, 30] }, colisiones: c };
}
