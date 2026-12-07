// Cinemática inversa de las patas del reptador. Lógica pura (sin three): vectores como tuplas.
//
// Cada pata es coxa (gira sobre el eje vertical del cuerpo) → fémur → tibia (bisagras paralelas,
// horizontales y perpendiculares a la dirección de la pata). Con la coxa girada, el fémur y la tibia
// se mueven en un plano vertical: se resuelve como una IK de dos huesos en ese plano (r hacia fuera,
// h hacia arriba), con la rodilla siempre por encima de la recta cadera-pie.
// Convención de ángulos (la del JSON): positivo = regla de la mano derecha sobre el eje; en las
// bisagras eso es levantar (en el plano r-h, giro antihorario).

import type { DatosReptador, PataReptador } from './datos';

export type V3 = [number, number, number];

const GRAD = Math.PI / 180;

/** Pata preparada para resolver: todo en el espacio local del cuerpo (sin escala). */
export interface Pata {
  indice: number;
  /** Lado: -1 izquierda (x < 0), +1 derecha. */
  lado: number;
  /** Pivote de la coxa relativo al cuerpo. */
  coxa: V3;
  /** Pivote del fémur relativo a la coxa y de la tibia relativo al fémur (los del GLB). */
  pivFemur: V3;
  pivTibia: V3;
  /** Pie relativo a la tibia. */
  pie: V3;
  /** Dirección horizontal de la pata en reposo (unitaria) y eje de las bisagras. */
  dir: V3;
  eje: V3;
  /** Coxa: distancia del eje vertical a la bisagra del fémur, y su altura relativa. */
  r0: number;
  h0: number;
  /** Fémur y tibia: largo y ángulo absoluto en reposo dentro del plano de la pata (rad). */
  l1: number;
  l2: number;
  a1: number;
  a2: number;
  /** Rangos de giro (rad). */
  rGuinada: [number, number];
  rFemur: [number, number];
  rTibia: [number, number];
}

export interface AngulosPata {
  guinada: number;
  femur: number;
  tibia: number;
  /** false si el objetivo quedaba fuera de alcance o de los rangos (se ha recortado). */
  alcanzado: boolean;
}

const clamp = (x: number, a: number, b: number) => (x < a ? a : x > b ? b : x);
const fin = (x: number, def = 0) => (Number.isFinite(x) ? x : def);

/** Componentes (r, h) de un vector en el plano de la pata de dirección `d`. */
function plano(v: V3, d: V3): [number, number] {
  return [v[0] * d[0] + v[2] * d[2], v[1]];
}

function rango(r: [number, number] | undefined, def: [number, number]): [number, number] {
  const x = r ?? def;
  return [x[0] * GRAD, x[1] * GRAD];
}

/** Prepara las patas (seis del reptador, cuatro del escupidor) a partir del JSON del modelo. */
export function prepararPatas(datos: Pick<DatosReptador, 'patas' | 'partes' | 'puntos'>): Pata[] {
  return datos.patas.map((p: PataReptador) => {
    const [nc, nf, nt] = p.nodos;
    const pc = datos.partes[nc], pf = datos.partes[nf], pt = datos.partes[nt];
    const pie = datos.puntos[`pata${p.indice}_pie`].pos;
    const dl = Math.hypot(p.direccion[0], p.direccion[2]) || 1;
    const dir: V3 = [p.direccion[0] / dl, 0, p.direccion[2] / dl];
    const [r0, h0] = plano(pf.pivote, dir);
    const [kr, kh] = plano(pt.pivote, dir);
    const [fr, fh] = plano(pie, dir);
    return {
      indice: p.indice,
      lado: p.lado === 'izquierda' ? -1 : 1,
      coxa: [...pc.pivote] as V3,
      pivFemur: [...pf.pivote] as V3,
      pivTibia: [...pt.pivote] as V3,
      pie: [...pie] as V3,
      dir,
      eje: [...p.eje_bisagra] as V3,
      r0, h0,
      l1: Math.hypot(kr, kh),
      l2: Math.hypot(fr, fh),
      a1: Math.atan2(kh, kr),
      a2: Math.atan2(fh, fr),
      rGuinada: rango(pc.rango_grados?.guinada, [-30, 30]),
      rFemur: rango(pf.rango_grados?.bisagra, [-45, 40]),
      rTibia: rango(pt.rango_grados?.bisagra, [-35, 45]),
    };
  });
}

