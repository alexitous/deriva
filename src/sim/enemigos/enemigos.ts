// Gestor de enemigos: huecos preasignados, campo de flujo compartido y separación entre drones.

import type { Vec3 } from '../../nivel/tipos';
import { Azar } from '../azar';
import { MundoRayos } from '../armas/rayos';
import { ENEMIGOS, type TipoEnemigo } from '../datos/enemigos';
import { CampoFlujo } from '../nav/flujo';
import { Rejilla, type NivelNav } from '../nav/rejilla';
import { ColaEventos } from '../tipos';
import { Coloso } from './coloso';
import { Dron, type ContextoDron, type Navegacion } from './dron';
import { Escupidor } from './escupidor';
import { Proyectiles } from './proyectiles';
import { Reptador } from './reptador';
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

/** Rejilla y campo de flujo de un radio de agente, con el recuento de drones que los usan. */
class NavRadio implements Navegacion {
  readonly flujo: CampoFlujo;
  /** Drones ocupando sitio con este radio en el paso en curso. */
  usos = 0;
  /** Estaba en uso en el paso anterior (para forzar un recálculo al despertar). */
  activo = false;
  constructor(
    readonly radio: number,
    readonly rejilla: Rejilla,
    intervalo: number,
  ) {
    this.flujo = new CampoFlujo(rejilla, intervalo);
  }
}

type Fabrica = () => Dron;
const FABRICAS: Readonly<Record<TipoEnemigo, Fabrica>> = {
  reptador: () => new Reptador(),
  escupidor: () => new Escupidor(),
  coloso: () => new Coloso(),
};
const TIPOS: readonly TipoEnemigo[] = ['reptador', 'escupidor', 'coloso'];

export class GestorEnemigos implements ContextoDron {
  /** Rejilla y flujo del reptador (la rejilla de referencia para puntos de aparición, etc.). */
  readonly rejilla: Rejilla;
  readonly flujo: CampoFlujo;
  readonly eventos = new ColaEventos<EventoEnemigo>();
  readonly proyectiles: Proyectiles;
  azar: Azar;
  /**
   * Todos los cuerpos preasignados: `maxActivos` por tipo (reptadores, luego escupidores, luego
   * colosos). Solo `maxActivos` pueden estar ocupados a la vez en total. Para la vista: dibuja
   * los que no estén `inactivo`.
   */
  readonly drones: readonly Dron[];
  readonly maxActivos: number;

  private readonly semilla: number;
  private readonly nivel: NivelNav;
  private readonly celda: number | undefined;
  private readonly intervalo: number;
  private readonly navs: NavRadio[] = [];
  private readonly listaVivos: Dron[] = [];
  private siguienteId = 1;

  constructor(nivel: NivelNav, op: OpcionesGestor = {}) {
    this.semilla = op.semilla ?? 1;
    this.azar = new Azar(this.semilla);
    this.maxActivos = op.maxActivos ?? MAX_ACTIVOS;
    this.nivel = nivel;
    this.celda = op.celda;
    this.intervalo = op.intervaloFlujo ?? 0.25;
    // Una rejilla por radio distinto: el reptador siempre, las demás se crean al hacer falta
    // (en el constructor, para no pagar su coste en mitad de la partida).
    const d: Dron[] = [];
    for (const t of TIPOS) {
      this.navegacion(ENEMIGOS[t].radio);
      for (let i = 0; i < this.maxActivos; i++) d.push(FABRICAS[t]());
    }
    this.drones = d;
    const n0 = this.navs[0];
    this.rejilla = n0.rejilla;
    this.flujo = n0.flujo;
    this.proyectiles = new Proyectiles(new MundoRayos(nivel.colisiones), this.eventos);
  }

