// Sondas de reflexión: panoramas equirectangulares → mapas de entorno prefiltrados (PMREM).
// En calidad alta se cargan los .hdr (radiancia lineal sin recortar); en media y baja, los .webp
// (codificados como el lightmap y con las luminarias recortadas a k), a los que se devuelve la
// radiancia de cada luminaria a partir de `luces[].potencia` y `tamano`.
import * as THREE from 'three';
import { HDRLoader } from 'three/examples/jsm/loaders/HDRLoader.js';
import type { DatosNivel, Vec3 } from '../nivel/tipos';
import { cajaSonda, separarCajas, type Caja } from './geometria';
import { radianciaLuz } from './luces';

export interface Sonda {
  pos: Vec3;
  /** Zona de la sonda (cajas sin solapes, calculadas con las colisiones): para elegir la más cercana. */
  caja: Caja;
  /** Volumen de la estancia para la corrección de paralaje (`caja` del JSON, o la zona si falta). */
  paralaje: Caja;
  mapa: THREE.Texture;
  /** Si viene del panorama HDR (si no, del .webp). */
  hdr: boolean;
  /** Bytes descargados del panorama. */
  bytes: number;
  /**
   * Irradiancia (luminancia) que recibe en el punto de captura una superficie orientada según
   * cada eje: [+x, -x, +y, -y, +z, -z] («cubo ambiente»). Sirve para normalizar los reflejos con el lightmap.
   */
  cubo: number[];
  /**
   * El mismo panorama como cubo con mipmaps normales (`TAM_CUBO`² por cara): el sombreador barato
   * lo lee con una sola lectura trilineal (el PMREM son dos lecturas y mucha aritmética).
   */
  cuboMip: THREE.Texture | null;
}

/** Lado de cada cara del cubo con mipmaps de las sondas (mip más alto = log2). */
export const TAM_CUBO = 128;

/** Saturados que no apuntan a ninguna luminaria: pantallas y tiras de luz (se realzan un poco). */
const REALCE_OTROS = 2;
const UMBRAL = 0.985;

export interface LuzSonda { dir: [number, number, number]; cos: number; radiancia: [number, number, number] }

/** Luminarias vistas desde el punto de captura: dirección, radio angular y radiancia del difusor. */
export function lucesVistas(pos: Vec3, luces: DatosNivel['luces']): LuzSonda[] {
  return luces.map((l) => {
    const d = [l.pos[0] - pos[0], l.pos[1] - pos[1], l.pos[2] - pos[2]];
    const dist = Math.hypot(d[0], d[1], d[2]) || 1;
    const tam = l.tamano ?? (l.tipo === 'emergencia' ? [0.26, 0.11] : [0.3, 0.9]);
    // semidiagonal del difusor con margen para el antialiasing del panorama
    const radio = Math.atan(Math.hypot(tam[0], tam[1]) / 2 / dist) + 0.03;
    return {
      dir: [d[0] / dist, d[1] / dist, d[2] / dist] as [number, number, number],
      cos: Math.cos(radio),
      radiancia: radianciaLuz(l),
    };
  });
}

async function leerPixeles(url: string): Promise<{ w: number; h: number; datos: Uint8ClampedArray; bytes: number }> {
  const r = await fetch(url);
  if (!r.ok) throw new Error(`No se pudo cargar ${url} (${r.status})`);
  const blob = await r.blob();
  const bmp = await createImageBitmap(blob, { colorSpaceConversion: 'none', premultiplyAlpha: 'none' });
  const lienzo = new OffscreenCanvas(bmp.width, bmp.height);
  const ctx = lienzo.getContext('2d', { willReadFrequently: true })!;
  ctx.drawImage(bmp, 0, 0);
  const w = bmp.width, h = bmp.height; // tras close() el ancho y el alto valen 0
  const datos = ctx.getImageData(0, 0, w, h).data;
  bmp.close();
  return { w, h, datos, bytes: blob.size };
}