/** Gira un vector horizontal alrededor de +y. */
export function girarY(v: V3, ang: number): V3 {
  const c = Math.cos(ang), s = Math.sin(ang);
  return [v[0] * c + v[2] * s, v[1], -v[0] * s + v[2] * c];
}

/**
 * Ángulos de la pata para llevar el pie a `objetivo` (espacio del cuerpo). Nunca devuelve NaN:
 * si el objetivo no se alcanza, estira o recoge la pata hacia él dentro de los rangos.
 * `margen` (rad) estrecha los rangos para comprobar si un punto es cómodamente alcanzable.
 * `out`: dónde escribir el resultado (sin reservar memoria; por defecto, un objeto nuevo).
 */
export function resolverPata(p: Pata, objetivo: V3, margen = 0, out?: AngulosPata): AngulosPata {
  const tx = fin(objetivo[0], p.coxa[0] + p.dir[0] * 0.1), ty = fin(objetivo[1]), tz = fin(objetivo[2], p.coxa[2] + p.dir[2] * 0.1);
  const vx = tx - p.coxa[0], vy = ty - p.coxa[1], vz = tz - p.coxa[2];
  let alcanzado = true;
  // 1. Coxa: orienta el plano de la pata hacia el objetivo.
  let gu = 0;
  const horiz = Math.hypot(vx, vz);
  // (ángulo con signo alrededor de +y que lleva la dirección de la pata a la del objetivo)
  if (horiz > 1e-6) gu = Math.atan2(p.dir[2] * vx - p.dir[0] * vz, p.dir[0] * vx + p.dir[2] * vz);
  const gMin = p.rGuinada[0] + margen, gMax = p.rGuinada[1] - margen;
  if (gu < gMin || gu > gMax) { alcanzado = false; gu = clamp(gu, gMin, gMax); }
  // dirección de la pata girada `gu` alrededor de +y
  const cg = Math.cos(gu), sg = Math.sin(gu);
  const dx = p.dir[0] * cg + p.dir[2] * sg, dz = -p.dir[0] * sg + p.dir[2] * cg;
  // 2. Fémur y tibia en el plano: objetivo relativo a la bisagra de la cadera.
  const r = vx * dx + vz * dz - p.r0;
  const h = vy - p.h0;
  // fuera del plano (coxa recortada) no se alcanza
  const fuera = Math.abs(-vx * dz + vz * dx);
  if (fuera > 1e-4 && horiz > 1e-6) alcanzado = false;
  const { l1, l2 } = p;
  let dist = Math.hypot(r, h);
  const dMin = Math.abs(l1 - l2) + 1e-5, dMax = l1 + l2 - 1e-5;
  if (dist < dMin || dist > dMax) alcanzado = false;
  const phi = dist > 1e-9 ? Math.atan2(h, r) : -Math.PI / 2;
  dist = clamp(dist, dMin, dMax);
  const cosA = clamp((l1 * l1 + dist * dist - l2 * l2) / (2 * l1 * dist), -1, 1);
  const abs1 = phi + Math.acos(cosA); // rodilla por encima
  const kr = l1 * Math.cos(abs1), kh = l1 * Math.sin(abs1);
  const abs2 = Math.atan2(dist * Math.sin(phi) - kh, dist * Math.cos(phi) - kr);
  let fe = abs1 - p.a1;
  let ti = envolver(abs2 - abs1 - (p.a2 - p.a1));
  const fMin = p.rFemur[0] + margen, fMax = p.rFemur[1] - margen;
  const tMin = p.rTibia[0] + margen, tMax = p.rTibia[1] - margen;
  if (fe < fMin || fe > fMax || ti < tMin || ti > tMax) {
    alcanzado = false;
    // Fuera de rango: el fémur que, con la tibia apuntando lo mejor posible, deja el pie más cerca.
    let mejor = Infinity;
    const N = 24;
    for (let i = 0; i <= N; i++) {
      const f = fMin + ((fMax - fMin) * i) / N;
      const a1 = p.a1 + f;
      const k2r = l1 * Math.cos(a1), k2h = l1 * Math.sin(a1);
      const a2 = Math.atan2(h - k2h, r - k2r);
      const tt = clamp(envolver(a2 - a1 - (p.a2 - p.a1)), tMin, tMax);
      const b2 = a1 + (p.a2 - p.a1) + tt;
      const e = (k2r + l2 * Math.cos(b2) - r) ** 2 + (k2h + l2 * Math.sin(b2) - h) ** 2;
      if (e < mejor) { mejor = e; fe = f; ti = tt; }
    }
  }
  const o = out ?? { guinada: 0, femur: 0, tibia: 0, alcanzado: true };
  o.guinada = fin(gu);
  o.femur = fin(fe);
  o.tibia = fin(ti);
  o.alcanzado = alcanzado;
  return o;
}