  /** Rejilla y flujo para agentes de ese radio; los radios iguales comparten la misma. */
  navegacion(radio: number): Navegacion {
    for (const n of this.navs) if (Math.abs(n.radio - radio) < 1e-9) return n;
    const n = new NavRadio(
      radio, new Rejilla(this.nivel, { radio, altura: this.alturaPara(radio), celda: this.celda }), this.intervalo,
    );
    this.navs.push(n);
    return n;
  }

  /** Altura de agente de las rejillas: la mayor entre los tipos que usan ese radio. */
  private alturaPara(radio: number): number {
    let h = 0;
    for (const t of TIPOS) if (Math.abs(ENEMIGOS[t].radio - radio) < 1e-9) h = Math.max(h, ENEMIGOS[t].altura);
    return h || ENEMIGOS.reptador.altura;
  }

  /** Drones que cuentan como objetivo. El array se reutiliza: no lo guardes entre pasos. */
  get vivos(): readonly Dron[] {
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
  aparecer(tipo: TipoEnemigo, pos: Vec3): Dron | null {
    if (!ENEMIGOS[tipo].implementado) throw new Error(`Enemigo sin implementar: ${tipo}`);
    if (this.activos >= this.maxActivos) return null;
    const libre = this.drones.find((d) => d.tipo === tipo && d.estado === 'inactivo');
    if (!libre) return null;
    libre.activar(this.siguienteId++, pos[0], pos[1], pos[2], this);
    this.rehacerVivos();
    return libre;
  }

  /** Un paso de simulación de todos los enemigos. */
  paso(dt: number, jugador: JugadorObjetivo): void {
    // Solo se recalculan los campos de flujo cuyo radio tiene algún dron; al despertar uno
    // dormido se fuerza el recálculo para no usar un campo viejo.
    for (const n of this.navs) n.usos = 0;
    for (const d of this.drones) if (d.ocupa) this.navPara(d).usos++;
    for (const n of this.navs) {
      if (n.usos > 0) {
        if (!n.activo) n.flujo.forzar();
        n.flujo.actualizar(dt, jugador.pos[0], jugador.pos[2]);
      }
      n.activo = n.usos > 0;
    }
    for (const d of this.drones) d.paso(dt, jugador, this);
    this.separar(jugador);
    this.proyectiles.paso(dt, jugador);
    this.rehacerVivos();
  }

  /** Libera todos los huecos, vacía eventos y vuelve a la semilla inicial. */
  reiniciar(): void {
    for (const d of this.drones) d.desactivar();
    this.eventos.vaciar();
    for (const n of this.navs) {
      n.flujo.reiniciar();
      n.usos = 0;
      n.activo = false;
    }
    this.proyectiles.reiniciar();
    this.azar = new Azar(this.semilla);
    this.siguienteId = 1;
    this.listaVivos.length = 0;
  }

  private navPara(d: Dron): NavRadio {
    for (const n of this.navs) if (n.rejilla === d.nav) return n;
    return this.navs[0];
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
          // Reparto por masa (∝ radio²): el coloso apenas se mueve y los pequeños ceden.
          const ma = a.radio * a.radio;
          const mb = b.radio * b.radio;
          const k = (R - dist) / dist;
          const wa = mb / (ma + mb);
          const wb = ma / (ma + mb);
          a.pos[0] -= ex * k * wa;
          a.pos[2] -= ez * k * wa;
          b.pos[0] += ex * k * wb;
          b.pos[2] += ez * k * wb;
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
  private contenerEnSuelo(d: Dron): void {
    const r = d.nav;
    if (r.sueloEn(d.pos[0], d.pos[2]) === -Infinity) {
      // Empujado fuera del suelo: volver a la celda transitable más cercana.
      const c = r.transitableCercana(r.indice(d.pos[0], d.pos[2]), 3);
      if (c >= 0) {
        d.pos[0] = r.centroX(c);
        d.pos[2] = r.centroZ(c);
      }
    }
    d.asentar();
  }

  private rehacerVivos(): void {
    const l = this.listaVivos;
    l.length = 0;
    for (const d of this.drones) if (d.vivo) l.push(d);
  }
}
