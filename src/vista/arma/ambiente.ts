// Cubo ambiente del arma: irradiancia (RGB, unidades del lightmap y de las sondas) que recibe en el
// sitio del jugador una superficie orientada según cada eje del mundo, en el orden
// [+x, −x, +y, −y, +z, −z]. Es la luz difusa del fusil: el sombreador la interpola para cualquier
// normal (∑ nₐ² · Eₐ, como el «ambient cube» de Valve). Sin three ni DOM: solo cuentas.
//
// Se construye con lo mismo que ilumina el nivel:
// - indirecta: radiancia de las superficies alrededor = albedo × lightmap (radiancia de una
//   superficie blanca), muestreada con rayos en `DIRECCIONES` (ver `luz.ts`);
// - directa: las luminarias del JSON como emisores de área pequeños (radiancia × área × cosenos / d²),
//   con un rayo de sombra cada una; la baliza giratoria, como el foco de three que la dibuja.

export type RGB = [number, number, number];
export type Cubo = Float32Array; // 18 valores: 6 ejes × RGB

export const EJES: readonly [number, number, number][] = [
  [1, 0, 0], [-1, 0, 0], [0, 1, 0], [0, -1, 0], [0, 0, 1], [0, 0, -1],
];

/** 26 direcciones: los 6 ejes, las 12 aristas y las 8 esquinas de un cubo, normalizadas. */
export const DIRECCIONES: readonly [number, number, number][] = (() => {
  const out: [number, number, number][] = [];
  for (let x = -1; x <= 1; x++) for (let y = -1; y <= 1; y++) for (let z = -1; z <= 1; z++) {
    if (!x && !y && !z) continue;
    const l = Math.hypot(x, y, z);
    out.push([x / l, y / l, z / l]);
  }
  return out;
})();

export const cuboVacio = (): Cubo => new Float32Array(18);

/**
 * Irradiancia por eje a partir de radiancias muestreadas en direcciones repartidas por la esfera:
 * Eₐ = π · media ponderada por el coseno de la radiancia del hemisferio de a (exacta si la radiancia
 * es uniforme en ese hemisferio).
 */
export function cuboDeMuestras(dirs: readonly (readonly number[])[], rad: readonly RGB[], out: Cubo = cuboVacio()): Cubo {
  for (let a = 0; a < 6; a++) {
    const e = EJES[a];
    let r = 0, g = 0, b = 0, w = 0;
    for (let i = 0; i < dirs.length; i++) {
      const c = dirs[i][0] * e[0] + dirs[i][1] * e[1] + dirs[i][2] * e[2];
      if (c <= 1e-6) continue;
      r += rad[i][0] * c; g += rad[i][1] * c; b += rad[i][2] * c; w += c;
    }
    const k = w > 0 ? Math.PI / w : 0;
    out[a * 3] = r * k; out[a * 3 + 1] = g * k; out[a * 3 + 2] = b * k;
  }
  return out;
}

/** Suma la irradiancia `e` (RGB, medida de cara a la luz) que llega desde la dirección unitaria `l`. */
export function sumarDireccional(cubo: Cubo, l: readonly number[], e: readonly number[], k = 1): Cubo {
  for (let a = 0; a < 6; a++) {
    const ax = EJES[a];
    const c = l[0] * ax[0] + l[1] * ax[1] + l[2] * ax[2];
    if (c <= 0) continue;
    cubo[a * 3] += e[0] * c * k; cubo[a * 3 + 1] += e[1] * c * k; cubo[a * 3 + 2] += e[2] * c * k;
  }
  return cubo;
}

/** Irradiancia RGB del cubo para la normal unitaria `n` (lo mismo que hace el sombreador). */
export function irradiancia(cubo: Cubo, n: readonly number[], out: RGB = [0, 0, 0]): RGB {
  out[0] = out[1] = out[2] = 0;
  for (let i = 0; i < 3; i++) {
    const a = i * 2 + (n[i] >= 0 ? 0 : 1);
    const w = n[i] * n[i];
    out[0] += cubo[a * 3] * w; out[1] += cubo[a * 3 + 1] * w; out[2] += cubo[a * 3 + 2] * w;
  }
  return out;
}

