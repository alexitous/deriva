// Rejilla transitable en planta construida a partir de las cajas de colisión del nivel.
// Un solo piso: cada celda guarda la altura de su suelo (admite escalones pequeños).

import type { CajaColision, Vec3 } from '../../nivel/tipos';

export interface OpcionesRejilla {
  /** Lado de la celda, m. */
  celda?: number;
  /** Radio del agente que la usará, m. */
  radio: number;
  /** Altura del agente, m. */
  altura: number;
  /** Desnivel que el agente sube sin problema, m. */
  escalon?: number;
}

/** Datos mínimos del nivel que necesita la rejilla. */
export interface NivelNav {
  limites: { min: Vec3; max: Vec3 };
  colisiones: readonly CajaColision[];
  /** Si se da, su altura marca el suelo de referencia. */
  inicio?: { pos: Vec3 };
}

const SIN_SUELO = -Infinity;

export class Rejilla {
  readonly celda: number;
  readonly radio: number;
  readonly altura: number;
  readonly escalon: number;
  readonly ancho: number; // celdas en X
  readonly fondo: number; // celdas en Z
  readonly x0: number;
  readonly z0: number;
  /** 1 si la celda es transitable. */
  readonly transitable: Uint8Array;
  /** Altura del suelo de cada celda, o -Infinity si no hay suelo. */
  readonly suelo: Float32Array;
  readonly cajas: readonly CajaColision[];

  // Índice espacial de cajas en cubetas de 2 m para las colisiones del movimiento.
  private readonly cubeta = 2;
  private readonly cubAncho: number;
  private readonly cubFondo: number;
  private readonly cubInicio: Int32Array;
  private readonly cubLista: Int32Array;

  constructor(nivel: NivelNav, op: OpcionesRejilla) {
    this.celda = op.celda ?? 0.4;
    this.radio = op.radio;
    this.altura = op.altura;
    this.escalon = op.escalon ?? 0.3;
    this.cajas = nivel.colisiones;
    const { min, max } = nivel.limites;
    this.x0 = min[0];
    this.z0 = min[2];
    this.ancho = Math.max(1, Math.ceil((max[0] - min[0]) / this.celda - 1e-9));
    this.fondo = Math.max(1, Math.ceil((max[2] - min[2]) / this.celda - 1e-9));
    const n = this.ancho * this.fondo;
    this.transitable = new Uint8Array(n);
    this.suelo = new Float32Array(n).fill(SIN_SUELO);

    // El suelo de referencia es el del punto de inicio; `limites.min` puede quedar por debajo (fosos, rejillas).
    const yBase = nivel.inicio ? nivel.inicio.pos[1] : min[1];
    const cajas = nivel.colisiones;

    // 1) Suelo: cajas cuya cara superior está cerca de la base del nivel y cubren el centro de la celda.
    for (const c of cajas) {
      const top = c.max[1];
      if (top < yBase - this.escalon || top > yBase + this.escalon) continue;
      this.recorrer(c.min[0], c.max[0], c.min[2], c.max[2], 0, (i, cx, cz) => {
        if (cx >= c.min[0] && cx <= c.max[0] && cz >= c.min[2] && cz <= c.max[2]) {
          if (top > this.suelo[i]) this.suelo[i] = top;
        }
      });
    }
    for (let i = 0; i < n; i++) this.transitable[i] = this.suelo[i] > SIN_SUELO ? 1 : 0;

    // 2) Obstáculos: cajas que invaden el cilindro del agente sobre el suelo de la celda.
    const r = this.radio;
    for (const c of cajas) {
      this.recorrer(c.min[0], c.max[0], c.min[2], c.max[2], r, (i, cx, cz) => {
        if (!this.transitable[i]) return;
        const s = this.suelo[i];
        if (!this.bloquea(c, s)) return;
        const dx = cx < c.min[0] ? c.min[0] - cx : cx > c.max[0] ? cx - c.max[0] : 0;
        const dz = cz < c.min[2] ? c.min[2] - cz : cz > c.max[2] ? cz - c.max[2] : 0;
        if (dx * dx + dz * dz < r * r) this.transitable[i] = 0;
      });
    }

    // 3) Índice de cajas por cubetas (todas las que pueden estorbar a cualquier altura de suelo).
    const b = this.cubeta;
    this.cubAncho = Math.max(1, Math.ceil((max[0] - min[0]) / b));
    this.cubFondo = Math.max(1, Math.ceil((max[2] - min[2]) / b));
    const nc = this.cubAncho * this.cubFondo;
    const cuenta = new Int32Array(nc + 1);
    const rango = (c: CajaColision, f: (k: number) => void) => {
      const ax = this.clampI(Math.floor((c.min[0] - r - this.x0) / b), this.cubAncho);
      const bx = this.clampI(Math.floor((c.max[0] + r - this.x0) / b), this.cubAncho);
      const az = this.clampI(Math.floor((c.min[2] - r - this.z0) / b), this.cubFondo);
      const bz = this.clampI(Math.floor((c.max[2] + r - this.z0) / b), this.cubFondo);
      for (let z = az; z <= bz; z++) for (let x = ax; x <= bx; x++) f(z * this.cubAncho + x);
    };
    // Las cajas por debajo del suelo base no estorban nunca: fuera del índice.
    const util = (c: CajaColision) => c.max[1] > yBase + this.escalon;
    cajas.forEach((c) => util(c) && rango(c, (k) => cuenta[k + 1]++));
    for (let k = 0; k < nc; k++) cuenta[k + 1] += cuenta[k];
    this.cubInicio = cuenta.slice();
    this.cubLista = new Int32Array(cuenta[nc]);
    const lleno = cuenta.slice(0, nc);
    cajas.forEach((c, idx) => util(c) && rango(c, (k) => (this.cubLista[lleno[k]++] = idx)));
  }

