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
  /** Radiancia del difusor (la de la luz de área del bake). RGB = potencia · color / max(color). */
  potencia?: number;
  /** [ancho en x, largo en z] del difusor, en metros. */
  tamano?: [number, number];
  /** La luminaria que parpadea: su luz va aparte, en `lightmap.averiada`. */
  averiada?: boolean;
}

export interface SondaNivel {
  pos: Vec3;
  archivo: string;
  /** k de la codificación del .webp (si falta, el del lightmap). */
  k?: number;
  /** Panorama Radiance RGBE lineal (1024 × 512), con las luminarias visibles. */
  hdr?: string;
  /** Volumen de la estancia para la corrección de paralaje. */
  caja?: { min: Vec3; max: Vec3 };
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
  lightmap?: {
    archivo: string;
    k: number;
    /** Solo la contribución de la luminaria averiada; el total es la suma de los dos lightmaps. */
    averiada?: string;
    kAveriada?: number;
  };
  /** En la UV1: R = multiplicador del albedo, G = desgaste (pintura gastada, metal que asoma). */
  suciedad?: { archivo: string };
  /** Notas del generador para el visor. */
  notas?: string;
  materiales?: Record<string, MaterialNivel>;
  /**
   * Puntos donde pueden aparecer enemigos. Si faltan, la partida genera unos de reserva.
   * `radioLibre`: distancia en planta (m) al obstáculo más cercano a la altura de un dron; un tipo
   * solo aparece donde cabe su radio más una holgura (ver `sim/partida/apariciones.ts`).
   */
  apariciones?: { pos: Vec3; zona: string; radioLibre?: number }[];
  /** Terminales de compra: `pos` en el suelo, delante de la pantalla (la tienda mide desde ahí). */
  terminales?: { pos: Vec3; nombre: string }[];
}
