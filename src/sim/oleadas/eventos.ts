import type { EventoBase } from '../tipos';

export interface EventoOleadaInicio extends EventoBase {
  tipo: 'oleada_inicio';
  numero: number;
  /** Enemigos que aparecerán en esta oleada. */
  total: number;
  /** Oleadas de la partida. */
  oleadas: number;
}
export interface EventoOleadaFin extends EventoBase {
  tipo: 'oleada_fin';
  numero: number;
}
export interface EventoPausaInicio extends EventoBase {
  tipo: 'pausa_inicio';
  segundos: number;
  /** Número de la próxima oleada. */
  siguiente: number;
}
/** Aparece el coloso jefe de la oleada. */
export interface EventoJefe extends EventoBase {
  tipo: 'jefe';
  numero: number;
}
export interface EventoObjetivoExterior extends EventoBase {
  tipo: 'objetivo_exterior';
  numero: number;
}
export interface EventoVictoria extends EventoBase {
  tipo: 'victoria';
  puntuacion: number;
  tiempo: number;
  nuevaMarca: boolean;
}
export interface EventoDerrota extends EventoBase {
  tipo: 'derrota';
  /** Oleada en la que murió el jugador. */
  numero: number;
  puntuacion: number;
  tiempo: number;
  nuevaMarca: boolean;
}
/** Cambio de créditos: `cantidad` es negativa al gastar. */
export interface EventoCreditos extends EventoBase {
  tipo: 'creditos';
  cantidad: number;
  total: number;
}

export type EventoOleadas =
  | EventoOleadaInicio
  | EventoOleadaFin
  | EventoPausaInicio
  | EventoJefe
  | EventoObjetivoExterior
  | EventoVictoria
  | EventoDerrota
  | EventoCreditos;
