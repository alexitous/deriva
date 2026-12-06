// Paso entre el controlador de interior (gravedad) y el de gravedad cero, en ambos sentidos,
// conservando posición, mira y velocidad.
import { crearEstado } from './movimiento';
import { mira } from './orientacion';
import { ARRIBA_ESTACION, LIMITE_PITCH, MEDIA_ALTURA, type EstadoGravedadCero } from './tipos';
import { angulo, copia, type Vec3 } from './vec';

/**
 * Lo que hay que copiar del controlador de interior (`Jugador`). Ojo: hoy `Jugador` no expone
 * su velocidad 3D ni permite fijarla; se añadirá al conectarlo en H4.
 */
export interface EstadoInterior {
  /** Pies. */
  pos: Vec3;
  yaw: number;
  pitch: number;
  /** Velocidad en m/s (horizontal y vertical). */
  vel: Vec3;
}

/** Del interior a gravedad cero: flotando, botas apagadas, horizonte de la estación. */
export function deInterior(s: EstadoInterior, estabilizacion?: number): EstadoGravedadCero {
  const e = crearEstado([s.pos[0], s.pos[1] + MEDIA_ALTURA, s.pos[2]], s.yaw, s.pitch, s.vel);
  if (estabilizacion !== undefined) e.estabilizacion = estabilizacion;
  return e;
}

/**
 * De gravedad cero al interior. Si el jugador estaba anclado a una pared o girado, conserva la
 * dirección de la mira en el mundo (yaw/pitch respecto a la estación) y los pies quedan bajo
 * el centro, porque la cápsula de interior siempre es vertical.
 */
export function aInterior(e: EstadoGravedadCero): EstadoInterior {
  const pos: Vec3 = [e.centro[0], e.centro[1] - MEDIA_ALTURA, e.centro[2]];
  let yaw: number, pitch: number;
  if (!e.giro && angulo(e.arriba, ARRIBA_ESTACION as Vec3) < 1e-6) {
    yaw = Math.atan2(-e.frente[0], -e.frente[2]);
    pitch = e.pitch;
  } else {
    const m = mira(e);
    pitch = Math.max(-LIMITE_PITCH, Math.min(LIMITE_PITCH, Math.asin(Math.max(-1, Math.min(1, m[1])))));
    const h = Math.hypot(m[0], m[2]);
    yaw = h > 1e-6 ? Math.atan2(-m[0], -m[2]) : Math.atan2(-e.frente[0], -e.frente[2]);
  }
  return { pos, yaw, pitch, vel: copia(e.vel) };
}