/**
 * Para un resultado alcanzado de `resolverPata(p, objetivo)`: ¿lo alcanzaría también con los rangos
 * estrechados en `margen`? Da lo mismo que `resolverPata(p, objetivo, margen).alcanzado` sin repetir
 * la IK (con el objetivo alcanzado, el margen solo cambia los límites con los que se comparan los
 * ángulos).
 */
export function holgado(p: Pata, a: AngulosPata, margen: number): boolean {
  if (!a.alcanzado) return false;
  return a.guinada >= p.rGuinada[0] + margen && a.guinada <= p.rGuinada[1] - margen
    && a.femur >= p.rFemur[0] + margen && a.femur <= p.rFemur[1] - margen
    && a.tibia >= p.rTibia[0] + margen && a.tibia <= p.rTibia[1] - margen;
}

/** Posición del pie (espacio del cuerpo) para unos ángulos: cinemática directa en el plano. */
export function piePorAngulos(p: Pata, a: { guinada: number; femur: number; tibia: number }): V3 {
  const d = girarY(p.dir, a.guinada);
  const a1 = p.a1 + a.femur;
  const a2 = a1 + (p.a2 - p.a1) + a.tibia;
  const r = p.r0 + p.l1 * Math.cos(a1) + p.l2 * Math.cos(a2);
  const h = p.h0 + p.l1 * Math.sin(a1) + p.l2 * Math.sin(a2);
  return [p.coxa[0] + d[0] * r, p.coxa[1] + h, p.coxa[2] + d[2] * r];
}

/** Ángulo envuelto a (−π, π]. */
export function envolver(a: number): number {
  if (!Number.isFinite(a)) return 0;
  a = (a + Math.PI) % (2 * Math.PI);
  if (a < 0) a += 2 * Math.PI;
  return a - Math.PI;
}

/**
 * Mayor desplazamiento s tal que `base ± s·dir` (espacio del cuerpo) es alcanzable con margen.
 * Sirve para fijar la zancada máxima de la marcha.
 */
export function excursionMaxima(p: Pata, base: V3, dir: V3, margen = 3 * GRAD, sMax = 0.4): number {
  const ok = (s: number) =>
    resolverPata(p, [base[0] + dir[0] * s, base[1] + dir[1] * s, base[2] + dir[2] * s], margen).alcanzado &&
    resolverPata(p, [base[0] - dir[0] * s, base[1] - dir[1] * s, base[2] - dir[2] * s], margen).alcanzado;
  if (!ok(0)) return 0;
  let a = 0, b = sMax;
  for (let i = 0; i < 30; i++) {
    const m = (a + b) / 2;
    if (ok(m)) a = m; else b = m;
  }
  return a;
}
