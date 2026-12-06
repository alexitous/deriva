import type { EntradaJugador } from './entrada/entrada';
import type { Tactil, TipoToque } from './entrada/tactil';
import type { Jugador } from './jugador/jugador';
import type { Vista } from './vista/vista';

export interface EstadoLab {
  pos: [number, number, number];
  yaw: number;
  pitch: number;
  ojos: [number, number, number];
  enSuelo: boolean;
  agachado: boolean;
  corriendo: boolean;
  /** Velocidad horizontal real, m/s. */
  vel: number;
  /** Entrada de movimiento que ve el jugador (suma de todas las fuentes). */
  mover: { x: number; z: number };
  drawCalls: number;
  triangulos: number;
  fps: number;
}

export interface Lab {
  ready: boolean;
  step(dt: number, n: number, render?: boolean): void;
  look(yaw: number, pitch: number): void;
  move(x: number, z: number): void;
  jump(): void;
  crouch(activo: boolean): void;
  run(activo: boolean): void;
  /** Simula un puntero táctil en píxeles CSS. Devuelve false si no hay controles táctiles. */
  touch(tipo: TipoToque, id: number, x: number, y: number): boolean;
  teleport(x: number, y: number, z: number): void;
  reset(): void;
  state(): EstadoLab;
}

declare global {
  interface Window { lab: Lab }
}

interface Deps {
  jugador: Jugador;
  entrada: EntradaJugador;
  tactil: Tactil | null;
  vista: Vista;
  avanzar(dt: number): void;
  dibujar(): void;
  reiniciar(): void;
  fps(): number;
}

/** Ganchos de prueba. `move`: x +1 derecha, z +1 adelante. */
export function instalarLab(d: Deps): void {
  window.lab = {
    ready: true,
    step(dt, n, render = true) {
      for (let i = 0; i < n; i++) d.avanzar(dt);
      if (render) d.dibujar();
    },
    look(yaw, pitch) {
      d.entrada.yaw = yaw;
      d.entrada.pitch = pitch;
      d.jugador.yaw = yaw;
      d.jugador.pitch = pitch;
    },
    move(x, z) {
      d.entrada.manual.x = x;
      d.entrada.manual.z = z;
    },
    jump() {
      d.entrada.pedirSalto();
    },
    crouch(activo) {
      d.entrada.manual.agachar = activo;
    },
    run(activo) {
      d.entrada.manual.correr = activo;
    },
    touch(tipo, id, x, y) {
      if (!d.tactil) return false;
      d.tactil.toque(tipo, id, x, y);
      return true;
    },
    teleport(x, y, z) {
      d.jugador.teletransportar(x, y, z);
    },
    reset() {
      d.reiniciar();
    },
    state() {
      const i = d.vista.info();
      return {
        pos: d.jugador.pos,
        yaw: d.jugador.yaw,
        pitch: d.jugador.pitch,
        ojos: d.jugador.ojos,
        enSuelo: d.jugador.enSuelo,
        agachado: d.jugador.agachado,
        corriendo: d.jugador.corriendo,
        vel: d.jugador.vel,
        mover: d.entrada.mover,
        drawCalls: i.llamadas,
        triangulos: i.triangulos,
        fps: d.fps(),
      };
    },
  };
}
