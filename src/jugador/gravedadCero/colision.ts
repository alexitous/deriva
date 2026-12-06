// Colisión del movimiento flotante a través de la interfaz `Cuerpo` del controlador de interior.
// La cápsula de la física sigue vertical; se mueve por sus pies (centro - MEDIA_ALTURA en Y).
import type { Cuerpo } from '../jugador';
import { MEDIA_ALTURA, type EstadoGravedadCero, type EventoGravedadCero } from './tipos';
import { esc, largo, punto, sub, suma, type Vec3 } from './vec';

/** Fracción de la velocidad normal que se conserva al rebotar. */
export const REBOTE = 0.3;
/** Fracción de la velocidad tangente que se pierde al rozar en un choque. */
export const ROCE = 0.2;
/** Velocidad normal mínima para emitir un evento de choque (m/s). */
export const CHOQUE_MIN = 0.5;

const piesDe = (c: Vec3): Vec3 => [c[0], c[1] - MEDIA_ALTURA, c[2]];

/** Coloca la cápsula de la física en el centro actual (sin resolver colisiones). */
export function sincronizarCuerpo(e: EstadoGravedadCero, cuerpo: Cuerpo | undefined): void {
  if (cuerpo) cuerpo.colocar(...piesDe(e.centro));
}

/**
 * Responde a un choque contra una superficie de normal `n` (hacia el jugador): invierte la
 * componente normal con amortiguación y aplica roce a la tangente. Devuelve la velocidad de
 * impacto (0 si se alejaba).
 */
export function rebotar(v: Vec3, n: Vec3): { vel: Vec3; impacto: number } {
  const vn = punto(v, n);
  if (vn >= 0) return { vel: v, impacto: 0 };
  const tang = sub(v, esc(n, vn));
  return { vel: suma(esc(tang, 1 - ROCE), esc(n, -vn * REBOTE)), impacto: -vn };
}

/**
 * Mueve flotando `vel·dt`. Si la física recorta el desplazamiento, la parte bloqueada da la
 * normal del obstáculo y se rebota. Sin cuerpo se integra libremente.
 */
export function moverFlotando(e: EstadoGravedadCero, cuerpo: Cuerpo | undefined, dt: number, eventos: EventoGravedadCero[]): void {
  const d = esc(e.vel, dt);
  if (!cuerpo) { e.centro = suma(e.centro, d); return; }
  const antes = cuerpo.pos();
  cuerpo.mover(d[0], d[1], d[2]);
  const despues = cuerpo.pos();
  const real = sub(despues, antes);
  e.centro = [despues[0], despues[1] + MEDIA_ALTURA, despues[2]];
  const bloqueado = sub(d, real);
  const b = largo(bloqueado);
  if (b < Math.max(1e-5, 0.05 * largo(d))) return;
  const n = esc(bloqueado, -1 / b);
  const r = rebotar(e.vel, n);
  e.vel = r.vel;
  if (r.impacto >= CHOQUE_MIN) eventos.push({ tipo: 'choque', velocidad: r.impacto, normal: n });
}
