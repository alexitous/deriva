import './tactil.css';
import type { EntradaJugador } from './entrada';
import { radianesPorPixel, type Ajustes } from './sensibilidad';

/** Fracción izquierda de la pantalla que crea el joystick. */
export const ZONA_JOYSTICK = 0.45;
/** Radio del joystick en píxeles CSS. */
export const RADIO_JOYSTICK = 60;
const UMBRAL_CORRER_ON = 0.95;
const UMBRAL_CORRER_OFF = 0.8;
const ZONA_MUERTA = 0.12;

export type TipoToque = 'down' | 'move' | 'up' | 'cancel';

/** Detecta si hay pantalla táctil. */
export function hayTactil(): boolean {
  return navigator.maxTouchPoints > 0 || matchMedia('(pointer: coarse)').matches;
}

type Rol = { tipo: 'joystick'; ox: number; oy: number } | { tipo: 'vista'; x: number; y: number };

/** Joystick flotante a la izquierda, arrastre de vista a la derecha y botones de saltar y agacharse. */
export class Tactil {
  private readonly toques = new Map<number, Rol>();
  private joystickId: number | null = null;
  private readonly raiz: HTMLElement;
  private readonly base: HTMLElement;
  private readonly palo: HTMLElement;

  constructor(private readonly entrada: EntradaJugador, lienzo: HTMLElement, private readonly ajustes: () => Ajustes) {
    document.documentElement.classList.add('tactil');
    this.raiz = document.createElement('div');
    this.raiz.id = 'tactil';
    this.raiz.innerHTML = `
      <div class="pista"></div>
      <div class="joy-base"></div><div class="joy-palo"></div>
      <div class="boton agachar" data-boton="agachar">Agachar</div>
      <div class="boton saltar" data-boton="saltar">Saltar</div>`;
    document.body.append(this.raiz);
    const aviso = document.createElement('div');
    aviso.id = 'girar';
    aviso.innerHTML = '<div class="icono"></div><div>Gira el teléfono<br>DERIVA se juega en horizontal</div>';
    document.body.append(aviso);
    this.base = this.raiz.querySelector('.joy-base') as HTMLElement;
    this.palo = this.raiz.querySelector('.joy-palo') as HTMLElement;

    for (const el of this.raiz.querySelectorAll<HTMLElement>('[data-boton]')) this.enlazarBoton(el);

    // Los toques se reciben en el lienzo; la capa de controles no intercepta nada salvo los botones.
    const sobreLienzo = (e: PointerEvent) => e.pointerType !== 'mouse';
    lienzo.addEventListener('pointerdown', (e) => {
      if (!sobreLienzo(e)) return;
      lienzo.setPointerCapture?.(e.pointerId);
      this.toque('down', e.pointerId, e.clientX, e.clientY);
    });
    lienzo.addEventListener('pointermove', (e) => { if (sobreLienzo(e)) this.toque('move', e.pointerId, e.clientX, e.clientY); });
    lienzo.addEventListener('pointerup', (e) => { if (sobreLienzo(e)) this.toque('up', e.pointerId, e.clientX, e.clientY); });
    lienzo.addEventListener('pointercancel', (e) => { if (sobreLienzo(e)) this.toque('cancel', e.pointerId, e.clientX, e.clientY); });
    lienzo.addEventListener('lostpointercapture', (e) => { if (sobreLienzo(e)) this.toque('cancel', e.pointerId, e.clientX, e.clientY); });
    lienzo.addEventListener('contextmenu', (e) => e.preventDefault());
    addEventListener('blur', () => this.soltarTodo());
  }

  /** Punto de entrada común de punteros reales y simulados (`lab.touch`). */
  toque(tipo: TipoToque, id: number, x: number, y: number): void {
    switch (tipo) {
      case 'down': return this.abajo(id, x, y);
      case 'move': return this.mover(id, x, y);
      default: return this.soltar(id);
    }
  }