  private clampI(v: number, n: number): number {
    return v < 0 ? 0 : v >= n ? n - 1 : v;
  }

  /** Llama a `f` con cada celda cuyo centro cae en el rectángulo ampliado en `m`. */
  private recorrer(
    x1: number, x2: number, z1: number, z2: number, m: number,
    f: (i: number, cx: number, cz: number) => void,
  ): void {
    const h = this.celda;
    const ax = Math.max(0, Math.ceil((x1 - m - this.x0) / h - 0.5));
    const bx = Math.min(this.ancho - 1, Math.floor((x2 + m - this.x0) / h - 0.5));
    const az = Math.max(0, Math.ceil((z1 - m - this.z0) / h - 0.5));
    const bz = Math.min(this.fondo - 1, Math.floor((z2 + m - this.z0) / h - 0.5));
    for (let z = az; z <= bz; z++) {
      const cz = this.z0 + (z + 0.5) * h;
      for (let x = ax; x <= bx; x++) f(z * this.ancho + x, this.x0 + (x + 0.5) * h, cz);
    }
  }

  /** ¿La caja estorba a un agente apoyado a la altura `y`? */
  bloquea(c: CajaColision, y: number): boolean {
    return c.max[1] > y + this.escalon && c.min[1] < y + this.altura;
  }

  /** Columna de la celda que contiene x (puede quedar fuera de rango). */
  colX(x: number): number {
    return Math.floor((x - this.x0) / this.celda);
  }
  filaZ(z: number): number {
    return Math.floor((z - this.z0) / this.celda);
  }
  dentro(cx: number, cz: number): boolean {
    return cx >= 0 && cz >= 0 && cx < this.ancho && cz < this.fondo;
  }
  /** Índice de la celda en (x, z) del mundo, o -1 si cae fuera. */
  indice(x: number, z: number): number {
    const cx = this.colX(x);
    const cz = this.filaZ(z);
    return this.dentro(cx, cz) ? cz * this.ancho + cx : -1;
  }
  centroX(i: number): number {
    return this.x0 + ((i % this.ancho) + 0.5) * this.celda;
  }
  centroZ(i: number): number {
    return this.z0 + (Math.floor(i / this.ancho) + 0.5) * this.celda;
  }
  esTransitable(x: number, z: number): boolean {
    const i = this.indice(x, z);
    return i >= 0 && this.transitable[i] === 1;
  }
  /** Altura del suelo en (x, z), o -Infinity si no hay. */
  sueloEn(x: number, z: number): number {
    const i = this.indice(x, z);
    return i >= 0 ? this.suelo[i] : SIN_SUELO;
  }

  /** Celda transitable más cercana a la celda `i` (anillos crecientes), o -1. */
  transitableCercana(i: number, maxAnillos = 6): number {
    if (i < 0) return -1;
    if (this.transitable[i]) return i;
    const x0 = i % this.ancho;
    const z0 = Math.floor(i / this.ancho);
    for (let r = 1; r <= maxAnillos; r++) {
      let mejor = -1;
      let mejorD = Infinity;
      for (let dz = -r; dz <= r; dz++) {
        for (let dx = -r; dx <= r; dx++) {
          if (Math.max(Math.abs(dx), Math.abs(dz)) !== r) continue;
          const x = x0 + dx;
          const z = z0 + dz;
          if (!this.dentro(x, z)) continue;
          const j = z * this.ancho + x;
          const d = dx * dx + dz * dz;
          if (this.transitable[j] && d < mejorD) {
            mejorD = d;
            mejor = j;
          }
        }
      }
      if (mejor >= 0) return mejor;
    }
    return -1;
  }

