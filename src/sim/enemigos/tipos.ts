// Tipos compartidos por los enemigos. Interfaz mínima del jugador para no importar src/jugador/.

import type { Vec3 } from '../../nivel/tipos';
import type { TipoEnemigo } from '../datos/enemigos';

/** Lo que un dron necesita saber del jugador. */
export interface JugadorObjetivo {
  /** Posición de los pies, coordenadas de juego. */
  readonly pos: Vec3;
  /** Radio de la cápsula en planta, m. */
  readonly radio: number;
  /** Altura de la cápsula, m (por omisión 1,8). */
  readonly altura?: number;
  recibirDano(cantidad: number, punto: Vec3): void;
}

/**
 * Estados de un dron. Los que usa cada tipo:
 * - reptador: aparecer, perseguir, atacar, aturdido, morir.
 * - escupidor: aparecer, recolocar (se mueve a una posición con visión), atacar (carga el disparo), aturdido, morir.
 * - coloso: aparecer, perseguir, atacar (golpe de área), embestir_aviso, embestir, aturdido, morir.
 */
export type EstadoDron =
  | 'inactivo' | 'aparecer' | 'perseguir' | 'recolocar' | 'atacar'
  | 'embestir_aviso' | 'embestir' | 'aturdido' | 'morir';

/** Forma del ataque: la vista elige la animación según esto. */
export type ModoAtaque = 'cuerpo' | 'disparo' | 'area' | 'embestida';

export type EventoEnemigo =
  | { tipo: 'aparece'; id: number; enemigo: TipoEnemigo; pos: Vec3 }
  /** Empieza la carga del golpe: la vista anima la anticipación durante `duracion` s. */
  | { tipo: 'ataque_inicio'; id: number; modo: ModoAtaque; pos: Vec3; duracion: number }
  /**
   * Final de la carga (o impacto de la embestida). `acierta` indica si el jugador recibió `dano`.
   * El disparo del escupidor no emite este evento: su resultado es `proyectil_impacto`.
   */
  | { tipo: 'ataque_golpe'; id: number; modo: ModoAtaque; pos: Vec3; dano: number; acierta: boolean }
  /** `espalda`: el impacto llegó por el punto débil (solo el coloso; daño ya multiplicado). */
  | { tipo: 'herido'; id: number; pos: Vec3; dano: number; vida: number; aturdido: boolean; espalda?: boolean }
  /** La embestida del coloso chocó con una pared y queda aturdido `duracion` s. */
  | { tipo: 'embestida_choque'; id: number; pos: Vec3; duracion: number }
  /** Un escupidor suelta un proyectil. `dir` es unitaria. */
  | { tipo: 'proyectil_disparo'; id: number; origen: number; pos: Vec3; dir: Vec3; velocidad: number }
  /** El proyectil `id` impactó en `pos`. `dano` es lo que recibió el jugador (0 si falló). */
  | { tipo: 'proyectil_impacto'; id: number; pos: Vec3; normal: Vec3; objetivo: 'jugador' | 'nivel'; dano: number }
  | { tipo: 'muerte'; id: number; enemigo: TipoEnemigo; pos: Vec3; creditos: number };
