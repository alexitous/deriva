// Proyectiles de los drones: fondo fijo reutilizable. Vuelan en línea recta, chocan con el
// nivel (MundoRayos) y con el jugador (cilindro vertical) y hacen un daño de área pequeño.
// Se detecta el impacto sobre todo el segmento recorrido en el paso: no hay túnel a ninguna velocidad.

import type { Vec3 } from '../../nivel/tipos';
import type { MundoRayos } from '../armas/rayos';
import type { ColaEventos } from '../tipos';
import { ALTURA_JUGADOR } from './dron';
import type { EventoEnemigo, JugadorObjetivo } from './tipos';

export const MAX_PROYECTILES = 24;

export class Proyectil {
  activo = false;
  id = 0;
  /** Dron que lo disparó. */
  origen = 0;
  readonly pos: Vec3 = [0, 0, 0];
  /** Dirección unitaria. */
  readonly dir: Vec3 = [0, 0, -1];
  velocidad = 0;
  radio = 0.15;
  dano = 0;
  radioArea = 1;
  /** Segundos de vida que le quedan. */
  vida = 0;
}

export interface ParamsProyectil {
  velocidad: number;
  radio: number;
  dano: number;
  radioArea: number;
  vida: number;
}

export class Proyectiles {
  readonly lista: readonly Proyectil[];
  private siguienteId = 1;
  private readonly normal: Vec3 = [0, 0, 0];
  private readonly origenGolpe: Vec3 = [0, 0, 0];

  constructor(
    private readonly mundo: MundoRayos,
    private readonly eventos: ColaEventos<EventoEnemigo>,
    cuantos = MAX_PROYECTILES,
  ) {
    const l: Proyectil[] = [];
    for (let i = 0; i < cuantos; i++) l.push(new Proyectil());
    this.lista = l;
  }

  get activos(): number {
    let n = 0;
    for (const p of this.lista) if (p.activo) n++;
    return n;
  }

  /** Lanza un proyectil de `origen` hacia `dir` (no hace falta normalizar). Devuelve null si el fondo está lleno. */
  disparar(origen: number, pos: Vec3, dir: Vec3, prm: ParamsProyectil): Proyectil | null {
    let p: Proyectil | null = null;
    for (const q of this.lista) {
      if (!q.activo) {
        p = q;
        break;
      }
    }
    if (!p) return null;
    const l = Math.hypot(dir[0], dir[1], dir[2]) || 1;
    p.activo = true;
    p.id = this.siguienteId++;
    p.origen = origen;
    p.pos[0] = pos[0];
    p.pos[1] = pos[1];
    p.pos[2] = pos[2];
    p.dir[0] = dir[0] / l;
    p.dir[1] = dir[1] / l;
    p.dir[2] = dir[2] / l;
    p.velocidad = prm.velocidad;
    p.radio = prm.radio;
    p.dano = prm.dano;
    p.radioArea = prm.radioArea;
    p.vida = prm.vida;
    this.eventos.emitir({
      tipo: 'proyectil_disparo', id: p.id, origen, pos: [pos[0], pos[1], pos[2]],
      dir: [p.dir[0], p.dir[1], p.dir[2]], velocidad: prm.velocidad,
    });
    return p;
  }

  paso(dt: number, jugador: JugadorObjetivo): void {
    for (const p of this.lista) if (p.activo) this.avanzar(p, dt, jugador);
  }

  /** Libera todos los proyectiles sin eventos y reinicia los identificadores. */
  reiniciar(): void {
    for (const p of this.lista) p.activo = false;
    this.siguienteId = 1;
  }

