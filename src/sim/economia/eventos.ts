import type { Vec3 } from '../../nivel/tipos';
import type { ArticuloId } from '../datos/economia';
import type { EventoBase } from '../tipos';

export type MotivoRechazo = 'sin_creditos' | 'nivel_maximo' | 'requiere_anterior' | 'ya_comprado' | 'lejos' | 'lleno' | 'sin_uso' | 'maximo';

export interface EventoCompra extends EventoBase {
  tipo: 'compra';
  articulo: ArticuloId;
  precio: number;
  /** Créditos que quedan. */
  creditos: number;
}
export interface EventoCompraRechazada extends EventoBase {
  tipo: 'compra_rechazada';
  articulo: ArticuloId;
  motivo: MotivoRechazo;
}
export interface EventoRecogidaAparece extends EventoBase {
  tipo: 'recogida_aparece';
  id: number;
  clase: 'municion' | 'vida';
  pos: Vec3;
}
export interface EventoRecogidaTomada extends EventoBase {
  tipo: 'recogida_tomada';
  id: number;
  clase: 'municion' | 'vida';
  cantidad: number;
}
/** La recogida se esfumó sin que nadie la tomara (la vista debe quitarla). */
export interface EventoRecogidaCaduca extends EventoBase {
  tipo: 'recogida_caduca';
  id: number;
}
export interface EventoTorretaDisparo extends EventoBase {
  tipo: 'torreta_disparo';
  torreta: number;
  origen: Vec3;
  destino: Vec3;
  dano: number;
}
export interface EventoTorretaAgotada extends EventoBase {
  tipo: 'torreta_agotada';
  torreta: number;
}
export interface EventoGranadaLanzada extends EventoBase {
  tipo: 'granada_lanzada';
  id: number;
  origen: Vec3;
  velocidad: Vec3;
}
export interface EventoGranadaExplota extends EventoBase {
  tipo: 'granada_explota';
  id: number;
  pos: Vec3;
  radio: number;
  /** Objetivos (sin contar al jugador) que recibieron daño. */
  alcanzados: number;
  /** Daño que recibió el jugador (0 si quedó fuera o tapado). */
  danoJugador: number;
}

export type EventoEconomia =
  | EventoCompra
  | EventoCompraRechazada
  | EventoRecogidaAparece
  | EventoRecogidaTomada
  | EventoRecogidaCaduca
  | EventoTorretaDisparo
  | EventoTorretaAgotada
  | EventoGranadaLanzada
  | EventoGranadaExplota;
