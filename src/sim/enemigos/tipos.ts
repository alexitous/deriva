// Tipos compartidos por los enemigos. Interfaz mínima del jugador para no importar src/jugador/.

import type { Vec3 } from '../../nivel/tipos';
import type { TipoEnemigo } from '../datos/enemigos';

/** Lo que un dron necesita saber del jugador. */
export interface JugadorObjetivo {
  /** Posición de los pies, coordenadas de juego. */
  readonly pos: Vec3;
  /** Radio de la cápsula en planta, m. */
  readonly radio: number;
  recibirDano(cantidad: number, punto: Vec3): void;
}

export type EstadoDron = 'inactivo' | 'aparecer' | 'perseguir' | 'atacar' | 'aturdido' | 'morir';

export type EventoEnemigo =
  | { tipo: 'aparece'; id: number; enemigo: TipoEnemigo; pos: Vec3 }
  /** Empieza la carga del golpe: la vista anima la anticipación durante `duracion` s. */
  | { tipo: 'ataque_inicio'; id: number; pos: Vec3; duracion: number }
  /** Final de la carga. `acierta` indica si el jugador seguía al alcance y recibió `dano`. */
  | { tipo: 'ataque_golpe'; id: number; pos: Vec3; dano: number; acierta: boolean }
  | { tipo: 'herido'; id: number; pos: Vec3; dano: number; vida: number; aturdido: boolean }
  | { tipo: 'muerte'; id: number; enemigo: TipoEnemigo; pos: Vec3; creditos: number };