  private abajo(id: number, x: number, y: number): void {
    if (this.toques.has(id)) return;
    this.raiz.classList.add('usado');
    if (x < innerWidth * ZONA_JOYSTICK && this.joystickId === null) {
      this.joystickId = id;
      this.toques.set(id, { tipo: 'joystick', ox: x, oy: y });
      this.dibujarJoystick(x, y, 0, 0, true);
    } else {
      this.toques.set(id, { tipo: 'vista', x, y });
    }
  }

  private mover(id: number, x: number, y: number): void {
    const r = this.toques.get(id);
    if (!r) return;
    if (r.tipo === 'vista') {
      const k = radianesPorPixel(this.ajustes(), 'tactil');
      // Arrastrar a la derecha gira a la derecha (yaw baja); arrastrar arriba mira arriba.
      this.entrada.girar(-(x - r.x) * k, -(y - r.y) * k);
      r.x = x; r.y = y;
      return;
    }
    let dx = (x - r.ox) / RADIO_JOYSTICK, dy = (y - r.oy) / RADIO_JOYSTICK;
    const l = Math.hypot(dx, dy);
    if (l > 1) { dx /= l; dy /= l; }
    const m = Math.min(1, l);
    const f = this.entrada.tactil;
    if (m < ZONA_MUERTA) { f.x = 0; f.z = 0; } else {
      // Reescala para que la zona muerta no recorte la velocidad máxima.
      const e = (m - ZONA_MUERTA) / (1 - ZONA_MUERTA) / m;
      f.x = dx * e;
      f.z = -dy * e;
    }
    f.correr = f.correr ? m > UMBRAL_CORRER_OFF : m >= UMBRAL_CORRER_ON;
    this.dibujarJoystick(r.ox, r.oy, dx * RADIO_JOYSTICK, dy * RADIO_JOYSTICK, true, f.correr);
  }

  private soltar(id: number): void {
    const r = this.toques.get(id);
    if (!r) return;
    this.toques.delete(id);
    if (r.tipo === 'joystick') {
      this.joystickId = null;
      Object.assign(this.entrada.tactil, { x: 0, z: 0, correr: false });
      this.dibujarJoystick(0, 0, 0, 0, false);
    }
  }

  /** Suelta todos los dedos y botones (perder el foco, etc.). */
  soltarTodo(): void {
    for (const id of [...this.toques.keys()]) this.soltar(id);
    this.entrada.tactil.agachar = false;
    for (const b of this.raiz.querySelectorAll('.boton')) b.classList.remove('pulsado');
  }

  private dibujarJoystick(ox: number, oy: number, px: number, py: number, activo: boolean, correr = false): void {
    this.base.classList.toggle('activo', activo);
    this.palo.classList.toggle('activo', activo);
    this.palo.classList.toggle('correr', correr);
    if (!activo) return;
    this.base.style.left = `${ox}px`; this.base.style.top = `${oy}px`;
    this.palo.style.left = `${ox + px}px`; this.palo.style.top = `${oy + py}px`;
  }

  private enlazarBoton(el: HTMLElement): void {
    const quien = el.dataset.boton;
    let id: number | null = null;
    const liberar = () => {
      if (id === null) return;
      id = null;
      el.classList.remove('pulsado');
      if (quien === 'agachar') this.entrada.tactil.agachar = false;
    };
    el.addEventListener('pointerdown', (e) => {
      if (id !== null) return;
      e.preventDefault();
      id = e.pointerId;
      el.setPointerCapture?.(e.pointerId);
      el.classList.add('pulsado');
      this.raiz.classList.add('usado');
      if (quien === 'saltar') this.entrada.pedirSalto();
      else this.entrada.tactil.agachar = true;
    });
    const fin = (e: PointerEvent) => { if (e.pointerId === id) liberar(); };
    el.addEventListener('pointerup', fin);
    el.addEventListener('pointercancel', fin);
    el.addEventListener('lostpointercapture', fin);
  }
}
