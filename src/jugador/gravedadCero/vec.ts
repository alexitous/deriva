// Utilidades de vectores 3D para la gravedad cero (puras, sin three).
import type { Vec3 } from '../../nivel/tipos';
import { cruz, esc, largo, normalizar, punto, sub, suma } from '../../sim/armas/vec';

export { cruz, esc, largo, normalizar, punto, sub, suma };
export type { Vec3 };

export const copia = (a: Vec3): Vec3 => [a[0], a[1], a[2]];
export const CERO: Readonly<Vec3> = [0, 0, 0];

/** Ángulo entre dos vectores unitarios (radianes). */
export function angulo(a: Vec3, b: Vec3): number {
  return Math.acos(Math.max(-1, Math.min(1, punto(a, b))));
}

/** Quita a `v` su componente según la normal unitaria `n`. */
export function proyectarPlano(v: Vec3, n: Vec3): Vec3 {
  return sub(v, esc(n, punto(v, n)));
}

/** Rotación de Rodrigues de `v` alrededor del eje unitario `eje`. */
export function rotar(v: Vec3, eje: Vec3, ang: number): Vec3 {
  const c = Math.cos(ang), s = Math.sin(ang);
  const k = cruz(eje, v);
  const d = punto(eje, v) * (1 - c);
  return [v[0] * c + k[0] * s + eje[0] * d, v[1] * c + k[1] * s + eje[1] * d, v[2] * c + k[2] * s + eje[2] * d];
}

/** Un vector unitario cualquiera perpendicular a `a`. */
export function perpendicular(a: Vec3): Vec3 {
  const otro: Vec3 = Math.abs(a[0]) < 0.9 ? [1, 0, 0] : [0, 1, 0];
  return normalizar(cruz(a, otro));
}

/**
 * Rotación mínima que lleva el unitario `a` al unitario `b`, como eje y ángulo.
 * Si son opuestos usa `ejeSiOpuestos` (debe ser perpendicular a ambos) o uno cualquiera.
 */
export function rotacionEntre(a: Vec3, b: Vec3, ejeSiOpuestos?: Vec3): { eje: Vec3; ang: number } {
  const ang = angulo(a, b);
  if (ang < 1e-7) return { eje: [0, 1, 0], ang: 0 };
  const c = cruz(a, b);
  if (largo(c) < 1e-6) {
    const e = ejeSiOpuestos && Math.abs(punto(ejeSiOpuestos, a)) < 1e-3 ? normalizar(ejeSiOpuestos) : perpendicular(a);
    return { eje: e, ang };
  }
  return { eje: normalizar(c), ang };
}

/** Limita el módulo de `v` a `max`. */
export function limitarLargo(v: Vec3, max: number): Vec3 {
  const l = largo(v);
  return l > max && l > 0 ? esc(v, max / l) : v;
}

/** Acerca `v` a `objetivo` cambiando como mucho `max` (m/s). */
export function aproximarV(v: Vec3, objetivo: Vec3, max: number): Vec3 {
  const d = sub(objetivo, v);
  const l = largo(d);
  if (l <= max || l < 1e-12) return copia(objetivo);
  return suma(v, esc(d, max / l));
}

export const suaveEscalon = (t: number): number => {
  const x = Math.max(0, Math.min(1, t));
  return x * x * (3 - 2 * x);
};
