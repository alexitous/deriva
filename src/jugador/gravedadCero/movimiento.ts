// Propulsores y estabilización automática del traje (flotando). Lógica pura.
import { arribaCamara, derecha, mira } from './orientacion';
import { ARRIBA_ESTACION, type EntradaGravedadCero, type EstadoGravedadCero } from './tipos';
import { copia, esc, largo, limitarLargo, punto, sub, suma, type Vec3 } from './vec';

/** Aceleración de los propulsores a plena potencia (m/s²): de 0 a la máxima en 1 s. */
export const ACEL_PROPULSOR = 4;
/** Velocidad máxima que alcanzan los propulsores (m/s). */
export const VEL_MAX = 4;
/** Tope absoluto (impulsos externos como el retroceso de la escopeta pueden superar VEL_MAX). */
export const VEL_ABSOLUTA = 10;
/** Estabilización a 1: frenado proporcional (1/s) más frenado constante (m/s²). */
export const ESTAB_TASA = 1.2;
export const ESTAB_FRENO = 1.5;
/** Estabilización por defecto: alta, porque en táctil la inercia pura es injugable. */
export const ESTABILIZACION_DEFECTO = 0.8;
/** Por debajo de esta intensidad de entrada se considera que los controles están sueltos. */
export const ZONA_MUERTA = 0.05;

/** Estado inicial flotando en `centro`, mirando con `yaw` (0 = -Z) y `pitch` respecto a la estación. */
export function crearEstado(centro: Vec3, yaw = 0, pitch = 0, vel: Vec3 = [0, 0, 0]): EstadoGravedadCero {
  return {
    centro: copia(centro),
    vel: copia(vel),
    arriba: copia(ARRIBA_ESTACION as Vec3),
    frente: [-Math.sin(yaw), 0, -Math.cos(yaw)],
    pitch,
    giro: null,
    botas: 'apagadas',
    superficie: null,
    estabilizacion: ESTABILIZACION_DEFECTO,
    desfaseVista: [0, 0, 0],
  };
}

/**
 * Dirección de empuje en el mundo, relativa a la mira: z sigue la mira (con su pitch), x la
 * derecha y y el "arriba" de la cámara. Módulo ≤ 1 (es la intensidad).
 */
export function direccionEmpuje(e: EstadoGravedadCero, mover: EntradaGravedadCero['mover']): Vec3 {
  const d = suma(suma(esc(derecha(e), mover.x), esc(arribaCamara(e), mover.y)), esc(mira(e), mover.z));
  return limitarLargo(d, 1);
}

/**
 * Frena `v` con la estabilización `s` (0..1): v' = -tasa·s·v - freno·s. Con s = 0 no cambia.
 * Desde una velocidad v0 se detiene en ln(1 + tasa·v0/freno) / (tasa·s) segundos.
 */
export function estabilizar(v: Vec3, s: number, dt: number): Vec3 {
  if (s <= 0) return v;
  const l = largo(v);
  if (l < 1e-9) return [0, 0, 0];
  const nl = l * Math.exp(-ESTAB_TASA * s * dt) - ESTAB_FRENO * s * dt;
  return nl <= 0 ? [0, 0, 0] : esc(v, nl / l);
}

/** Tiempo máximo que tarda la estabilización `s` en detener al jugador desde `v0` (s). */
export function tiempoParada(v0: number, s: number): number {
  if (s <= 0) return Infinity;
  return Math.log(1 + (ESTAB_TASA * v0) / ESTAB_FRENO) / (ESTAB_TASA * s);
}

/**
 * Integra los propulsores un paso. Con controles sueltos actúa la estabilización; empujando,
 * la estabilización solo frena la deriva perpendicular al empuje (así girar es manejable).
 * Los propulsores no aceleran por encima de VEL_MAX, aunque un impulso externo sí puede.
 */
export function integrarPropulsion(v: Vec3, dir: Vec3, s: number, dt: number): Vec3 {
  const intensidad = largo(dir);
  if (intensidad < ZONA_MUERTA) return limitarLargo(estabilizar(v, s, dt), VEL_ABSOLUTA);
  const u = esc(dir, 1 / intensidad);
  const par = esc(u, punto(v, u));
  const perp = estabilizar(sub(v, par), s, dt);
  const antes = largo(v);
  let nueva = suma(suma(par, perp), esc(dir, ACEL_PROPULSOR * dt));
  const l = largo(nueva);
  if (l > VEL_MAX && l > antes) nueva = esc(nueva, Math.max(VEL_MAX, antes) / l);
  return limitarLargo(nueva, VEL_ABSOLUTA);
}
