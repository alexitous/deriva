// Datos de los modelos de dron (`public/enemigos/<tipo>.json`): el esquema común (partes con pivotes,
// ejes y rangos, puntos, material) y lo propio de cada tipo. Sin three (lo usan los tests).

type V3 = [number, number, number];

export interface ParteReptador {
  nodo: string;
  padre: string;
  /** Pivote relativo al padre. */
  pivote: V3;
  pivote_modelo: V3;
  ejes?: Record<string, V3>;
  rango_grados?: Record<string, [number, number]>;
  /** Escupidor: retroceso del cañón (traslación local). */
  retroceso?: { eje: V3; distancia: number; ida_s: number; vuelta_s: number };
  /** Escupidor: escala del líquido del depósito (lleno → vacío). */
  escala_vaciado?: { eje: V3; lleno: number; vacio: number };
}

export interface PataReptador {
  indice: number;
  lado: 'izquierda' | 'derecha';
  fila: string;
  nodos: [string, string, string];
  longitudes: { coxa: number; femur: number; tibia: number };
  eje_coxa: V3;
  bisagra_cadera: V3;
  rodilla: V3;
  pie_reposo: V3;
  direccion: V3;
  eje_bisagra: V3;
}

export interface PuntoReptador {
  nodo: string;
  padre: string;
  pos: V3;
  pos_modelo: V3;
  dir?: V3;
}

export interface MaterialModelo {
  color: string;
  normal: string;
  orm: string;
  emisivo: string;
  intensidad_emisiva: number;
  emisores: Record<string, V3>;
}

/** Lo común a los tres modelos. */
export interface DatosModelo {
  version: number;
  modelo: string;
  dimensiones: { largo: number; ancho: number; alto: number; radio_planta: number; radio_simulacion: number };
  caja: { min: V3; max: V3 };
  triangulos: Record<string, number>;
  mallas: number;
  partes: Record<string, ParteReptador>;
  puntos: Record<string, PuntoReptador>;
  materiales: Record<string, MaterialModelo>;
}

export interface DatosReptador extends DatosModelo {
  patas: PataReptador[];
  materiales: { reptador: MaterialModelo };
}

/** Escupidor: el mismo esquema de patas que el reptador (cuatro). */
export interface DatosEscupidor extends DatosModelo {
  patas: PataReptador[];
  materiales: { escupidor: MaterialModelo };
}

export interface PiernaColoso {
  lado: 'izquierda' | 'derecha';
  nodos: [string, string, string];
  longitudes: { muslo: number; tibia: number; pie: number };
  cadera: V3;
  rodilla: V3;
  tobillo: V3;
  pie_reposo: V3;
}

export interface BrazoColoso {
  lado: 'izquierdo' | 'derecho';
  herramienta: 'maza' | 'pinza';
  nodos: [string, string, string];
  longitudes: { brazo: number; antebrazo: number; herramienta: number };
  hombro: V3;
  codo: V3;
  muneca: V3;
  punta: V3;
}

export interface DatosColoso extends DatosModelo {
  brazos: BrazoColoso[];
  piernas: PiernaColoso[];
  nucleo: { nodo: string; centro: V3; radio: number; medio_alto: number; radio_impacto: number };
  materiales: { coloso: MaterialModelo };
}
