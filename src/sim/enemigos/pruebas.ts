// Ayudas compartidas por los tests de los drones (no se usan en el juego).

import type { CajaColision, Vec3 } from '../../nivel/tipos';
import type { NivelNav } from '../nav/rejilla';
import type { Dron } from './dron';
import type { GestorEnemigos } from './enemigos';
import type { EventoEnemigo, JugadorObjetivo } from './tipos';

export const DT = 1 / 60;

export interface JugadorPrueba extends JugadorObjetivo {
  pos: Vec3;
  golpes: number;
  dano: number;
  /** Daño de cada golpe recibido, en orden. */
  historial: number[];
}

export function jugador(x: number, z: number): JugadorPrueba {
  const j: JugadorPrueba = {
    pos: [x, 0, z],
    radio: 0.35,
    golpes: 0,
    dano: 0,
    historial: [],
    recibirDano(c: number) {
      j.golpes++;
      j.dano += c;
      j.historial.push(c);
    },
  };
  return j;
}

export const caja = (x1: number, y1: number, z1: number, x2: number, y2: number, z2: number): CajaColision => ({
  min: [x1, y1, z1],
  max: [x2, y2, z2],
});

/** Sala vacía de `ancho` × `fondo` m centrada en el origen, con suelo, techo y muros de 0,2 m. */
export function nivelSala(ancho: number, fondo: number, extra: CajaColision[] = []): NivelNav {
  const H = 3;
  const x = ancho / 2;
  const z = fondo / 2;
  return {
    limites: { min: [-x, 0, -z], max: [x, H, z] },
    colisiones: [
      caja(-x, -0.5, -z, x, 0, z),
      caja(-x, H, -z, x, H + 0.5, z),
      caja(-x, 0, z - 0.2, x, H, z),
      caja(-x, 0, -z, x, H, -z + 0.2),
      caja(-x, 0, -z, -x + 0.2, H, z),
      caja(x - 0.2, 0, -z, x, H, z),
      ...extra,
    ],
  };
}

/**
 * Dos salas de 20 × 12 m separadas por un muro en x = 0 con un hueco de `hueco` m
 * (z de -5 a -5 + hueco). Las dos mitades solo se comunican por el hueco.
 */
export function nivelDosSalas(hueco: number): NivelNav {
  return nivelSala(20, 12, [
    caja(-0.15, 0, -6, 0.15, 3, -5),
    caja(-0.15, 0, -5 + hueco, 0.15, 3, 6),
  ]);
}

/** Corre `n` pasos y devuelve todos los eventos emitidos. */
export function correr(g: GestorEnemigos, j: JugadorObjetivo, n: number, cada?: (i: number) => void): EventoEnemigo[] {
  const ev: EventoEnemigo[] = [];
  for (let i = 0; i < n; i++) {
    cada?.(i);
    g.paso(DT, j);
    ev.push(...g.eventos.vaciar());
  }
  return ev;
}

export function distancia(d: Dron, j: JugadorObjetivo): number {
  return Math.hypot(d.pos[0] - j.pos[0], d.pos[2] - j.pos[2]);
}
