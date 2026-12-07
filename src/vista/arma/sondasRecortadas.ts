// Entorno de los renders de referencia del arma y del dron: el panorama .webp de cada sonda
// decodificado como en Blender (`k · v^2.2`, con las luminarias recortadas a k y sin devolverles su
// radiancia), prefiltrado para reflejos. Es la luz con la que se ajustaron sus materiales
// (`tools/armas/fusil.py`, `tools/enemigos/reptador.py`). Las sondas HDR del nivel llevan las
// luminarias a su radiancia real (≈ 50 frente a 1,5): en un metal rugoso ese brillo se reparte en
// un velo gris uniforme que lava el pavonado del arma y la pintura del dron.
// Se generan una vez por vista y las comparten el arma y los reptadores.
import * as THREE from 'three';
import type { DatosNivel } from '../../nivel/tipos';

/** Ancho del panorama que se prefiltra (512 × 256 → mapa de 128 por cara: sobra para metal rugoso). */
const ANCHO = 512;

async function pixeles(url: string): Promise<{ w: number; h: number; px: Uint8ClampedArray }> {
  const r = await fetch(url);
  if (!r.ok) throw new Error(`No se pudo cargar ${url} (${r.status})`);
  const bmp = await createImageBitmap(await r.blob(), { colorSpaceConversion: 'none', premultiplyAlpha: 'none' });
  const w = Math.min(ANCHO, bmp.width), h = Math.max(1, Math.round((bmp.height * w) / bmp.width));
  const lienzo = new OffscreenCanvas(w, h);
  const g = lienzo.getContext('2d', { willReadFrequently: true })!;
  g.drawImage(bmp, 0, 0, w, h);
  bmp.close();
  return { w, h, px: g.getImageData(0, 0, w, h).data };
}

/**
 * `k · v^2.2` por canal, como el nodo Gamma 2,2 × Strength k del mundo de Blender: las luminarias se
 * quedan recortadas a k. Media precisión, con la primera fila abajo (como espera `DataTexture`).
 */
export function decodificarRecortada(w: number, h: number, px: ArrayLike<number>, k: number): Uint16Array {
  const tabla = new Uint16Array(256);
  for (let v = 0; v < 256; v++) tabla[v] = THREE.DataUtils.toHalfFloat(k * (v / 255) ** 2.2);
  const uno = THREE.DataUtils.toHalfFloat(1);
  const out = new Uint16Array(w * h * 4);
  for (let y = 0; y < h; y++) {
    const fila = (h - 1 - y) * w;
    for (let x = 0; x < w; x++) {
      const i = (y * w + x) * 4, o = (fila + x) * 4;
      out[o] = tabla[px[i]];
      out[o + 1] = tabla[px[i + 1]];
      out[o + 2] = tabla[px[i + 2]];
      out[o + 3] = uno;
    }
  }
  return out;
}

const porRenderer = new WeakMap<THREE.WebGLRenderer, Promise<(THREE.Texture | null)[]>>();

/**
 * Mapas de entorno recortados, uno por sonda de `datos.sondas` (null si falla una). La primera
 * llamada los genera; las demás reciben la misma promesa.
 */
export function sondasRecortadas(datos: DatosNivel, base: string, renderer: THREE.WebGLRenderer): Promise<(THREE.Texture | null)[]> {
  let p = porRenderer.get(renderer);
  if (!p) {
    p = generar(datos, base, renderer);
    porRenderer.set(renderer, p);
  }
  return p;
}

async function generar(datos: DatosNivel, base: string, renderer: THREE.WebGLRenderer): Promise<(THREE.Texture | null)[]> {
  const lista = datos.sondas ?? [];
  const kDef = datos.lightmap?.k ?? 1;
  const fuentes = await Promise.all(lista.map((s) => pixeles(base + s.archivo).catch((e) => { console.warn('Sonda recortada:', e); return null; })));
  const pmrem = new THREE.PMREMGenerator(renderer);
  const out: (THREE.Texture | null)[] = [];
  for (let i = 0; i < lista.length; i++) {
    const f = fuentes[i];
    if (!f) { out.push(null); continue; }
    const half = decodificarRecortada(f.w, f.h, f.px, lista[i].k ?? kDef);
    const tex = new THREE.DataTexture(half, f.w, f.h, THREE.RGBAFormat, THREE.HalfFloatType);
    tex.mapping = THREE.EquirectangularReflectionMapping;
    tex.colorSpace = THREE.LinearSRGBColorSpace;
    tex.magFilter = tex.minFilter = THREE.LinearFilter;
    tex.generateMipmaps = false;
    tex.needsUpdate = true;
    const rt = pmrem.fromEquirectangular(tex);
    tex.dispose();
    out.push(rt.texture);
  }
  pmrem.dispose();
  return out;
}
