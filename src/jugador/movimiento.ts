/** Lógica pura del movimiento de interior (sin Rapier ni DOM). */

export const VEL_ANDAR = 3.6; // m/s
export const VEL_CORRER = 6.2;
export const VEL_AGACHADO = 1.8;
export const ACELERACION = 32; // m/s² al ganar velocidad
export const FRENADA = 44; // m/s² al perderla
export const CONTROL_AIRE = 0.25; // fracción de control en el aire
export const VEL_SALTO = 6; // m/s → ~0,9 m de salto con g = 20
export const TIEMPO_COYOTE = 0.1; // s tras dejar el suelo en que aún se puede saltar
export const TIEMPO_BUFER = 0.12; // s que se recuerda un salto pulsado en el aire
export const OJOS_DE_PIE = 1.65;
export const OJOS_AGACHADO = 1.0;

export type Vec2 = [number, number];

/** Convierte (x derecha, z adelante) a mundo según yaw (0 mira a -Z, + a la izquierda). */
export function direccionMundo(x: number, z: number, yaw: number): Vec2 {
  const s = Math.sin(yaw), c = Math.cos(yaw);
  // adelante = (-sin yaw, -cos yaw); derecha = (cos yaw, -sin yaw)
  return [x * c - z * s, -x * s - z * c];
}

export function velocidadMaxima(agachado: boolean, corriendo: boolean): number {
  return agachado ? VEL_AGACHADO : corriendo ? VEL_CORRER : VEL_ANDAR;
}

/**
 * Acerca la velocidad horizontal `v` a `objetivo` cambiando como mucho `tasa·dt` m/s.
 * Frena (más fuerte) si el objetivo es más lento que la velocidad actual.
 */
export function aproximar(v: Vec2, objetivo: Vec2, dt: number, enSuelo: boolean): Vec2 {
  const dx = objetivo[0] - v[0], dz = objetivo[1] - v[1];
  const falta = Math.hypot(dx, dz);
  if (falta < 1e-9) return [objetivo[0], objetivo[1]];
  const frenando = Math.hypot(objetivo[0], objetivo[1]) < Math.hypot(v[0], v[1]);
  const tasa = (frenando ? FRENADA : ACELERACION) * (enSuelo ? 1 : CONTROL_AIRE);
  const max = tasa * dt;
  if (falta <= max) return [objetivo[0], objetivo[1]];
  return [v[0] + (dx / falta) * max, v[1] + (dz / falta) * max];
}

/** Suavizado exponencial independiente de la tasa de pasos. */
export function suavizar(actual: number, objetivo: number, dt: number, tasa: number): number {
  return objetivo + (actual - objetivo) * Math.exp(-tasa * dt);
}

/**
 * Agachado con techo: si ya no se pide agacharse pero no cabe de pie, se sigue agachado.
 * `cabeDePie` solo se evalúa cuando hace falta.
 */
export function decidirAgachado(agachado: boolean, quiere: boolean, cabeDePie: () => boolean): boolean {
  if (quiere) return true;
  if (!agachado) return false;
  return !cabeDePie();
}

/** Salto con tiempo de gracia (coyote) y memoria de la pulsación (búfer). */
export class ControlSalto {
  private coyote = 0;
  private bufer = 0;

  /** Llamar cada paso. Devuelve true si hay que saltar ahora. */
  actualizar(dt: number, enSuelo: boolean, pulsado: boolean): boolean {
    this.coyote = enSuelo ? TIEMPO_COYOTE : Math.max(0, this.coyote - dt);
    this.bufer = pulsado ? TIEMPO_BUFER : Math.max(0, this.bufer - dt);
    if (this.coyote > 0 && this.bufer > 0) {
      this.coyote = 0;
      this.bufer = 0;
      return true;
    }
    return false;
  }

  reiniciar(): void {
    this.coyote = this.bufer = 0;
  }
}

export const AMP_BALANCEO_VERTICAL = 0.035; // m
export const AMP_BALANCEO_LATERAL = 0.02; // m
export const PASOS_POR_METRO = 0.55; // ciclos de zancada por metro recorrido

/** Desplazamiento de la cámara [lateral, vertical] para una fase y una intensidad 0..1. */
export function balanceo(fase: number, intensidad: number): Vec2 {
  return [Math.sin(fase) * AMP_BALANCEO_LATERAL * intensidad, Math.abs(Math.sin(fase)) * -AMP_BALANCEO_VERTICAL * intensidad * 2 + AMP_BALANCEO_VERTICAL * intensidad];
}