export const luminancia = (r: number, g: number, b: number): number => 0.2126 * r + 0.7152 * g + 0.0722 * b;

/** Luminancia de cada eje del cubo (6 valores, el orden de `Sonda.cubo`). */
export function luminanciasCubo(c: Cubo): number[] {
  return [0, 1, 2, 3, 4, 5].map((a) => luminancia(c[a * 3], c[a * 3 + 1], c[a * 3 + 2]));
}

/** Media RGB de los seis ejes (irradiancia media alrededor). */
export function mediaCubo(c: Cubo, out: RGB = [0, 0, 0]): RGB {
  out[0] = out[1] = out[2] = 0;
  for (let a = 0; a < 6; a++) { out[0] += c[a * 3] / 6; out[1] += c[a * 3 + 1] / 6; out[2] += c[a * 3 + 2] / 6; }
  return out;
}

/** Acerca `c` a `objetivo` una fracción `f` (suavizado en el tiempo). */
export function acercarCubo(c: Cubo, objetivo: Cubo, f: number): Cubo {
  for (let i = 0; i < 18; i++) c[i] += (objetivo[i] - c[i]) * f;
  return c;
}

/**
 * Luminaria como emisor de área pequeño: irradiancia (de cara a la luz) en `p` y dirección hacia
 * ella. `normal` es hacia dónde mira el difusor (las de techo, abajo). Para distancias de más de
 * dos veces el tamaño del difusor el error es de pocos por ciento; más cerca se limita la distancia.
 */
export function luzArea(
  p: readonly number[], pos: readonly number[], normal: readonly number[], radiancia: readonly number[], area: number,
  dir: number[], e: number[],
): boolean {
  const dx = pos[0] - p[0], dy = pos[1] - p[1], dz = pos[2] - p[2];
  const d = Math.hypot(dx, dy, dz);
  if (d < 1e-3) return false;
  dir[0] = dx / d; dir[1] = dy / d; dir[2] = dz / d;
  // coseno en el emisor: el difusor solo emite hacia su lado
  const ce = -(dir[0] * normal[0] + dir[1] * normal[1] + dir[2] * normal[2]);
  if (ce <= 0) return false;
  const d2 = Math.max(d * d, area * 2);
  const k = (area * ce) / d2;
  e[0] = radiancia[0] * k; e[1] = radiancia[1] * k; e[2] = radiancia[2] * k;
  return true;
}

/**
 * Foco como el `SpotLight` de three (decay 2, alcance y penumbra): irradiancia de cara a la luz en `p`
 * (intensidad · atenuación angular · atenuación de distancia / d²).
 */
export function foco(
  p: readonly number[], pos: readonly number[], eje: readonly number[], intensidad: number, color: readonly number[],
  alcance: number, angulo: number, penumbra: number, dir: number[], e: number[],
): boolean {
  const dx = pos[0] - p[0], dy = pos[1] - p[1], dz = pos[2] - p[2];
  const d = Math.hypot(dx, dy, dz);
  if (d < 1e-3 || (alcance > 0 && d >= alcance)) return false;
  dir[0] = dx / d; dir[1] = dy / d; dir[2] = dz / d;
  const cosAng = -(dir[0] * eje[0] + dir[1] * eje[1] + dir[2] * eje[2]);
  const cosCono = Math.cos(angulo), cosPen = Math.cos(angulo * (1 - penumbra));
  const t = Math.min(1, Math.max(0, (cosAng - cosCono) / Math.max(1e-4, cosPen - cosCono)));
  const ang = t * t * (3 - 2 * t);
  if (ang <= 0) return false;
  // atenuación de three con decay 2: 1/d² · (1 − (d/alcance)⁴)², sin bajar de 0,01 m²
  const ventana = alcance > 0 ? Math.max(0, 1 - (d / alcance) ** 4) ** 2 : 1;
  const k = (intensidad * ang * ventana) / Math.max(d * d, 0.01);
  e[0] = color[0] * k; e[1] = color[1] * k; e[2] = color[2] * k;
  return true;
}
