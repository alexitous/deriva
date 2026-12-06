import type { EntradaJugador } from './entrada';
import { radianesPorPixel, type Ajustes } from './sensibilidad';

const ADELANTE = ['KeyW', 'ArrowUp'];
const ATRAS = ['KeyS', 'ArrowDown'];
const IZQUIERDA = ['KeyA', 'ArrowLeft'];
const DERECHA = ['KeyD', 'ArrowRight'];
const CORRER = ['ShiftLeft', 'ShiftRight'];
const AGACHAR = ['ControlLeft', 'ControlRight', 'KeyC'];

/** Teclado (WASD, Mayús, Ctrl/C, espacio) y ratón con bloqueo de puntero. */
export function instalarTecladoRaton(entrada: EntradaJugador, lienzo: HTMLElement, ajustes: () => Ajustes): void {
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
  });
  lienzo.addEventListener('pointerdown', (e) => {
    if (e.pointerType === 'mouse' && document.pointerLockElement !== lienzo) lienzo.requestPointerLock?.();
  });
  addEventListener('mousemove', (e) => {
    if (document.pointerLockElement !== lienzo) return;
    const k = radianesPorPixel(ajustes(), 'raton');
    entrada.girar(-e.movementX * k, -e.movementY * k);
  });
}

