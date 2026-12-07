// Cinemática inversa de las piernas del coloso. Lógica pura (sin three): vectores como tuplas.
//
// Cada pierna es una cadena plana muslo → tibia → pie que vive en un plano x = cte del torso, con todas
// las bisagras (cadera, rodilla, tobillo) sobre +x; la cadera tiene además `separacion` sobre +z, que
// inclina ese plano para alcanzar un tobillo desplazado de lado. Rodilla adelantada (digitígrada).
// Convención (la del JSON): giro positivo sobre +x = la punta del segmento va hacia delante (-z) y
// arriba. En el plano se trabaja con u = -z (delante) y v = y (arriba): positivo = antihorario.
// La planta se mantiene paralela al suelo con el tobillo: tobillo = -(cabeceo del torso + cadera + rodilla).

import type { DatosColoso } from './datos';

export type V3 = [number, number, number];

const GRAD = Math.PI / 180;
const clamp = (x: number, a: number, b: number) => (x < a ? a : x > b ? b : x);
const fin = (x: number, def = 0) => (Number.isFinite(x) ? x : def);

export interface Pierna {
  lado: number;
  /** Cadera (pivote del muslo) relativa al torso. */
  cadera: V3;
  /** Pivote de la tibia relativo al muslo, del pie relativo a la tibia y apoyo relativo al pie. */
  rodilla: V3;
  tobillo: V3;
  apoyo: V3;
  /** Muslo y tibia: largo y ángulo absoluto en reposo en el plano (u, v). */
  l1: number;
  l2: number;
  a1: number;
  a2: number;
  rCadera: [number, number];
  rRodilla: [number, number];
  rTobillo: [number, number];
  rSeparacion: [number, number];
}

export interface AngulosPierna {
  cadera: number;
  rodilla: number;
  separacion: number;
  alcanzado: boolean;
}

function rango(r: [number, number] | undefined, def: [number, number]): [number, number] {
  const x = r ?? def;
  return [x[0] * GRAD, x[1] * GRAD];
}

/** Las dos piernas (0 izquierda, 1 derecha) a partir del JSON. */
export function prepararPiernas(datos: Pick<DatosColoso, 'piernas' | 'partes' | 'puntos'>): Pierna[] {
  return datos.piernas.map((pi) => {
    const [nm, nt, np] = pi.nodos;
    const m = datos.partes[nm], t = datos.partes[nt], p = datos.partes[np];
    const apoyo = (pi.lado === 'izquierda' ? datos.puntos.pie_i : datos.puntos.pie_d).pos;
    const ku = -t.pivote[2], kv = t.pivote[1];
    const au = -p.pivote[2], av = p.pivote[1];
    return {
      lado: pi.lado === 'izquierda' ? -1 : 1,
      cadera: [...m.pivote] as V3,
      rodilla: [...t.pivote] as V3,
      tobillo: [...p.pivote] as V3,
      apoyo: [...apoyo] as V3,
      l1: Math.hypot(ku, kv),
      l2: Math.hypot(au, av),
      a1: Math.atan2(kv, ku),
      a2: Math.atan2(av, au),
      rCadera: rango(m.rango_grados?.cadera, [-45, 60]),
      rRodilla: rango(t.rango_grados?.rodilla, [-50, 30]),
      rTobillo: rango(p.rango_grados?.tobillo, [-40, 40]),
      rSeparacion: rango(m.rango_grados?.separacion, [-12, 12]),
    };
  });
}

/**
 * Ángulos para llevar el tobillo a `objetivo` (espacio del torso). Nunca devuelve NaN: fuera de
 * alcance o de rango estira o recoge la pierna hacia él y marca `alcanzado = false`.
 */
export function resolverPierna(p: Pierna, objetivo: V3, margen = 0): AngulosPierna {
  let alcanzado = true;
  const tx = fin(objetivo[0] - p.cadera[0]);
  const ty = fin(objetivo[1] - p.cadera[1], -0.7);
  const tz = fin(objetivo[2] - p.cadera[2]);
  // 1. Separación: inclina el plano de la pierna hacia el objetivo (rotación sobre +z).
  let sep = Math.atan2(tx, -ty);
  const sMin = p.rSeparacion[0] + margen, sMax = p.rSeparacion[1] - margen;
  if (sep < sMin || sep > sMax) { alcanzado = false; sep = clamp(sep, sMin, sMax); }
  // objetivo dentro del plano: deshace la separación
  const c = Math.cos(-sep), s = Math.sin(-sep);
  const py = tx * s + ty * c;
  const fuera = tx * c - ty * s;
  if (Math.abs(fuera) > 1e-4) alcanzado = false;
  const u = -tz, v = py;
  // 2. Dos huesos en el plano, rodilla por delante de la recta cadera-tobillo.
  const { l1, l2 } = p;
  let d = Math.hypot(u, v);
  const dMin = Math.abs(l1 - l2) + 1e-5, dMax = l1 + l2 - 1e-5;
  if (d < dMin || d > dMax) alcanzado = false;
  const phi = d > 1e-9 ? Math.atan2(v, u) : -Math.PI / 2;
  d = clamp(d, dMin, dMax);
  const cosA = clamp((l1 * l1 + d * d - l2 * l2) / (2 * l1 * d), -1, 1);
  const abs1 = phi + Math.acos(cosA);
  const ku = l1 * Math.cos(abs1), kv = l1 * Math.sin(abs1);
  const abs2 = Math.atan2(d * Math.sin(phi) - kv, d * Math.cos(phi) - ku);
  let cad = abs1 - p.a1;
  let rod = envolver(abs2 - abs1 - (p.a2 - p.a1));
  const cMin = p.rCadera[0] + margen, cMax = p.rCadera[1] - margen;
  const rMin = p.rRodilla[0] + margen, rMax = p.rRodilla[1] - margen;
  if (cad < cMin || cad > cMax || rod < rMin || rod > rMax) {
    alcanzado = false;
    // Fuera de rango: la cadera que, con la rodilla lo mejor posible, deja el tobillo más cerca.
    let mejor = Infinity;
    const N = 24;
    for (let i = 0; i <= N; i++) {
      const f = cMin + ((cMax - cMin) * i) / N;
      const b1 = p.a1 + f;
      const k2u = l1 * Math.cos(b1), k2v = l1 * Math.sin(b1);
      const b2 = Math.atan2(v - k2v, u - k2u);
      const rr = clamp(envolver(b2 - b1 - (p.a2 - p.a1)), rMin, rMax);
      const b3 = b1 + (p.a2 - p.a1) + rr;
      const e = (k2u + l2 * Math.cos(b3) - u) ** 2 + (k2v + l2 * Math.sin(b3) - v) ** 2;
      if (e < mejor) { mejor = e; cad = f; rod = rr; }
    }
  }
  return { cadera: fin(cad), rodilla: fin(rod), separacion: fin(sep), alcanzado };
}