  private avanzar(p: Proyectil, dt: number, j: JugadorObjetivo): void {
    p.vida -= dt;
    const largo = p.velocidad * dt;
    const nivel = this.mundo.lanzarNivel(p.pos, p.dir, largo);
    const tNivel = nivel ? nivel.dist : largo;
    const tJug = this.cortaJugador(p, j, tNivel);
    if (tJug >= 0) {
      p.pos[0] += p.dir[0] * tJug;
      p.pos[1] += p.dir[1] * tJug;
      p.pos[2] += p.dir[2] * tJug;
      this.normal[0] = -p.dir[0];
      this.normal[1] = -p.dir[1];
      this.normal[2] = -p.dir[2];
      // Impacto directo: daño completo.
      this.explotar(p, j, 'jugador', true);
      return;
    }
    if (nivel) {
      p.pos[0] = nivel.punto[0];
      p.pos[1] = nivel.punto[1];
      p.pos[2] = nivel.punto[2];
      this.normal[0] = nivel.normal[0];
      this.normal[1] = nivel.normal[1];
      this.normal[2] = nivel.normal[2];
      this.explotar(p, j, 'nivel', false);
      return;
    }
    p.pos[0] += p.dir[0] * largo;
    p.pos[1] += p.dir[1] * largo;
    p.pos[2] += p.dir[2] * largo;
    if (p.vida <= 0) p.activo = false; // se disipa sin efecto
  }

  /**
   * Distancia a lo largo del segmento (0..max) a la que el proyectil entra en el cilindro del
   * jugador, o -1 si no lo toca. Primero en planta (círculo) y luego se comprueba la altura.
   */
  private cortaJugador(p: Proyectil, j: JugadorObjetivo, max: number): number {
    const R = j.radio + p.radio;
    const mx = p.pos[0] - j.pos[0];
    const mz = p.pos[2] - j.pos[2];
    const a = p.dir[0] * p.dir[0] + p.dir[2] * p.dir[2];
    const c = mx * mx + mz * mz - R * R;
    let t: number;
    if (c <= 0) {
      t = 0; // ya está dentro en planta
    } else {
      if (a < 1e-9) return -1;
      const b = mx * p.dir[0] + mz * p.dir[2];
      if (b >= 0) return -1;
      const disc = b * b - a * c;
      if (disc < 0) return -1;
      t = (-b - Math.sqrt(disc)) / a;
      if (t > max) return -1;
    }
    const y = p.pos[1] + p.dir[1] * t;
    const alto = j.altura ?? ALTURA_JUGADOR;
    return y >= j.pos[1] - p.radio && y <= j.pos[1] + alto + p.radio ? t : -1;
  }

  /** Impacto en `p.pos`: daño al jugador (completo si es directo, con caída si es de área). */
  private explotar(p: Proyectil, j: JugadorObjetivo, objetivo: 'jugador' | 'nivel', directo: boolean): void {
    let dano = 0;
    if (directo) {
      dano = p.dano;
    } else {
      // Distancia del punto a la superficie del cilindro del jugador.
      const alto = j.altura ?? ALTURA_JUGADOR;
      const dh = Math.max(0, Math.hypot(p.pos[0] - j.pos[0], p.pos[2] - j.pos[2]) - j.radio);
      const dy = p.pos[1] < j.pos[1] ? j.pos[1] - p.pos[1] : p.pos[1] > j.pos[1] + alto ? p.pos[1] - j.pos[1] - alto : 0;
      const d = Math.hypot(dh, dy);
      if (d < p.radioArea) dano = p.dano * (1 - 0.6 * (d / p.radioArea));
    }
    if (dano > 0) {
      // El golpe se indica como venido de atrás en la trayectoria (para el indicador de daño).
      const o = this.origenGolpe;
      o[0] = p.pos[0] - p.dir[0] * 1.5;
      o[1] = p.pos[1] - p.dir[1] * 1.5;
      o[2] = p.pos[2] - p.dir[2] * 1.5;
      j.recibirDano(dano, o);
    }
    p.activo = false;
    this.eventos.emitir({
      tipo: 'proyectil_impacto', id: p.id, pos: [p.pos[0], p.pos[1], p.pos[2]],
      normal: [this.normal[0], this.normal[1], this.normal[2]], objetivo, dano,
    });
  }
}
