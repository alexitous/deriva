// Marcha procedural del reptador: trípode alterno con pies clavados en el mundo.
// Lógica pura (sin three): el dron se describe con su posición, su orientación y su escala, y los pies
// con su posición en el mundo. Un pie apoyado no se mueve; cuando el cuerpo lo deja atrás más de
// media zancada, su trípode entero se levanta y vuelve a posarse por delante del punto neutro.
// La zancada crece con la velocidad real (hasta el límite que dejan las articulaciones) y la
// duración del vuelo se acorta con ella: la cadencia sale sola de la velocidad.

export type V3 = [number, number, number];

/** Raíz del dron: pies en el suelo bajo el centro del cuerpo; `yaw` como el de three (0 mira a -Z). */
export interface Raiz {
  x: number;
  y: number;
  z: number;
  yaw: number;
}

export interface ConfigMarcha {
  /** Punto neutro de cada pie (x, z) en el espacio del modelo, sin escala. */
  neutros: readonly (readonly [number, number])[];
  /** Escala con la que se dibuja el modelo. */
  escala: number;
  /** Zancada máxima en el mundo, m (la que dejan los rangos de las articulaciones). */
  zancadaMax: number;
  /** Los dos trípodes (índices de pata). */
  grupos: readonly [readonly number[], readonly number[]];
  /**
   * Ritmo (opcional; por defecto el del reptador): zancada = `base`·escala + `porVel`·v, vuelo entre
   * `vueloMin` y `vueloMax` s y altura del paso entre `altoMin` y `altoMax` (·escala).
   */
  ritmo?: Partial<RitmoMarcha>;
}

export interface RitmoMarcha {
  base: number;
  porVel: number;
  vueloMin: number;
  vueloMax: number;
  altoMin: number;
  altoMax: number;
  /** Fracción de la zancada por delante del neutro a la que se posa el pie. */
  adelanto: number;
  /**
   * Peso del error lateral (perpendicular a donde mira el dron) frente al longitudinal: con más de 1
   * el pie da antes el paso cuando se queda de lado (piernas sin giro de cadera, como el coloso) y se
   * posa menos de lado al andar de costado.
   */
  pesoLateral: number;
}

export interface Pie {
  pos: V3;
  apoyado: boolean;
  /** Vuelo: tiempo transcurrido, duración y punto de despegue. */
  t: number;
  dur: number;
  desde: V3;
  /** Altura máxima del vuelo, m. */
  alto: number;
}

/** Duración mínima y máxima del vuelo de un pie, s. */
export const VUELO_MIN = 0.034;
export const VUELO_MAX = 0.2;
/** Fracción de la zancada por delante del neutro a la que se posa el pie. */
const ADELANTO = 0.5;
/** Ritmo del reptador (el de siempre). */
export const RITMO_REPTADOR: RitmoMarcha = { base: 0.05, porVel: 0.09, vueloMin: VUELO_MIN, vueloMax: VUELO_MAX, altoMin: 0.03, altoMax: 0.06, adelanto: ADELANTO, pesoLateral: 1 };

const clamp = (x: number, a: number, b: number) => (x < a ? a : x > b ? b : x);
const suave = (x: number) => x * x * (3 - 2 * x);

/** Zancada (m) para una velocidad (m/s): crece con ella hasta `max`. */
export function zancada(v: number, escala: number, max: number, r: RitmoMarcha = RITMO_REPTADOR): number {
  return Math.min(max, r.base * escala + r.porVel * Math.max(0, v));
}

/**
 * Duración del vuelo para una zancada y una velocidad: como mucho el tiempo de apoyo (así el otro
 * trípode cabe en él) y entre `VUELO_MIN` y `VUELO_MAX`.
 */
export function duracionVuelo(s: number, v: number, r: RitmoMarcha = RITMO_REPTADOR): number {
  return clamp(s / Math.max(v, 1e-3), r.vueloMin, r.vueloMax);
}

export class Marcha {
  readonly pies: Pie[];
  /** Pies que se han posado en el último `paso` (para el evento de pisada). */
  readonly posados: number[] = [];
  /** Pasos (despegues de un trípode) desde que se colocó: sirve para medir la cadencia. */
  pasos = 0;
  /** Trípode en el aire (0 o 1), o -1, y su progreso (0-1). */
  grupoEnVuelo = -1;
  progreso = 0;
  private readonly neutro: V3 = [0, 0, 0];
  readonly ritmo: RitmoMarcha;

  constructor(private readonly cfg: ConfigMarcha) {
    this.ritmo = { ...RITMO_REPTADOR, ...cfg.ritmo };
    this.pies = cfg.neutros.map(() => ({ pos: [0, 0, 0], apoyado: true, t: 0, dur: 0, desde: [0, 0, 0], alto: 0 }));
  }

