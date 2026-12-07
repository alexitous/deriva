import type { Vec3 } from '../../nivel/tipos';
import type { EventoArma } from '../armas/eventos';
import type { EventoEnemigo } from '../enemigos/tipos';
import type { EventoOleadas } from '../oleadas/eventos';
import type { EventoEconomia } from '../economia/eventos';
import type { EventoBase } from '../tipos';

/** El jugador recibió daño. Alimenta el indicador de daño de la interfaz. */
export interface EventoJugadorHerido extends EventoBase {
  tipo: 'jugador_herido';
  cantidad: number;
  /** Vida que le queda. */
  vida: number;
  /** Dirección unitaria, en coordenadas de juego, desde los ojos hacia el origen del golpe. */
  direccion: Vec3;
  /** Ángulo horizontal del golpe respecto a la mira: 0 delante, +π/2 a la derecha, π detrás. */
  angulo: number;
}

export interface EventoJugadorMuerto extends EventoBase {
  tipo: 'jugador_muerto';
}

export type EventoJugador = EventoJugadorHerido | EventoJugadorMuerto;

/** Todo lo que la partida cuenta al exterior, discriminado por `tipo`. */
export type EventoPartida = EventoArma | EventoEnemigo | EventoOleadas | EventoJugador | EventoEconomia;
