// Rayos contra el nivel para la luz del arma: los triángulos del nivel (en el mundo) repartidos en
// una rejilla uniforme y recorridos con DDA (Amanatides y Woo), con la prueba de Möller y Trumbore
// por las dos caras. El `Raycaster` de three prueba todos los triángulos de cada malla en cada rayo;
// aquí un rayo mira solo las celdas que cruza (unas decenas de triángulos). Sin three ni DOM.

export interface MallaRayos {
  /** Posiciones locales (xyz) y su matriz al mundo (16, por columnas, como `Matrix4.elements`). */
  posiciones: ArrayLike<number>;
  indices: ArrayLike<number> | null;
  matriz: ArrayLike<number>;
  /** UV1 (lightmap) por vértice y color de vértice (rgb o rgba), si tiene. */
  uv1?: ArrayLike<number> | null;
  color?: ArrayLike<number> | null;
  tamColor?: number;
}

export interface Impacto {
  t: number;
  /** Índice de la malla en la lista del constructor. */
  malla: number;
  /** UV1 interpolada en el punto. */
  u: number;
  v: number;
  /** Color de vértice medio de la cara (1, 1, 1 sin color). */
  color: [number, number, number];
  /** Normal geométrica (sin orientar). */
  normal: [number, number, number];
}

const EPS = 1e-7;

export class RejillaRayos {
  readonly triangulos: number;
  private readonly v0: Float32Array;
  private readonly e1: Float32Array;
  private readonly e2: Float32Array;
  private readonly uv: Float32Array;
  private readonly col: Float32Array;
  private readonly malla: Uint16Array;
  private readonly min: [number, number, number];
  private readonly n: [number, number, number];
  private readonly celda: number;
  private readonly inicio: Uint32Array;
  private readonly lista: Uint32Array;
  private readonly sello: Uint32Array;
  private marca = 0;

  constructor(mallas: readonly MallaRayos[], celda = 0.5) {
    let T = 0;
    for (const m of mallas) T += (m.indices ? m.indices.length : m.posiciones.length / 3) / 3;
    this.triangulos = T;
    this.v0 = new Float32Array(T * 3); this.e1 = new Float32Array(T * 3); this.e2 = new Float32Array(T * 3);
    this.uv = new Float32Array(T * 6); this.col = new Float32Array(T * 3); this.malla = new Uint16Array(T);
    this.sello = new Uint32Array(T);
    const lo = [Infinity, Infinity, Infinity], hi = [-Infinity, -Infinity, -Infinity];
    const p = [new Float64Array(3), new Float64Array(3), new Float64Array(3)];
    let t = 0;
    mallas.forEach((m, mi) => {
      const e = m.matriz, P = m.posiciones, I = m.indices, nt = (I ? I.length : P.length / 3) / 3;
      const tc = m.tamColor ?? 3;
      for (let k = 0; k < nt; k++, t++) {
        let cr = 0, cg = 0, cb = 0;
        for (let c = 0; c < 3; c++) {
          const vi = I ? I[k * 3 + c] : k * 3 + c;
          const x = P[vi * 3], y = P[vi * 3 + 1], z = P[vi * 3 + 2];
          const q = p[c];
          q[0] = e[0] * x + e[4] * y + e[8] * z + e[12];
          q[1] = e[1] * x + e[5] * y + e[9] * z + e[13];
          q[2] = e[2] * x + e[6] * y + e[10] * z + e[14];
          for (let a = 0; a < 3; a++) { lo[a] = Math.min(lo[a], q[a]); hi[a] = Math.max(hi[a], q[a]); }
          if (m.uv1) { this.uv[t * 6 + c * 2] = m.uv1[vi * 2]; this.uv[t * 6 + c * 2 + 1] = m.uv1[vi * 2 + 1]; }
          if (m.color) { cr += m.color[vi * tc]; cg += m.color[vi * tc + 1]; cb += m.color[vi * tc + 2]; } else { cr++; cg++; cb++; }
        }
        for (let a = 0; a < 3; a++) {
          this.v0[t * 3 + a] = p[0][a];
          this.e1[t * 3 + a] = p[1][a] - p[0][a];
          this.e2[t * 3 + a] = p[2][a] - p[0][a];
        }
        this.col[t * 3] = cr / 3; this.col[t * 3 + 1] = cg / 3; this.col[t * 3 + 2] = cb / 3;
        this.malla[t] = mi;
      }
    });
    if (!T) { lo.fill(0); hi.fill(1); }
    this.celda = celda;
    this.min = [lo[0] - 1e-3, lo[1] - 1e-3, lo[2] - 1e-3];
    this.n = [0, 1, 2].map((a) => Math.max(1, Math.ceil((hi[a] - lo[a] + 2e-3) / celda))) as [number, number, number];
    const N = this.n[0] * this.n[1] * this.n[2];
    // dos pasadas: cuántos triángulos por celda y luego la lista compacta
    const cuenta = new Uint32Array(N + 1);
    const recorrer = (f: (c: number, tri: number) => void) => {
      for (let k = 0; k < T; k++) {
        const r0 = [0, 0, 0], r1 = [0, 0, 0];
        for (let a = 0; a < 3; a++) {
          const a0 = this.v0[k * 3 + a], a1 = a0 + this.e1[k * 3 + a], a2 = a0 + this.e2[k * 3 + a];
          r0[a] = this.indice(Math.min(a0, a1, a2), a);
          r1[a] = this.indice(Math.max(a0, a1, a2), a);
        }
        for (let z = r0[2]; z <= r1[2]; z++) for (let y = r0[1]; y <= r1[1]; y++) for (let x = r0[0]; x <= r1[0]; x++) {
          f((z * this.n[1] + y) * this.n[0] + x, k);
        }
      }
    };
    recorrer((c) => { cuenta[c + 1]++; });
    for (let i = 0; i < N; i++) cuenta[i + 1] += cuenta[i];
    this.inicio = cuenta;
    this.lista = new Uint32Array(cuenta[N]);
    const pos = cuenta.slice(0, N);
    recorrer((c, k) => { this.lista[pos[c]++] = k; });
  }