  /** Punto neutro del pie `i` en el mundo, en `out`. */
  neutroMundo(i: number, r: Raiz, out: V3): V3 {
    const ni = this.cfg.neutros[i];
    const nx = ni[0], nz = ni[1];
    const e = this.cfg.escala;
    const c = Math.cos(r.yaw), s = Math.sin(r.yaw);
    out[0] = r.x + (nx * c + nz * s) * e;
    out[1] = r.y;
    out[2] = r.z + (-nx * s + nz * c) * e;
    return out;
  }

  /**
   * Pide que el pie `i` dé un paso cuanto antes (la IK avisa de que se está quedando sin alcance por
   * la pose del cuerpo: embestida, giro brusco). Despega con su trípode en cuanto el otro esté apoyado.
   */
  pedirPaso(i: number): void {
    if (this.pies[i].apoyado) this.pedidos[this.cfg.grupos[0].includes(i) ? 0 : 1] = true;
  }
  private readonly pedidos = [false, false];

  /** Planta todos los pies en su punto neutro (al aparecer o tras un salto). */
  colocar(r: Raiz): void {
    this.pies.forEach((p, i) => {
      this.neutroMundo(i, r, p.pos);
      p.apoyado = true;
      p.t = 0;
    });
    this.grupoEnVuelo = -1;
    this.progreso = 0;
    this.yawPrevio = r.yaw;
    this.pedidos[0] = this.pedidos[1] = false;
  }

  /** Distancia horizontal del pie a su neutro dentro de `t` s si la raíz sigue a `vel`. */
  private error(i: number, r: Raiz, vel: readonly [number, number] = [0, 0], t = 0): number {
    const n = this.neutroMundo(i, r, this.neutro);
    const p = this.pies[i].pos;
    const ex = p[0] - n[0] - vel[0] * t, ez = p[2] - n[2] - vel[1] * t;
    const k = this.ritmo.pesoLateral;
    if (k === 1) return Math.hypot(ex, ez);
    // componentes respecto a la raíz: delante (-sin, -cos) y de lado (cos, -sin)
    const c = Math.cos(r.yaw), s = Math.sin(r.yaw);
    const lon = -ex * s - ez * c, lat = ex * c - ez * s;
    return Math.hypot(lon, lat * k);
  }

