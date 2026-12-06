// Retroceso del arma en gravedad cero: impulso contrario a la mira. Anclado no mueve.
import type { DatosArma } from '../../sim/datos/armas';
import { mira } from './orientacion';
import type { EstadoGravedadCero } from './tipos';
import { esc, limitarLargo, suma } from './vec';
import { VEL_ABSOLUTA } from './movimiento';

/**
 * Aplica el `empuje` del arma (cambio de velocidad en m/s, ver `sim/datos/armas.ts`) hacia
 * atrás de la mira. Devuelve true si ha movido al jugador (false si está anclado).
 */
export function aplicarRetroceso(e: EstadoGravedadCero, arma: Pick<DatosArma, 'empuje'> | number): boolean {
  const empuje = typeof arma === 'number' ? arma : arma.empuje;
  if (e.botas === 'ancladas' || empuje <= 0) return false;
  e.vel = limitarLargo(suma(e.vel, esc(mira(e), -empuje)), VEL_ABSOLUTA);
  return true;
}
