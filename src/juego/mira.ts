import type { Vec3 } from '../nivel/tipos';

/** Dirección unitaria de la mira (yaw 0 mira a -Z, pitch positivo hacia arriba). */
export function direccionMira(yaw: number, pitch: number): Vec3 {
  const c = Math.cos(pitch);
  return [-Math.sin(yaw) * c, Math.sin(pitch), -Math.cos(yaw) * c];
}

/** Yaw y pitch que miran desde `ojos` hacia `punto`. */
export function mirarA(ojos: Vec3, punto: Vec3): { yaw: number; pitch: number } {
  const dx = punto[0] - ojos[0], dy = punto[1] - ojos[1], dz = punto[2] - ojos[2];
  return { yaw: Math.atan2(-dx, -dz), pitch: Math.atan2(dy, Math.hypot(dx, dz)) };
}
