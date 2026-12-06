// Tabla de datos de los drones enemigos. Solo números: la lógica vive en `src/sim/enemigos/`.

export type TipoEnemigo = 'reptador' | 'escupidor' | 'coloso';

export interface DatosEnemigo {
  /** Nombre para la interfaz. */
  nombre: string;
  /** false mientras el tipo no tenga comportamiento; el gestor se niega a crearlo. */
  implementado: boolean;
  vida: number;
  /** Velocidad máxima sobre el suelo, m/s. */
  velocidad: number;
  /** Cambio máximo de velocidad, m/s². */
  aceleracion: number;
  /** Radio del cuerpo en planta, m (también radio de impacto). */
  radio: number;
  /** Altura del cuerpo, m. El centro de impacto está a media altura. */
  altura: number;
  /** Daño por golpe. */
  dano: number;
  /** Alcance del ataque medido entre superficies (borde del dron a borde del jugador), m. */
  alcance: number;
  /** Tiempo de carga visible antes del golpe, s. */
  cargaAtaque: number;
  /** Ataques por segundo como máximo (inicio a inicio). */
  cadencia: number;
  /** Retardo antes de empezar a perseguir tras aparecer, s (±30 % al azar). */
  reaccion: number;
  /** Créditos que da la baja. */
  creditos: number;
  /** Daño en un solo impacto a partir del cual el dron queda aturdido. */
  umbralAturdir: number;
  /** Duración del aturdimiento, s. */
  tiempoAturdido: number;
  /** Duración de la animación de aparición (salir del conducto), s. */
  tiempoAparicion: number;
  /** Tiempo que el cuerpo sigue ocupando su hueco tras morir (animación), s. */
  tiempoMuerte: number;
  /** Holgura extra que intenta guardar con otros drones, m. */
  separacion: number;
}

export const ENEMIGOS: Readonly<Record<TipoEnemigo, Readonly<DatosEnemigo>>> = {
  /** Dron de mantenimiento: rápido, cuerpo a cuerpo, viene en grupo y entra por conductos. */
  reptador: {
    nombre: 'Reptador',
    implementado: true,
    vida: 40,
    velocidad: 5.0, // más que andar (3,6) y menos que correr (6,2)
    aceleracion: 18,
    radio: 0.3,
    altura: 0.45,
    dano: 10,
    alcance: 0.55,
    cargaAtaque: 0.4,
    cadencia: 0.8,
    reaccion: 0.35,
    creditos: 10,
    umbralAturdir: 25,
    tiempoAturdido: 0.6,
    tiempoAparicion: 0.6,
    tiempoMuerte: 0.8,
    separacion: 0.1,
  },
  // Pendientes de su tarea: valores orientativos, sin comportamiento.
  escupidor: {
    nombre: 'Escupidor',
    implementado: false,
    vida: 60,
    velocidad: 3.0,
    aceleracion: 10,
    radio: 0.4,
    altura: 0.8,
    dano: 12,
    alcance: 12,
    cargaAtaque: 0.8,
    cadencia: 0.5,
    reaccion: 0.5,
    creditos: 20,
    umbralAturdir: 35,
    tiempoAturdido: 0.5,
    tiempoAparicion: 0.8,
    tiempoMuerte: 1.0,
    separacion: 0.5,
  },
  coloso: {
    nombre: 'Coloso',
    implementado: false,
    vida: 600,
    velocidad: 1.8,
    aceleracion: 4,
    radio: 0.9,
    altura: 2.2,
    dano: 35,
    alcance: 1.2,
    cargaAtaque: 1.2,
    cadencia: 0.4,
    reaccion: 0.8,
    creditos: 150,
    umbralAturdir: 200,
    tiempoAturdido: 0.4,
    tiempoAparicion: 1.5,
    tiempoMuerte: 2.0,
    separacion: 0.3,
  },
};
