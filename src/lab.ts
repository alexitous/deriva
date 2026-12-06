import type { EntradaTecladoRaton } from './entrada/entrada';
import type { Jugador } from './jugador/jugador';
import type { Vista } from './vista/vista';

export interface EstadoLab {
  pos: [number, number, number];
  yaw: number;
  pitch: number;
  enSuelo: boolean;
  drawCalls: number;
  triangulos: number;
  fps: number;
}

export interface Lab {
  ready: boolean;
  step(dt: number, n: number, render?: boolean): void;
  look(yaw: number, pitch: number): void;
  move(x: number, z: number): void;
  teleport(x: number, y: number, z: number): void;
  reset(): void;
  state(): EstadoLab;
}

declare global {
  interface Window { lab: Lab }
}

interface Deps {
  jugador: Jugador;
  entrada: EntradaTecladoRaton;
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
        enSuelo: d.jugador.enSuelo,
        drawCalls: i.llamadas,
        triangulos: i.triangulos,
        fps: d.fps(),
      };
    },
  };
}