  /**
   * Línea de visión sobre la rejilla: true si todas las celdas que cruza el segmento
   * (sin contar la primera ni la última) son transitables. Recorrido de Amanatides-Woo;
   * al pasar justo por una esquina exige las dos celdas vecinas.
   */
  lineaVision(ax: number, az: number, bx: number, bz: number): boolean {
    const h = this.celda;
    let cx = this.colX(ax);
    let cz = this.filaZ(az);
    const fx = this.colX(bx);
    const fz = this.filaZ(bz);
    const dx = bx - ax;
    const dz = bz - az;
    const sx = dx > 0 ? 1 : -1;
    const sz = dz > 0 ? 1 : -1;
    const tdx = dx !== 0 ? Math.abs(h / dx) : Infinity;
    const tdz = dz !== 0 ? Math.abs(h / dz) : Infinity;
    let tmx = dx !== 0 ? ((sx > 0 ? (cx + 1) * h + this.x0 - ax : ax - (cx * h + this.x0)) / Math.abs(dx)) : Infinity;
    let tmz = dz !== 0 ? ((sz > 0 ? (cz + 1) * h + this.z0 - az : az - (cz * h + this.z0)) / Math.abs(dz)) : Infinity;
    const maxPasos = Math.abs(fx - cx) + Math.abs(fz - cz) + 2;
    for (let p = 0; p < maxPasos; p++) {
      if (cx === fx && cz === fz) return true;
      if (Math.abs(tmx - tmz) < 1e-9) {
        // Esquina: comprobar las dos celdas laterales y avanzar en diagonal.
        if (!this.libre(cx + sx, cz, fx, fz) || !this.libre(cx, cz + sz, fx, fz)) return false;
        cx += sx;
        cz += sz;
        tmx += tdx;
        tmz += tdz;
      } else if (tmx < tmz) {
        cx += sx;
        tmx += tdx;
      } else {
        cz += sz;
        tmz += tdz;
      }
      if (!this.libre(cx, cz, fx, fz)) return false;
    }
    return cx === fx && cz === fz;
  }

  private libre(cx: number, cz: number, fx: number, fz: number): boolean {
    if (cx === fx && cz === fz) return true;
    return this.dentro(cx, cz) && this.transitable[cz * this.ancho + cx] === 1;
  }

  /**
   * Saca de las cajas un círculo de radio `radio` centrado en (pos[0], pos[2]) para un
   * agente apoyado a la altura `y`. Modifica `pos` en el sitio y no crea memoria.
   * Devuelve true si ha tenido que corregir algo.
   */
  resolverCirculo(pos: Vec3, radio: number, y: number): boolean {
    let tocado = false;
    for (let pasada = 0; pasada < 3; pasada++) {
      let corregido = false;
      const x = pos[0];
      const z = pos[2];
      const b = this.cubeta;
      const ax = this.clampI(Math.floor((x - radio - this.x0) / b), this.cubAncho);
      const bx = this.clampI(Math.floor((x + radio - this.x0) / b), this.cubAncho);
      const az = this.clampI(Math.floor((z - radio - this.z0) / b), this.cubFondo);
      const bz = this.clampI(Math.floor((z + radio - this.z0) / b), this.cubFondo);
      for (let cz = az; cz <= bz; cz++) {
        for (let cx = ax; cx <= bx; cx++) {
          const k = cz * this.cubAncho + cx;
          for (let j = this.cubInicio[k]; j < this.cubInicio[k + 1]; j++) {
            const c = this.cajas[this.cubLista[j]];
            if (!this.bloquea(c, y)) continue;
            if (this.empujar(pos, radio, c)) corregido = true;
          }
        }
      }
      if (!corregido) break;
      tocado = true;
    }
    return tocado;
  }

  private empujar(pos: Vec3, r: number, c: CajaColision): boolean {
    const x = pos[0];
    const z = pos[2];
    const px = x < c.min[0] ? c.min[0] : x > c.max[0] ? c.max[0] : x;
    const pz = z < c.min[2] ? c.min[2] : z > c.max[2] ? c.max[2] : z;
    const dx = x - px;
    const dz = z - pz;
    const d2 = dx * dx + dz * dz;
    if (d2 >= r * r) return false;
    if (d2 > 1e-12) {
      const d = Math.sqrt(d2);
      const k = (r - d + 1e-6) / d;
      pos[0] += dx * k;
      pos[2] += dz * k;
      return true;
    }
    // Centro dentro de la caja: salir por el lado de menor penetración.
    const izq = x - c.min[0] + r;
    const der = c.max[0] - x + r;
    const atr = z - c.min[2] + r;
    const del = c.max[2] - z + r;
    const m = Math.min(izq, der, atr, del);
    if (m === izq) pos[0] = c.min[0] - r - 1e-6;
    else if (m === der) pos[0] = c.max[0] + r + 1e-6;
    else if (m === atr) pos[2] = c.min[2] - r - 1e-6;
    else pos[2] = c.max[2] + r + 1e-6;
    return true;
  }
}