/**
 * Decodifica a radiancia lineal (RGBA, fila 0 abajo como espera three). Convención del panorama:
 * centro = +x del juego; u crece hacia +z (u = atan2(z, x) / 2π + ½, como `EquirectangularReflectionMapping`), v = 0 arriba.
 */
export function decodificar(w: number, h: number, px: Uint8ClampedArray, k: number, luces: LuzSonda[]): Float32Array {
  const out = new Float32Array(w * h * 4);
  for (let y = 0; y < h; y++) {
    const fila = (h - 1 - y) * w; // DataTexture: la primera fila es la de abajo
    const lat = Math.PI / 2 - ((y + 0.5) / h) * Math.PI;
    for (let x = 0; x < w; x++) {
      const i = (y * w + x) * 4, o = (fila + x) * 4;
      const r = px[i] / 255, g = px[i + 1] / 255, b = px[i + 2] / 255;
      let cr = k * r ** 2.2, cg = k * g ** 2.2, cb = k * b ** 2.2;
      const m = Math.max(r, g, b);
      if (m > UMBRAL) {
        // rampa suave desde UMBRAL hasta 1 para no dejar un borde duro alrededor de las luminarias
        const f = Math.min(1, (m - UMBRAL) / (1 - UMBRAL));
        const lon = ((x + 0.5) / w - 0.5) * 2 * Math.PI;
        const dx = Math.cos(lat) * Math.cos(lon), dy = Math.sin(lat), dz = Math.cos(lat) * Math.sin(lon);
        let luz: LuzSonda | null = null, mejor = -1;
        for (const l of luces) {
          const c = dx * l.dir[0] + dy * l.dir[1] + dz * l.dir[2];
          if (c > l.cos && c > mejor) { mejor = c; luz = l; }
        }
        if (luz) {
          cr += (luz.radiancia[0] - cr) * f; cg += (luz.radiancia[1] - cg) * f; cb += (luz.radiancia[2] - cb) * f;
        } else {
          const e = 1 + (REALCE_OTROS - 1) * f;
          cr *= e; cg *= e; cb *= e;
        }
      }
      out[o] = cr;
      out[o + 1] = cg;
      out[o + 2] = cb;
      out[o + 3] = 1;
    }
  }
  return out;
}

/**
 * Cubo ambiente de un panorama equirectangular: irradiancia de luminancia para las seis
 * orientaciones de los ejes. `lum(x, y)` da la luminancia del téxel (y = 0 arriba).
 * Convención del panorama como en `decodificar`.
 */
export function cuboIrradiancia(w: number, h: number, lum: (x: number, y: number) => number, paso = 4): number[] {
  const cubo = [0, 0, 0, 0, 0, 0];
  const dLon = (2 * Math.PI / w) * paso, dLat = (Math.PI / h) * paso;
  for (let y = paso / 2; y < h; y += paso) {
    const lat = Math.PI / 2 - ((y + 0.5) / h) * Math.PI;
    const cl = Math.cos(lat), dy = Math.sin(lat);
    const dw = dLon * dLat * cl;
    for (let x = paso / 2; x < w; x += paso) {
      const lon = ((x + 0.5) / w - 0.5) * 2 * Math.PI;
      const dx = cl * Math.cos(lon), dz = cl * Math.sin(lon);
      const L = lum(Math.floor(x), Math.floor(y)) * dw;
      if (dx > 0) cubo[0] += L * dx; else cubo[1] -= L * dx;
      if (dy > 0) cubo[2] += L * dy; else cubo[3] -= L * dy;
      if (dz > 0) cubo[4] += L * dz; else cubo[5] -= L * dz;
    }
  }
  return cubo;
}

export interface OpcionesSondas {
  /** Cargar los .hdr (calidad alta). */
  hdr: boolean;
}

