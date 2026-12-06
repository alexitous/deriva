import type { Vec3 } from '../../nivel/tipos';

export const sub = (a: Vec3, b: Vec3): Vec3 => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
export const suma = (a: Vec3, b: Vec3): Vec3 => [a[0] + b[0], a[1] + b[1], a[2] + b[2]];
export const esc = (a: Vec3, k: number): Vec3 => [a[0] * k, a[1] * k, a[2] * k];
export const punto = (a: Vec3, b: Vec3): number => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
export const cruz = (a: Vec3, b: Vec3): Vec3 => [
  a[1] * b[2] - a[2] * b[1],
  a[2] * b[0] - a[0] * b[2],
  a[0] * b[1] - a[1] * b[0],
];
export const largo = (a: Vec3): number => Math.hypot(a[0], a[1], a[2]);
export function normalizar(a: Vec3): Vec3 {
  const l = largo(a);
  return l < 1e-12 ? [0, 0, -1] : [a[0] / l, a[1] / l, a[2] / l];
}