  /**
   * Avanza `dt` s. `vel` es la velocidad horizontal real de la raíz (m/s) y `suelo` la altura
   * donde se posan los pies.
   *
   * Cada pie se posa media zancada por delante de su neutro y despega cuando el cuerpo lo ha dejado
   * media zancada por detrás: pasa en el suelo el tiempo en que el cuerpo avanza una zancada.
   */
  paso(dt: number, r: Raiz, vel: readonly [number, number], suelo = r.y): void {
    this.posados.length = 0;
    if (!(dt > 0)) return;
    const cfg = this.cfg;
    const vLineal = Math.hypot(vel[0], vel[1]);
    const dx = vLineal > 1e-4 ? vel[0] / vLineal : 0, dz = vLineal > 1e-4 ? vel[1] / vLineal : 0;
    // Al girar, los pies también se quedan atrás: cuenta la velocidad tangencial del pie más lejano.
    const giro = this.yawPrevio === null ? 0 : Math.abs(envolverAng(r.yaw - this.yawPrevio)) / dt;
    this.yawPrevio = r.yaw;
    const v = vLineal + Math.min(giro, 20) * this.radioNeutro;
    const rt = this.ritmo;
    const S = zancada(v, cfg.escala, cfg.zancadaMax, rt);
    const n = this.neutro;

    const mitad = S * 0.5;
    const vuelo = duracionVuelo(S, v, rt);

    // 1. Pies en el aire: vuelan hacia el punto donde estará su neutro al posarse, más el adelanto.
    //    Si el otro trípode va a pasarse de media zancada antes de que este se pose, el vuelo se acorta.
    for (let g = 0; g < 2; g++) {
      const otro = 1 - g;
      let resto = Infinity;
      for (const i of cfg.grupos[g]) if (!this.pies[i].apoyado) resto = Math.min(resto, this.pies[i].dur - this.pies[i].t);
      if (resto === Infinity || v <= 0.05) continue;
      let r2 = resto;
      while (r2 > dt && this.errorGrupo(otro, r, vel, r2) > mitad) r2 *= 0.8;
      if (r2 < resto) for (const i of cfg.grupos[g]) if (!this.pies[i].apoyado) this.pies[i].dur -= resto - r2;
    }
    for (let i = 0; i < this.pies.length; i++) {
      const p = this.pies[i];
      if (p.apoyado) continue;
      p.t += dt;
      const k = clamp(p.t / p.dur, 0, 1);
      const resto = Math.max(0, p.dur - p.t);
      this.neutroMundo(i, r, n);
      let ax = dx * S * rt.adelanto, az = dz * S * rt.adelanto;
      if (rt.pesoLateral !== 1) {
        // el adelanto de lado se reduce en la misma proporción
        const c = Math.cos(r.yaw), sn = Math.sin(r.yaw);
        const lon = -ax * sn - az * c, lat = (ax * c - az * sn) / rt.pesoLateral;
        ax = -lon * sn + lat * c;
        az = -lon * c - lat * sn;
      }
      const lx = n[0] + vel[0] * resto + ax;
      const lz = n[2] + vel[1] * resto + az;
      if (k >= 1) {
        p.pos[0] = lx; p.pos[1] = suelo; p.pos[2] = lz;
        p.apoyado = true;
        this.posados.push(i);
        continue;
      }
      const s = suave(k);
      p.pos[0] = p.desde[0] + (lx - p.desde[0]) * s;
      p.pos[2] = p.desde[2] + (lz - p.desde[2]) * s;
      p.pos[1] = p.desde[1] + (suelo - p.desde[1]) * s + 4 * p.alto * k * (1 - k);
    }

    // 2. Despegues: un trípode entero y solo con el otro apoyado. Despega el que más se ha quedado
    //    atrás si va a pasar de media zancada en el próximo fotograma, o si el otro trípode pasaría de
    //    ella mientras este vuela. El vuelo dura lo justo para que el otro no se pase.
    if (this.grupoApoyado(0) && this.grupoApoyado(1)) {
      const errA = this.errorGrupo(0, r, vel, dt), errB = this.errorGrupo(1, r, vel, dt);
      const pedido = this.pedidos[0] ? 0 : this.pedidos[1] ? 1 : -1;
      const g: 0 | 1 = pedido === 0 ? 0 : pedido === 1 ? 1 : errA >= errB ? 0 : 1;
      const otro = 1 - g;
      const e1 = g === 0 ? errA : errB;
      let lanzar = false, dur = vuelo;
      if (pedido >= 0) {
        lanzar = true;
        dur = Math.min(vuelo, Math.max(0.12, rt.vueloMin));
      } else if (v > 0.05) {
        if (e1 > mitad || this.errorGrupo(otro, r, vel, vuelo) > mitad) {
          lanzar = true;
          while (dur > rt.vueloMin && this.errorGrupo(otro, r, vel, dur) > mitad) dur *= 0.8;
          dur = Math.max(rt.vueloMin, dur);
        }
      } else if (e1 > 0.03 * cfg.escala) {
        lanzar = true; // parado: recoloca los pies descolocados, un trípode cada vez
      }
      if (lanzar) {
        this.despegar(cfg.grupos[g], dur);
        this.pedidos[g] = false;
        this.pasos++;
      }
    }
    // Emergencia: un pie apoyado demasiado lejos no espera a su trípode.
    const lim = 0.5 * cfg.zancadaMax * 1.25;
    for (let i = 0; i < this.pies.length; i++) {
      if (this.pies[i].apoyado && this.error(i, r, vel, dt) > lim) this.despegar([i], rt.vueloMin);
    }

    // Estado para el balanceo del cuerpo.
    this.grupoEnVuelo = -1;
    this.progreso = 0;
    let menor = 2;
    for (let i = 0; i < this.pies.length; i++) {
      const p = this.pies[i];
      if (p.apoyado) continue;
      const k = p.t / p.dur;
      if (k < menor) { menor = k; this.grupoEnVuelo = cfg.grupos[0].includes(i) ? 0 : 1; this.progreso = clamp(k, 0, 1); }
    }
  }

  private yawPrevio: number | null = null;
  /** Distancia del centro al neutro más lejano, m (para la velocidad de giro; se calcula una vez). */
  private get radioNeutro(): number {
    if (this.radioNeutroCache < 0) {
      let m = 0;
      for (const [x, z] of this.cfg.neutros) m = Math.max(m, Math.hypot(x, z));
      this.radioNeutroCache = m * this.cfg.escala;
    }
    return this.radioNeutroCache;
  }
  private radioNeutroCache = -1;

  private grupoApoyado(g: number): boolean {
    for (const i of this.cfg.grupos[g]) if (!this.pies[i].apoyado) return false;
    return true;
  }

  private errorGrupo(g: number, r: Raiz, vel: readonly [number, number], t: number): number {
    let m = 0;
    for (const i of this.cfg.grupos[g]) if (this.pies[i].apoyado) m = Math.max(m, this.error(i, r, vel, t));
    return m;
  }

  private despegar(indices: readonly number[], dur: number): void {
    const e = this.cfg.escala;
    const rt = this.ritmo;
    for (const i of indices) {
      const p = this.pies[i];
      if (!p.apoyado) continue;
      p.apoyado = false;
      p.t = 0;
      p.dur = dur;
      p.desde[0] = p.pos[0]; p.desde[1] = p.pos[1]; p.desde[2] = p.pos[2];
      p.alto = clamp(rt.altoMin * e + 0.12 * dur, rt.altoMin * e, rt.altoMax * e);
    }
  }
}

function envolverAng(a: number): number {
  a = (a + Math.PI) % (2 * Math.PI);
  if (a < 0) a += 2 * Math.PI;
  return a - Math.PI;
}
