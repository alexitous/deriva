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
    // El modelo se dibuja un 35 % mayor que la colisión de antes (0,30 × 0,45): la colisión lo sigue.
    radio: 0.4,
    altura: 0.6,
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
  /** Dron de fuego a distancia: se queda a 8-14 m con línea de visión y escupe proyectiles lentos. */
  escupidor: {
    nombre: 'Escupidor',
    implementado: true,
    vida: 45,
    velocidad: 3.4,
    aceleracion: 12,
    radio: 0.4,
    altura: 0.9,
    dano: 14,
    alcance: 14, // distancia máxima de disparo (la ideal está en `ESCUPIDOR`)
    cargaAtaque: 0.8,
    cadencia: 0.45,
    reaccion: 0.5,
    creditos: 20,
    umbralAturdir: 30,
    tiempoAturdido: 0.5,
    tiempoAparicion: 0.8,
    tiempoMuerte: 1.0,
    separacion: 0.5,
  },
  /** Dron pesado: lento, mucha vida, golpe de área, embestida y punto débil en la espalda. */
  coloso: {
    nombre: 'Coloso',
    implementado: true,
    vida: 600,
    velocidad: 1.8,
    aceleracion: 4,
    radio: 0.75, // un paso de 2 m aún le deja pasar; uno de 1,5 m no
    altura: 2.2,
    dano: 35,
    alcance: 1.2,
    cargaAtaque: 1.3,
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

/** Parámetros propios del escupidor y de sus proyectiles. */
export const ESCUPIDOR = {
  /** Banda de distancia al jugador (centro a centro) en la que se coloca, m. */
  distMin: 8,
  distMax: 14,
  /** Distancia con la que un jugador acorralando le hace disparar de todos modos, m. */
  distMinAcorralado: 4,
  /** Velocidad del proyectil, m/s: se esquiva moviéndose de lado. */
  velProyectil: 10,
  radioProyectil: 0.15,
  /** Radio del daño de área al impactar, m (medido hasta la superficie del jugador). */
  radioArea: 1.2,
  /** Vida del proyectil, s. */
  vidaProyectil: 3,
  /** Altura sobre los pies de donde sale el disparo y a la que apunta, m. */
  alturaBoca: 0.7,
  alturaBlanco: 1.2,
  /** Candidatos que prueba al recolocarse y radio de búsqueda alrededor de él, m. */
  candidatos: 16,
  radioBusqueda: 6,
} as const;

/** Parámetros propios del coloso. */
export const COLOSO = {
  /** Radio del golpe de área medido desde su superficie, m. */
  radioArea: 2.2,
  /** Daño por la espalda: multiplicador y semiángulo trasero (coseno máximo respecto a su frente). */
  multEspalda: 2.5,
  cosEspalda: -0.35,
  /** Embestida: distancia a la superficie del jugador en la que la inicia, m. */
  embMin: 4,
  embMax: 12,
  /** Aviso de la embestida, s (apunta al jugador hasta el final), velocidad y aceleración. */
  embAviso: 1.0,
  embVelocidad: 9,
  embAceleracion: 22,
  /** Recorrido máximo de la embestida si no choca, m. */
  embRecorrido: 16,
  embDano: 45,
  /** Segundos entre embestidas. */
  embEnfriamiento: 7,
  /** Aturdimiento al chocar con una pared, s. */
  tiempoAturdidoPared: 2.2,
} as const;
