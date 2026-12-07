import type { CajaColision, DatosNivel, Vec3 } from '../../nivel/tipos';
import { DIST_MIN_APARICION } from '../datos/oleadas';
import { ENEMIGOS, type TipoEnemigo } from '../datos/enemigos';
import type { Rejilla } from '../nav/rejilla';
import { admiteTipo, type PuntoAparicion } from '../oleadas/director';

export { admiteTipo, HOLGURA_APARICION } from '../oleadas/director';

/** Franja vertical sobre el suelo del punto que cuenta como obstáculo (m): lo que queda por debajo se pisa. */
export const FRANJA_RADIO_LIBRE = { desde: 0.3, hasta: Math.max(...Object.values(ENEMIGOS).map((e) => e.altura)) };

/** Lo que la partida necesita del nivel. */
export type NivelPartida = Pick<DatosNivel, 'inicio' | 'limites' | 'apariciones' | 'terminales'> & {
  colisiones: readonly CajaColision[];
};

/**
 * Radio libre de un punto de aparición: distancia en planta desde `pos` hasta la caja de colisión más
 * cercana que invade la franja del cuerpo de un dron (0 si el punto queda dentro de una caja).
 */
export function radioLibre(pos: Vec3, colisiones: readonly CajaColision[]): number {
  const [x, y, z] = pos;
  let r = Infinity;
  for (const c of colisiones) {
    if (c.max[1] <= y + FRANJA_RADIO_LIBRE.desde || c.min[1] >= y + FRANJA_RADIO_LIBRE.hasta) continue;
    const dx = Math.max(c.min[0] - x, 0, x - c.max[0]);
    const dz = Math.max(c.min[2] - z, 0, z - c.max[2]);
    r = Math.min(r, Math.hypot(dx, dz));
  }
  return r;
}

/** Tipos que admite un punto de aparición. */
export function tiposAdmitidos(punto: { radioLibre?: number }): TipoEnemigo[] {
  return (Object.keys(ENEMIGOS) as TipoEnemigo[]).filter((t) => admiteTipo(punto, t));
}

/**
 * Puntos de aparición del nivel o, si no trae, de reserva: celdas transitables alejadas del
 * inicio, repartidas por muestreo del punto más lejano de los ya elegidos (determinista).
 */
export function puntosAparicion(nivel: NivelPartida, rejilla: Rejilla, cuantos = 6): PuntoAparicion[] {
  if (nivel.apariciones && nivel.apariciones.length > 0) {
    // El radio libre viene en los datos; si falta se calcula aquí con las mismas colisiones.
    return nivel.apariciones.map((a) => ({
      pos: [...a.pos] as Vec3, zona: a.zona, radioLibre: a.radioLibre ?? radioLibre(a.pos, nivel.colisiones),
    }));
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
  return elegidos.map((c, i) => {
    const pos: Vec3 = [c.x, rejilla.sueloEn(c.x, c.z), c.z];
    return { pos, zona: `reserva_${i}`, radioLibre: radioLibre(pos, nivel.colisiones) };
  });
}