  private indice(x: number, a: number): number {
    return Math.min(this.n[a] - 1, Math.max(0, Math.floor((x - this.min[a]) / this.celda)));
  }

  /** Primer impacto del rayo (`d` unitario) antes de `far`, o null. `out` se reutiliza. */
  rayo(ox: number, oy: number, oz: number, dx: number, dy: number, dz: number, far: number, out: Impacto): Impacto | null {
    const o = [ox, oy, oz], d = [dx, dy, dz];
    // entrada en la caja de la rejilla
    let t0 = 0, t1 = far;
    for (let a = 0; a < 3; a++) {
      const lo = this.min[a], hi = this.min[a] + this.n[a] * this.celda;
      if (Math.abs(d[a]) < 1e-12) { if (o[a] < lo || o[a] > hi) return null; continue; }
      let ta = (lo - o[a]) / d[a], tb = (hi - o[a]) / d[a];
      if (ta > tb) { const s = ta; ta = tb; tb = s; }
      t0 = Math.max(t0, ta); t1 = Math.min(t1, tb);
      if (t0 > t1) return null;
    }
    const c = [0, 0, 0], paso = [0, 0, 0], tMax = [0, 0, 0], tDelta = [0, 0, 0];
    for (let a = 0; a < 3; a++) {
      const x = o[a] + d[a] * (t0 + 1e-6);
      c[a] = this.indice(x, a);
      if (d[a] > 0) { paso[a] = 1; tMax[a] = (this.min[a] + (c[a] + 1) * this.celda - o[a]) / d[a]; tDelta[a] = this.celda / d[a]; }
      else if (d[a] < 0) { paso[a] = -1; tMax[a] = (this.min[a] + c[a] * this.celda - o[a]) / d[a]; tDelta[a] = -this.celda / d[a]; }
      else { paso[a] = 0; tMax[a] = Infinity; tDelta[a] = Infinity; }
    }
    if (++this.marca >= 0xffffffff) { this.sello.fill(0); this.marca = 1; }
    let mejor = far, tri = -1, bu = 0, bv = 0;
    const { v0, e1, e2 } = this;
    for (;;) {
      const ci = (c[2] * this.n[1] + c[1]) * this.n[0] + c[0];
      for (let j = this.inicio[ci], fin = this.inicio[ci + 1]; j < fin; j++) {
        const k = this.lista[j];
        if (this.sello[k] === this.marca) continue;
        this.sello[k] = this.marca;
        const k3 = k * 3;
        const ax = e1[k3], ay = e1[k3 + 1], az = e1[k3 + 2];
        const bx = e2[k3], by = e2[k3 + 1], bz = e2[k3 + 2];
        const px = dy * bz - dz * by, py = dz * bx - dx * bz, pz = dx * by - dy * bx;
        const det = ax * px + ay * py + az * pz;
        if (det > -EPS && det < EPS) continue;
        const inv = 1 / det;
        const sx = ox - v0[k3], sy = oy - v0[k3 + 1], sz = oz - v0[k3 + 2];
        const u = (sx * px + sy * py + sz * pz) * inv;
        if (u < 0 || u > 1) continue;
        const qx = sy * az - sz * ay, qy = sz * ax - sx * az, qz = sx * ay - sy * ax;
        const v = (dx * qx + dy * qy + dz * qz) * inv;
        if (v < 0 || u + v > 1) continue;
        const t = (bx * qx + by * qy + bz * qz) * inv;
        if (t > 1e-4 && t < mejor) { mejor = t; tri = k; bu = u; bv = v; }
      }
      // siguiente celda; se para si el mejor impacto ya queda antes de salir de esta
      const a = tMax[0] < tMax[1] ? (tMax[0] < tMax[2] ? 0 : 2) : (tMax[1] < tMax[2] ? 1 : 2);
      if (tri >= 0 && mejor <= tMax[a]) break;
      if (tMax[a] > t1) break;
      c[a] += paso[a];
      if (c[a] < 0 || c[a] >= this.n[a]) break;
      tMax[a] += tDelta[a];
    }
    if (tri < 0) return null;
    const w = 1 - bu - bv, U = this.uv;
    out.t = mejor;
    out.malla = this.malla[tri];
    out.u = w * U[tri * 6] + bu * U[tri * 6 + 2] + bv * U[tri * 6 + 4];
    out.v = w * U[tri * 6 + 1] + bu * U[tri * 6 + 3] + bv * U[tri * 6 + 5];
    out.color[0] = this.col[tri * 3]; out.color[1] = this.col[tri * 3 + 1]; out.color[2] = this.col[tri * 3 + 2];
    const k3 = tri * 3;
    const nx = e1[k3 + 1] * e2[k3 + 2] - e1[k3 + 2] * e2[k3 + 1];
    const ny = e1[k3 + 2] * e2[k3] - e1[k3] * e2[k3 + 2];
    const nz = e1[k3] * e2[k3 + 1] - e1[k3 + 1] * e2[k3];
    const nl = Math.hypot(nx, ny, nz) || 1;
    out.normal[0] = nx / nl; out.normal[1] = ny / nl; out.normal[2] = nz / nl;
    return out;
  }
}

export const impactoVacio = (): Impacto => ({ t: 0, malla: 0, u: 0, v: 0, color: [1, 1, 1], normal: [0, 1, 0] });
