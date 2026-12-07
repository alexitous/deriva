// Datos del reptador (`public/enemigos/reptador.json`) y carga del GLB con sus texturas.
// La parte de tipos no depende de three (la usan los tests de la cinemática).

type V3 = [number, number, number];

export interface ParteReptador {
  nodo: string;
  padre: string;
  /** Pivote relativo al padre. */
  pivote: V3;
  pivote_modelo: V3;
  ejes?: Record<string, V3>;
  rango_grados?: Record<string, [number, number]>;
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
}

export interface DatosReptador {
  version: number;
  modelo: string;
  dimensiones: { largo: number; ancho: number; alto: number; radio_planta: number; radio_simulacion: number };
  caja: { min: V3; max: V3 };
  triangulos: Record<string, number>;
  mallas: number;
  partes: Record<string, ParteReptador>;
  patas: PataReptador[];
  puntos: Record<string, PuntoReptador>;
  materiales: {
    reptador: {
      color: string;
      normal: string;
      orm: string;
      emisivo: string;
      intensidad_emisiva: number;
      emisores: Record<string, V3>;
    };
  };
}
