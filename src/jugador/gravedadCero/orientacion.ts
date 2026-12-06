// Orientación del jugador: rumbo, mira y giros suaves del "arriba". Sin alabeo libre: el
// horizonte solo cambia cuando las botas se anclan a otra superficie (o al volver a flotar).
import { LIMITE_PITCH, MEDIA_ALTURA, OJOS_SOBRE_CENTRO, type EstadoGravedadCero } from './tipos';
import {
  angulo, cruz, esc, largo, normalizar, perpendicular, proyectarPlano, rotacionEntre, rotar,
  suaveEscalon, suma, type Vec3,
} from './vec';

/** Duración de la transición de orientación al anclarse o cambiar de cara. */
export const DURACION_GIRO = 0.4;
/** Al soltarse, el traje vuelve más despacio al horizonte de la estación. */
export const DURACION_GIRO_FLOTANDO = 0.8;
/** Rapidez con que la cámara recupera los saltos bruscos de posición (1/s). */
export const TASA_DESFASE_VISTA = 12;

/** Derecha del jugador (perpendicular a rumbo y arriba). */
export const derecha = (e: EstadoGravedadCero): Vec3 => cruz(e.frente, e.arriba);

/** Dirección de la mira en el mundo. */
export function mira(e: EstadoGravedadCero): Vec3 {
  const c = Math.cos(e.pitch), s = Math.sin(e.pitch);
  return normalizar(suma(esc(e.frente, c), esc(e.arriba, s)));
}

/** "Arriba" de la cámara (perpendicular a la mira, sin alabeo). */
export function arribaCamara(e: EstadoGravedadCero): Vec3 {
  const c = Math.cos(e.pitch), s = Math.sin(e.pitch);
  return normalizar(suma(esc(e.frente, -s), esc(e.arriba, c)));
}

/** Posición de los ojos para la cámara (incluye el desfase de vista que se está recuperando). */
export function ojos(e: EstadoGravedadCero): Vec3 {
  return suma(suma(e.centro, e.desfaseVista), esc(e.arriba, OJOS_SOBRE_CENTRO));
}

/** Posición de los ojos sin suavizar (para lanzar rayos desde la cabeza). */
export function ojosReales(e: EstadoGravedadCero): Vec3 {
  return suma(e.centro, esc(e.arriba, OJOS_SOBRE_CENTRO));
}

/** Pies del jugador (a media altura del centro según -arriba). */
export function pies(e: EstadoGravedadCero): Vec3 {
  return suma(e.centro, esc(e.arriba, -MEDIA_ALTURA));
}

/** Gira la mira: yaw alrededor del "arriba" actual y pitch limitado a ±89°. */
export function mirar(e: EstadoGravedadCero, dYaw: number, dPitch: number): void {
  if (dYaw !== 0) e.frente = normalizar(rotar(e.frente, e.arriba, dYaw));
  e.pitch = Math.max(-LIMITE_PITCH, Math.min(LIMITE_PITCH, e.pitch + dPitch));
}

/** Rumbo tras llevar el cuerpo (de forma rígida) desde `e.arriba` hasta `n`. */
export function frenteTransportado(e: EstadoGravedadCero, n: Vec3): Vec3 {
  const r = rotacionEntre(e.arriba, n, derecha(e));
  let f = r.ang > 0 ? rotar(e.frente, r.eje, r.ang) : e.frente;
  f = proyectarPlano(f, n);
  return largo(f) < 1e-6 ? perpendicular(n) : normalizar(f);
}

/** Empieza (o redirige) una transición suave del "arriba" hacia `hacia`. */
export function orientarHacia(e: EstadoGravedadCero, hacia: Vec3, duracion = DURACION_GIRO): void {
  const objetivo = e.giro ? e.giro.hasta : e.arriba;
  if (angulo(objetivo, hacia) < 1e-4) return;
  if (angulo(e.arriba, hacia) < 1e-4) { e.giro = null; return; }
  const r = rotacionEntre(e.arriba, hacia, derecha(e));
  e.giro = { desde: [...e.arriba], hasta: [...hacia], eje: r.eje, ang: r.ang, t: 0, duracion };
}

/** Avanza el giro en curso; el rumbo acompaña al cuerpo (rotación rígida) y la mira conserva el pitch. */
export function avanzarGiro(e: EstadoGravedadCero, dt: number): void {
  const g = e.giro;
  if (g) {
    g.t += dt;
    const f = suaveEscalon(g.t / g.duracion);
    const nuevo = f >= 1 ? [...g.hasta] as Vec3 : normalizar(rotar(g.desde, g.eje, g.ang * f));
    e.frente = frenteTransportado(e, nuevo);
    e.arriba = nuevo;
    if (f >= 1) e.giro = null;
  }
  // Mantiene la base ortonormal frente ⟂ arriba ante errores de redondeo.
  const f = proyectarPlano(e.frente, e.arriba);
  e.frente = largo(f) < 1e-6 ? perpendicular(e.arriba) : normalizar(f);
  // Desfase de vista: decae exponencialmente.
  const k = Math.exp(-TASA_DESFASE_VISTA * dt);
  e.desfaseVista = esc(e.desfaseVista, largo(e.desfaseVista) < 1e-4 ? 0 : k);
}

/** Recoloca el centro y deja la cámara donde estaba (el desfase se recupera solo). */
export function saltarCentro(e: EstadoGravedadCero, nuevo: Vec3): void {
  e.desfaseVista = suma(e.desfaseVista, [e.centro[0] - nuevo[0], e.centro[1] - nuevo[1], e.centro[2] - nuevo[2]]);
  e.centro = nuevo;
}

