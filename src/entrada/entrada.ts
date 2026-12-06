/** Lo que el jugador necesita saber de los controles; lo rellenan teclado, táctil, etc. */
export interface Entrada {
  /** x: +1 derecha; z: +1 adelante. Rango -1..1. */
  readonly mover: { x: number; z: number };
  /** Radianes. yaw 0 mira hacia -Z; positivo gira a la izquierda. */
  yaw: number;
  /** Radianes. Positivo mira hacia arriba. */
  pitch: number;
}

const LIMITE_PITCH = (89 * Math.PI) / 180;
const SENSIBILIDAD = 0.0022;

const ADELANTE = new Set(['KeyW', 'ArrowUp']);
const ATRAS = new Set(['KeyS', 'ArrowDown']);
const IZQUIERDA = new Set(['KeyA', 'ArrowLeft']);
const DERECHA = new Set(['KeyD', 'ArrowRight']);

/** Teclado (WASD / flechas) + ratón (con bloqueo del puntero al hacer clic). */
export class EntradaTecladoRaton implements Entrada {
  yaw = 0;
  pitch = 0;
  /** Entrada añadida por programa (ganchos de prueba); se suma a la del teclado. */
  readonly manual = { x: 0, z: 0 };
  private readonly teclas = new Set<string>();

  constructor(lienzo: HTMLElement) {
    addEventListener('keydown', (e) => this.teclas.add(e.code));
    addEventListener('keyup', (e) => this.teclas.delete(e.code));
    addEventListener('blur', () => this.teclas.clear());
    lienzo.addEventListener('click', () => {
      if (document.pointerLockElement !== lienzo) lienzo.requestPointerLock?.();
    });
    addEventListener('mousemove', (e) => {
      if (document.pointerLockElement !== lienzo) return;
      this.girar(-e.movementX * SENSIBILIDAD, -e.movementY * SENSIBILIDAD);
    });
  }

  girar(dYaw: number, dPitch: number): void {
    this.yaw += dYaw;
    this.pitch = Math.max(-LIMITE_PITCH, Math.min(LIMITE_PITCH, this.pitch + dPitch));
  }

  get mover(): { x: number; z: number } {
    const t = (s: Set<string>) => [...s].some((k) => this.teclas.has(k));
    const x = (t(DERECHA) ? 1 : 0) - (t(IZQUIERDA) ? 1 : 0) + this.manual.x;
    const z = (t(ADELANTE) ? 1 : 0) - (t(ATRAS) ? 1 : 0) + this.manual.z;
    const c = (v: number) => Math.max(-1, Math.min(1, v));
    return { x: c(x), z: c(z) };
  }
}