/** Tobillo (espacio del torso) para unos ángulos: cinemática directa. */
export function tobilloPorAngulos(p: Pierna, a: { cadera: number; rodilla: number; separacion: number }): V3 {
  const b1 = p.a1 + a.cadera;
  const b2 = b1 + (p.a2 - p.a1) + a.rodilla;
  const u = p.l1 * Math.cos(b1) + p.l2 * Math.cos(b2);
  const v = p.l1 * Math.sin(b1) + p.l2 * Math.sin(b2);
  // del plano (x = 0, y = v, z = -u) a la cadera, girando la separación sobre +z
  const c = Math.cos(a.separacion), s = Math.sin(a.separacion);
  return [p.cadera[0] - v * s, p.cadera[1] + v * c, p.cadera[2] - u];
}

/** Tobillo que deja la planta en el suelo con el apoyo en `apoyo` (giro `yaw` de la raíz, sin escala). */
export function tobilloSobreApoyo(p: Pierna, apoyo: V3, yaw: number): V3 {
  // apoyo = tobillo + R(yaw)·apoyoLocal → tobillo = apoyo − R(yaw)·apoyoLocal
  const [ax, ay, az] = p.apoyo;
  const c = Math.cos(yaw), s = Math.sin(yaw);
  return [apoyo[0] - (ax * c + az * s), apoyo[1] - ay, apoyo[2] - (-ax * s + az * c)];
}

/**
 * Tobillo (espacio del torso) que deja el apoyo del pie en `apoyo` (espacio del torso) con la planta
 * plana respecto al suelo en cabeceo (el torso cabecea `cabeceo`) y la inclinación lateral que da la
 * separación `sep`: apoyo = tobillo + Rz(sep)·Rx(−cabeceo)·apoyoLocal.
 */
export function tobilloParaApoyo(p: Pierna, apoyo: V3, cabeceo: number, sep: number): V3 {
  const [ax, ay, az] = p.apoyo;
  // Rx(−cabeceo)
  const cc = Math.cos(-cabeceo), sc = Math.sin(-cabeceo);
  const y1 = ay * cc - az * sc, z1 = ay * sc + az * cc;
  // Rz(sep)
  const cs = Math.cos(sep), ss = Math.sin(sep);
  const x2 = ax * cs - y1 * ss, y2 = ax * ss + y1 * cs;
  return [apoyo[0] - x2, apoyo[1] - y2, apoyo[2] - z1];
}

/** Ángulos de la pierna que llevan el apoyo del pie a `apoyo` (espacio del torso), con la planta plana. */
export function resolverApoyo(p: Pierna, apoyo: V3, cabeceo: number, margen = 0): AngulosPierna {
  let a = resolverPierna(p, tobilloParaApoyo(p, apoyo, cabeceo, 0), margen);
  for (let k = 0; k < 3; k++) a = resolverPierna(p, tobilloParaApoyo(p, apoyo, cabeceo, a.separacion), margen);
  return a;
}

/** Ángulo del tobillo que deja la planta paralela al suelo (más `puntera`, positivo = sube). */
export function tobilloPlano(p: Pierna, cabeceoTorso: number, a: { cadera: number; rodilla: number }, puntera = 0): number {
  return clamp(-(cabeceoTorso + a.cadera + a.rodilla) + puntera, p.rTobillo[0], p.rTobillo[1]);
}

/** Ángulo envuelto a (−π, π]. */
export function envolver(a: number): number {
  if (!Number.isFinite(a)) return 0;
  a = (a + Math.PI) % (2 * Math.PI);
  if (a < 0) a += 2 * Math.PI;
  return a - Math.PI;
}

/**
 * Mayor desplazamiento s (m) tal que el tobillo de reposo con el torso a `bajada` m por debajo de su
 * altura, ± s hacia delante, sigue siendo alcanzable con margen. Fija la zancada máxima.
 */
export function excursionPierna(p: Pierna, tobilloReposo: V3, bajada: number, margen = 4 * GRAD, sMax = 0.8): number {
  const ok = (sv: number) =>
    resolverPierna(p, [tobilloReposo[0], tobilloReposo[1] + bajada, tobilloReposo[2] - sv], margen).alcanzado &&
    resolverPierna(p, [tobilloReposo[0], tobilloReposo[1] + bajada, tobilloReposo[2] + sv], margen).alcanzado;
  if (!ok(0)) return 0;
  let a = 0, b = sMax;
  for (let i = 0; i < 30; i++) {
    const m = (a + b) / 2;
    if (ok(m)) a = m; else b = m;
  }
  return a;
}
