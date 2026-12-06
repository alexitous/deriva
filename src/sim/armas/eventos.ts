import type { Vec3 } from '../../nivel/tipos';
import type { EventoBase } from '../tipos';
import type { ArmaId } from '../datos/armas';

/** Un proyectil salió del arma (uno por disparo, aunque la escopeta lance varios perdigones). */
export interface EventoDisparo extends EventoBase {
  tipo: 'disparo';
  arma: ArmaId;
  origen: Vec3;
  /** Dirección central de la mira (sin dispersión). */
  direccion: Vec3;
  /** Retroceso visual: patada del arma (m) y subida de mira (rad). */
  retroceso: { patada: number; subida: number };
  /** Cambio de velocidad (m/s) a aplicar al jugador en gravedad cero: opuesto a la mira. */
  empuje: Vec3;
}

/** Un proyectil alcanzó el nivel o un objetivo. Uno por perdigón. */
export interface EventoImpacto extends EventoBase {
  tipo: 'impacto';
  arma: ArmaId;
  punto: Vec3;
  normal: Vec3;
  /** true si fue un objetivo, false si fue una pared. */
  objetivo: boolean;
  /** Daño aplicado (0 si fue pared). */
  dano: number;
}

export interface EventoRecargaInicio extends EventoBase {
  tipo: 'recarga_inicio';
  arma: ArmaId;
  duracion: number;
}
export interface EventoRecargaFin extends EventoBase {
  tipo: 'recarga_fin';
  arma: ArmaId;
  cargador: number;
}
/** Se pulsó el gatillo sin balas y sin reserva (una vez por pulsación). */
export interface EventoSinMunicion extends EventoBase {
  tipo: 'sin_municion';
  arma: ArmaId;
}
export interface EventoCambioArma extends EventoBase {
  tipo: 'cambio_arma';
  de: ArmaId;
  a: ArmaId;
  duracion: number;
}

export type EventoArma =
  | EventoDisparo
  | EventoImpacto
  | EventoRecargaInicio
  | EventoRecargaFin
  | EventoSinMunicion
  | EventoCambioArma;
