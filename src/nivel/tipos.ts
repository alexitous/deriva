// Tipos del contrato del nivel (ver CLAUDE.md). Coordenadas de juego: metros, Y arriba.

export type Vec3 = [number, number, number];

export interface CajaColision {
  min: Vec3;
  max: Vec3;
}

export interface LuzNivel {
  pos: Vec3;
  /** RGB de 0 a 1. */
  color: Vec3;
  tipo: 'techo' | 'emergencia';
}

export interface SondaNivel {
  pos: Vec3;
  archivo: string;
}

export interface MaterialNivel {
  color: string;
  normal: string;
  rugosidad: number;
  metal: number;
  tile: number;
  emisivo: Vec3;
}

export interface DatosNivel {
  version: 1;
  /** `pos` es la posición de los pies. */
  inicio: { pos: Vec3; yaw: number };
  limites: { min: Vec3; max: Vec3 };
  colisiones: CajaColision[];
  luces: LuzNivel[];
  /** Opcionales mientras el nivel sea provisional. */
  sondas?: SondaNivel[];
  lightmap?: { archivo: string; k: number };
  materiales?: Record<string, MaterialNivel>;
  /** Puntos donde pueden aparecer enemigos. Si faltan, la partida genera unos de reserva. */
  apariciones?: { pos: Vec3; zona: string }[];
}
