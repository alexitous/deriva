// Gestor de enemigos: huecos preasignados, campo de flujo compartido y separación entre drones.

import type { Vec3 } from '../../nivel/tipos';
import { Azar } from '../azar';
import { MundoRayos } from '../armas/rayos';
import { ENEMIGOS, type TipoEnemigo } from '../datos/enemigos';
import { CampoFlujo } from '../nav/flujo';
import { Rejilla, type NivelNav } from '../nav/rejilla';
import { ColaEventos } from '../tipos';
import { perfil } from '../perfil';
import { Coloso } from './coloso';
import { Dron, type ContextoDron, type Navegacion } from './dron';
import { Escupidor } from './escupidor';
import { Proyectiles } from './proyectiles';
import { Reptador } from './reptador';
import type { EventoEnemigo, JugadorObjetivo } from './tipos';

export const MAX_ACTIVOS = 15;

// Bloques del perfil de CPU (`window.lab.perfil()`).
const B_FLUJO = perfil.bloque('sim.navegacion');
const B_DRONES = perfil.bloque('sim.drones');
const B_SEPARAR = perfil.bloque('sim.separacion');
const B_PROYECTILES = perfil.bloque('sim.proyectiles');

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
  /** Drones que ocupan sitio al empezar el paso, en el orden de `drones` (ninguno empieza a ocupar dentro del paso). */
  private readonly listaOcupantes: Dron[] = [];
  /** Posición de cada ocupante al empezar cada vuelta de la separación. */
  private readonly antesX: Float64Array;
  private readonly antesZ: Float64Array;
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
    this.antesX = new Float64Array(d.length);
    this.antesZ = new Float64Array(d.length);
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

  /**
   * Drones que ocupaban sitio al empezar el paso en curso, en el mismo orden que `drones` (para
   * separarse sin recorrer los 45 huecos). Quien lo recorra debe seguir mirando `ocupa`.
   */
  get ocupantes(): readonly Dron[] {
    return this.listaOcupantes;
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
    let t = perfil.ahora();
    const oc = this.listaOcupantes;
    oc.length = 0;
    for (const d of this.drones) if (d.ocupa) oc.push(d);
    // Solo se recalculan los campos de flujo cuyo radio tiene algún dron; al despertar uno
    // dormido se fuerza el recálculo para no usar un campo viejo.
    for (const n of this.navs) n.usos = 0;
    for (const d of oc) this.navPara(d).usos++;
    for (const n of this.navs) {
      if (n.usos > 0) {
        if (!n.activo) n.flujo.forzar();
        n.flujo.actualizar(dt, jugador.pos[0], jugador.pos[2]);
      }
      n.activo = n.usos > 0;
    }
    B_FLUJO.sumar(t);
    t = perfil.ahora();
    for (const d of this.drones) if (d.estado !== 'inactivo') d.paso(dt, jugador, this);
    B_DRONES.sumar(t);
    t = perfil.ahora();
    this.separar(jugador);
    B_SEPARAR.sumar(t);
    t = perfil.ahora();
    this.proyectiles.paso(dt, jugador);
    B_PROYECTILES.sumar(t);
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
    this.listaOcupantes.length = 0;
  }

  private navPara(d: Dron): NavRadio {
    for (const n of this.navs) if (n.rejilla === d.nav) return n;
    return this.navs[0];
  }

  /** Separación dura: ningún par de drones ni dron-jugador se solapa (salvo lo que impidan las paredes). */
  private separar(jugador: JugadorObjetivo): void {
    // Solo los que ocupan sitio, en el orden de `drones`: los mismos pares en el mismo orden que
    // recorriendo todos los huecos (ninguno deja de ocupar sitio aquí dentro).
    const ds = this.listaOcupantes;
    const n = ds.length;
    for (let it = 0; it < 8; it++) {
      let algo = false;
      for (let i = 0; i < n; i++) { this.antesX[i] = ds[i].pos[0]; this.antesZ[i] = ds[i].pos[2]; }
      for (let i = 0; i < n; i++) {
        const a = ds[i];
        const pa = a.pos;
        const ra = a.radio;
        for (let j = i + 1; j < n; j++) {
          const b = ds[j];
          const pb = b.pos;
          let ex = pb[0] - pa[0];
          let ez = pb[2] - pa[2];
          const rb = b.radio;
          const R = ra + rb;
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
          const ma = ra * ra;
          const mb = rb * rb;
          const k = (R - dist) / dist;
          const wa = mb / (ma + mb);
          const wb = ma / (ma + mb);
          pa[0] -= ex * k * wa;
          pa[2] -= ez * k * wa;
          pb[0] += ex * k * wb;
          pb[2] += ez * k * wb;
          algo = true;
        }
        // Tampoco se meten dentro del jugador.
        const ex = pa[0] - jugador.pos[0];
        const ez = pa[2] - jugador.pos[2];
        const R = ra + jugador.radio;
        const q = ex * ex + ez * ez;
        if (q < R * R && q > 1e-12) {
          const dist = Math.sqrt(q);
          const k = (R - dist) / dist;
          pa[0] += ex * k;
          pa[2] += ez * k;
          algo = true;
        }
      }
      // Solo hace falta volver a asentar a los que se han movido en esta vuelta (los demás ya lo están).
      for (let i = 0; i < n; i++) {
        const p = ds[i].pos;
        if (it > 0 && p[0] === this.antesX[i] && p[2] === this.antesZ[i]) continue;
        this.contenerEnSuelo(ds[i]);
      }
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
