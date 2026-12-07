import type { CajaColision, DatosNivel, Vec3 } from '../../nivel/tipos';
import { DIST_MIN_APARICION } from '../datos/oleadas';
import type { Rejilla } from '../nav/rejilla';
import type { PuntoAparicion } from '../oleadas/director';

/** Lo que la partida necesita del nivel. */
export type NivelPartida = Pick<DatosNivel, 'inicio' | 'limites' | 'apariciones' | 'terminales'> & {
  colisiones: readonly CajaColision[];
};

/**
 * Puntos de aparición del nivel o, si no trae, de reserva: celdas transitables alejadas del
 * inicio, repartidas por muestreo del punto más lejano de los ya elegidos (determinista).
 */
export function puntosAparicion(nivel: NivelPartida, rejilla: Rejilla, cuantos = 6): PuntoAparicion[] {
  if (nivel.apariciones && nivel.apariciones.length > 0) {
    return nivel.apariciones.map((a) => ({ pos: [...a.pos] as Vec3, zona: a.zona }));
  }
  const [ix, , iz] = nivel.inicio.pos;
  const cand: { x: number; z: number; d: number }[] = [];
  let dMax = 0;
  for (let c = 0; c < rejilla.transitable.length; c++) {
    if (!rejilla.transitable[c]) continue;
    const x = rejilla.centroX(c);
    const z = rejilla.centroZ(c);
    const d = Math.hypot(x - ix, z - iz);
    cand.push({ x, z, d });
    if (d > dMax) dMax = d;
  }
  if (cand.length === 0) return [{ pos: [ix, nivel.inicio.pos[1], iz], zona: 'reserva_0' }];
  // Alejadas del inicio: la distancia mínima de aparición, o la mitad de lo más lejano si el nivel es pequeño.
  const minimo = Math.min(DIST_MIN_APARICION, dMax * 0.5);
  const lejos = cand.filter((c) => c.d >= minimo);
  const elegidos: typeof cand = [];
  // Primero, la más lejana del inicio; luego la más lejana de las ya elegidas.
  for (let k = 0; k < cuantos && k < lejos.length; k++) {
    let mejor = -1;
    let mejorV = -1;
    lejos.forEach((c, i) => {
      let v = Infinity;
      for (const e of elegidos) v = Math.min(v, Math.hypot(c.x - e.x, c.z - e.z));
      if (k === 0) v = c.d;
      if (v > mejorV + 1e-9) {
        mejorV = v;
        mejor = i;
      }
    });
    elegidos.push(lejos[mejor]);
  }
  return elegidos.map((c, i) => ({
    pos: [c.x, rejilla.sueloEn(c.x, c.z), c.z] as Vec3,
    zona: `reserva_${i}`,
  }));
}
