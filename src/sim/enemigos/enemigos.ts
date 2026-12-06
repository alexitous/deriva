// Gestor de enemigos: huecos preasignados, campo de flujo compartido y separación entre drones.

import type { Vec3 } from '../../nivel/tipos';
import { Azar } from '../azar';
import { ENEMIGOS, type TipoEnemigo } from '../datos/enemigos';
import { CampoFlujo } from '../nav/flujo';
import { Rejilla, type NivelNav } from '../nav/rejilla';
import { ColaEventos } from '../tipos';
import { Reptador, type ContextoDron } from './reptador';
import type { EventoEnemigo, JugadorObjetivo } from './tipos';

export const MAX_ACTIVOS = 15;

export interface OpcionesGestor {
  semilla?: number;
  /** Huecos disponibles (por defecto 15). */
  maxActivos?: number;
  /** Mínimo de segundos entre recálculos del campo de flujo (por defecto 0,25). */
  intervaloFlujo?: number;
  /** Lado de celda de la rejilla, m (por defecto 0,4). */
  celda?: number;
}

export class GestorEnemigos implements ContextoDron {
  readonly rejilla: Rejilla;
  readonly flujo: CampoFlujo;
  readonly eventos = new ColaEventos<EventoEnemigo>();
  azar: Azar;
  /** Todos los huecos, también los libres y los que están muriendo (para la vista). */
  readonly drones: readonly Reptador[];
  readonly maxActivos: number;

  private readonly semilla: number;
  private readonly listaVivos: Reptador[] = [];
  private siguienteId = 1;

  constructor(nivel: NivelNav, op: OpcionesGestor = {}) {
    this.semilla = op.semilla ?? 1;
    this.azar = new Azar(this.semilla);
    this.maxActivos = op.maxActivos ?? MAX_ACTIVOS;
    // Una sola rejilla para el reptador; los otros tipos tendrán la suya cuando existan.
    const r = ENEMIGOS.reptador;
    this.rejilla = new Rejilla(nivel, { radio: r.radio, altura: r.altura, celda: op.celda });
    this.flujo = new CampoFlujo(this.rejilla, op.intervaloFlujo ?? 0.25);
    const d: Reptador[] = [];
    for (let i = 0; i < this.maxActivos; i++) d.push(new Reptador());
    this.drones = d;
  }

  /** Drones que cuentan como objetivo. El array se reutiliza: no lo guardes entre pasos. */
  get vivos(): readonly Reptador[] {
    return this.listaVivos;
  }

  /** Huecos ocupados (vivos o muriendo). */
  get activos(): number {
    let n = 0;
    for (const d of this.drones) if (d.estado !== 'inactivo') n++;
    return n;
  }

  /**
   * Crea un enemigo en `pos` (pies). Devuelve null si no queda hueco libre.
   * Lanza un error si el tipo aún no está implementado.
   */
  aparecer(tipo: TipoEnemigo, pos: Vec3): Reptador | null {
    if (!ENEMIGOS[tipo].implementado) throw new Error(`Enemigo sin implementar: ${tipo}`);
    const libre = this.drones.find((d) => d.estado === 'inactivo');
    if (!libre) return null;
    libre.activar(this.siguienteId++, tipo, pos[0], pos[1], pos[2], this);
    this.rehacerVivos();
    return libre;
  }

  /** Un paso de simulación de todos los enemigos. */
  paso(dt: number, jugador: JugadorObjetivo): void {
    this.flujo.actualizar(dt, jugador.pos[0], jugador.pos[2]);
    for (const d of this.drones) d.paso(dt, jugador, this);
    this.separar(jugador);
    this.rehacerVivos();
  }

  /** Libera todos los huecos, vacía eventos y vuelve a la semilla inicial. */
  reiniciar(): void {
    for (const d of this.drones) d.desactivar();
    this.eventos.vaciar();
    this.flujo.reiniciar();
    this.azar = new Azar(this.semilla);
    this.siguienteId = 1;
    this.listaVivos.length = 0;
  }

  /** Separación dura: ningún par de drones ni dron-jugador se solapa (salvo lo que impidan las paredes). */
  private separar(jugador: JugadorObjetivo): void {
    const ds = this.drones;
    const n = ds.length;
    for (let it = 0; it < 8; it++) {
      let algo = false;
      for (let i = 0; i < n; i++) {
        const a = ds[i];
        if (!a.ocupa) continue;
        for (let j = i + 1; j < n; j++) {
          const b = ds[j];
          if (!b.ocupa) continue;
          let ex = b.pos[0] - a.pos[0];
          let ez = b.pos[2] - a.pos[2];
          const R = a.radio + b.radio;
          let q = ex * ex + ez * ez;
          if (q >= R * R) continue;
          if (q < 1e-12) {
            // Coinciden: dirección al azar (con semilla).
            const ang = this.azar.entre(0, Math.PI * 2);
            ex = Math.cos(ang) * 1e-3;
            ez = Math.sin(ang) * 1e-3;
            q = ex * ex + ez * ez;
          }
          const dist = Math.sqrt(q);
          const k = (R - dist) / dist / 2;
          a.pos[0] -= ex * k;
          a.pos[2] -= ez * k;
          b.pos[0] += ex * k;
          b.pos[2] += ez * k;
          algo = true;
        }
        // Tampoco se meten dentro del jugador.
        const ex = a.pos[0] - jugador.pos[0];
        const ez = a.pos[2] - jugador.pos[2];
        const R = a.radio + jugador.radio;
        const q = ex * ex + ez * ez;
        if (q < R * R && q > 1e-12) {
          const dist = Math.sqrt(q);
          const k = (R - dist) / dist;
          a.pos[0] += ex * k;
          a.pos[2] += ez * k;
          algo = true;
        }
      }
      for (const d of ds) if (d.ocupa) this.contenerEnSuelo(d);
      if (!algo) break;
    }
  }

  /** Tras empujar, vuelve a sacar de las paredes y evita quedar sobre un hueco del suelo. */
  private contenerEnSuelo(d: Reptador): void {
    if (this.rejilla.sueloEn(d.pos[0], d.pos[2]) === -Infinity) {
      // Empujado fuera del suelo: volver a la celda transitable más cercana.
      const c = this.rejilla.transitableCercana(this.rejilla.indice(d.pos[0], d.pos[2]), 3);
      if (c >= 0) {
        d.pos[0] = this.rejilla.centroX(c);
        d.pos[2] = this.rejilla.centroZ(c);
      }
    }
    d.asentar(this);
  }

  private rehacerVivos(): void {
    const l = this.listaVivos;
    l.length = 0;
    for (const d of this.drones) if (d.vivo) l.push(d);
  }
}