export async function cargarSondas(
  datos: DatosNivel,
  base: string,
  renderer: THREE.WebGLRenderer,
  op: OpcionesSondas,
  avisar: (url: string, ok: boolean) => void,
): Promise<Sonda[]> {
  const lista = datos.sondas ?? [];
  if (!lista.length) return [];
  const pmrem = new THREE.PMREMGenerator(renderer);
  pmrem.compileEquirectangularShader();
  const kDefecto = datos.lightmap?.k ?? 1;
  const cajas = separarCajas(
    lista.map((s) => cajaSonda(s.pos, datos.colisiones, datos.limites)),
    lista.map((s) => s.pos),
  );
  // Las descargas van en paralelo; el prefiltrado, de una en una (comparte el PMREMGenerator).
  const fuentes = lista.map(async (s) => {
    const url = base + (op.hdr && s.hdr ? s.hdr : s.archivo);
    if (op.hdr && s.hdr) {
      const r = await fetch(url);
      if (!r.ok) throw new Error(`No se pudo cargar ${url} (${r.status})`);
      const buf = await r.arrayBuffer();
      const d = new HDRLoader().parse(buf) as { width: number; height: number; data: Uint16Array };
      const tex = new THREE.DataTexture(d.data, d.width, d.height, THREE.RGBAFormat, THREE.HalfFloatType);
      tex.flipY = true; // filas de arriba abajo, como la imagen
      const hf = THREE.DataUtils.fromHalfFloat, dd = d.data, w = d.width;
      const cubo = cuboIrradiancia(d.width, d.height, (x, y) => {
        const o = (y * w + x) * 4;
        return 0.2126 * hf(dd[o]) + 0.7152 * hf(dd[o + 1]) + 0.0722 * hf(dd[o + 2]);
      });
      return { url, tex, bytes: buf.byteLength, hdr: true, cubo };
    }
    const { w, h, datos: px, bytes } = await leerPixeles(url);
    // media precisión: el filtrado lineal de texturas float32 no existe en muchos móviles
    const f = decodificar(w, h, px, s.k ?? kDefecto, lucesVistas(s.pos, datos.luces));
    const half = new Uint16Array(f.length);
    for (let j = 0; j < f.length; j++) half[j] = THREE.DataUtils.toHalfFloat(f[j]);
    const tex = new THREE.DataTexture(half, w, h, THREE.RGBAFormat, THREE.HalfFloatType);
    const cubo = cuboIrradiancia(w, h, (x, y) => {
      const o = ((h - 1 - y) * w + x) * 4; // decodificado con la fila 0 abajo
      return 0.2126 * f[o] + 0.7152 * f[o + 1] + 0.0722 * f[o + 2];
    });
    return { url, tex, bytes, hdr: false, cubo };
  });
  for (const f of fuentes) f.catch(() => {}); // los errores se tratan abajo, sonda a sonda
  const sondas: Sonda[] = [];
  for (let i = 0; i < lista.length; i++) {
    const s = lista[i];
    try {
      const { tex, bytes, hdr, cubo } = await fuentes[i];
      tex.mapping = THREE.EquirectangularReflectionMapping;
      tex.colorSpace = THREE.LinearSRGBColorSpace;
      // con mipmaps: así el cubo que se saca de él también los lleva (three copia estos ajustes)
      tex.magFilter = THREE.LinearFilter;
      tex.minFilter = THREE.LinearMipmapLinearFilter;
      tex.generateMipmaps = true;
      tex.needsUpdate = true;
      const rt = pmrem.fromEquirectangular(tex);
      let cuboMip: THREE.Texture | null = null;
      try {
        const c = new THREE.WebGLCubeRenderTarget(TAM_CUBO, { type: THREE.HalfFloatType, depthBuffer: false });
        c.fromEquirectangularTexture(renderer, tex);
        cuboMip = c.texture;
      } catch (e) {
        console.error(e);
      }
      tex.dispose();
      const paralaje = s.caja ? { min: [...s.caja.min] as Vec3, max: [...s.caja.max] as Vec3 } : cajas[i];
      sondas.push({ pos: s.pos, caja: cajas[i], paralaje, mapa: rt.texture, hdr, bytes, cubo, cuboMip });
      avisar(base + s.archivo, true);
    } catch (e) {
      console.error(e);
      avisar(base + s.archivo, false);
    }
  }
  pmrem.dispose();
  return sondas;
}
