import type { EntradaCombate } from './combate';
import type { EntradaJugador } from './entrada';
import { radianesPorPixel, type Ajustes } from './sensibilidad';

const ADELANTE = ['KeyW', 'ArrowUp'];
const ATRAS = ['KeyS', 'ArrowDown'];
const IZQUIERDA = ['KeyA', 'ArrowLeft'];
const DERECHA = ['KeyD', 'ArrowRight'];
const CORRER = ['ShiftLeft', 'ShiftRight'];
const AGACHAR = ['ControlLeft', 'ControlRight', 'KeyC'];

const ARMAS_TECLA: Record<string, number> = { Digit1: 0, Digit2: 1, Digit3: 2, Numpad1: 0, Numpad2: 1, Numpad3: 2 };

/**
 * Teclado (WASD, Mayús, Ctrl/C, espacio) y ratón con bloqueo de puntero. Combate: clic
 * dispara (con el puntero bloqueado), R recarga, 1-3 y la rueda cambian de arma.
 */
export function instalarTecladoRaton(
  entrada: EntradaJugador, lienzo: HTMLElement, ajustes: () => Ajustes, combate?: EntradaCombate,
): void {
  const teclas = new Set<string>();
  const alguna = (l: string[]) => l.some((k) => teclas.has(k));
  const actualizar = () => {
    const f = entrada.teclado;
    f.x = (alguna(DERECHA) ? 1 : 0) - (alguna(IZQUIERDA) ? 1 : 0);
    f.z = (alguna(ADELANTE) ? 1 : 0) - (alguna(ATRAS) ? 1 : 0);
    f.correr = alguna(CORRER);
    f.agachar = alguna(AGACHAR);
  };
  addEventListener('keydown', (e) => {
    if (e.code === 'Space') {
      if (!e.repeat) entrada.pedirSalto();
      e.preventDefault();
    }
    if (combate && !e.repeat) {
      if (e.code === 'KeyR') combate.pedirRecarga();
      else if (e.code in ARMAS_TECLA) combate.pedirArma(ARMAS_TECLA[e.code]);
    }
    teclas.add(e.code);
    actualizar();
  });
  addEventListener('keyup', (e) => {
    teclas.delete(e.code);
    actualizar();
  });
  addEventListener('blur', () => {
    teclas.clear();
    actualizar();
    if (combate) combate.raton = false;
  });
  lienzo.addEventListener('pointerdown', (e) => {
    if (e.pointerType !== 'mouse') return;
    if (document.pointerLockElement !== lienzo) lienzo.requestPointerLock?.();
    else if (combate && e.button === 0) combate.raton = true;
  });
  if (combate) {
    addEventListener('mouseup', (e) => { if (e.button === 0) combate.raton = false; });
    document.addEventListener('pointerlockchange', () => { if (document.pointerLockElement !== lienzo) combate.raton = false; });
    lienzo.addEventListener('wheel', (e) => {
      if (document.pointerLockElement !== lienzo || e.deltaY === 0) return;
      e.preventDefault();
      combate.pedirCiclo(e.deltaY > 0 ? 1 : -1);
    }, { passive: false });
  }
  addEventListener('mousemove', (e) => {
    if (document.pointerLockElement !== lienzo) return;
    const k = radianesPorPixel(ajustes(), 'raton');
    entrada.girar(-e.movementX * k, -e.movementY * k);
  });
}

