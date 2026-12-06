// Sondas de reflexión: panoramas equirectangulares → mapas de entorno prefiltrados (PMREM).
import * as THREE from 'three';
import type { DatosNivel, Vec3 } from '../nivel/tipos';
import { cajaSonda, separarCajas, type Caja } from './geometria';

export interface Sonda {
  pos: Vec3;
  caja: Caja;
  mapa: THREE.Texture;
}

/**
 * Los panoramas vienen codificados como el lightmap (`clip(radiancia / k) ** (1/2.2)`), así que
 * las luminarias llegan recortadas a `k`. En Blender lo que se refleja en el metal es la luz de
 * área que hay bajo cada difusor (42 W en 0,3 × 0,9 m → radiancia ≈ 42 / (π · 0,27) ≈ 50), no el
 * difusor. Para recuperarlo, los téxeles saturados que apuntan a una luz de `estacion.json` se
 * reescalan a la radiancia de esa luz; el resto de saturados, a `REALCE_OTROS`.
 * (El JSON no trae la potencia de las luces: si el generador la cambia, hay que cambiar esto.)
 */
const RADIANCIA_TECHO = 45;
const RADIANCIA_EMERGENCIA = 14;
const REALCE_OTROS = 2;
const UMBRAL = 0.985;

interface LuzSonda { dir: [number, number, number]; cos: number; radiancia: [number, number, number] }

function lucesVistas(pos: Vec3, luces: DatosNivel['luces']): LuzSonda[] {
  return luces.map((l) => {
    const d = [l.pos[0] - pos[0], l.pos[1] - pos[1], l.pos[2] - pos[2]];
    const dist = Math.hypot(d[0], d[1], d[2]) || 1;
    const nivel = Math.max(...l.color);
    const emerg = l.tipo === 'emergencia';
    const escala = emerg ? RADIANCIA_EMERGENCIA : RADIANCIA_TECHO * nivel;
    // radio angular de la luminaria (0,5 m de semidiagonal) con margen para el antialiasing
    const radio = Math.atan((emerg ? 0.2 : 0.55) / dist) + 0.03;
    return {
      dir: [d[0] / dist, d[1] / dist, d[2] / dist] as [number, number, number],
      cos: Math.cos(radio),
      radiancia: l.color.map((c) => (c / nivel) * escala) as [number, number, number],
    };
  });
}

async function leerPixeles(url: string): Promise<{ w: number; h: number; datos: Uint8ClampedArray }> {
  const r = await fetch(url);
  if (!r.ok) throw new Error(`No se pudo cargar ${url} (${r.status})`);
  const bmp = await createImageBitmap(await r.blob(), { colorSpaceConversion: 'none', premultiplyAlpha: 'none' });
  const lienzo = new OffscreenCanvas(bmp.width, bmp.height);
  const ctx = lienzo.getContext('2d', { willReadFrequently: true })!;
  ctx.drawImage(bmp, 0, 0);
  const w = bmp.width, h = bmp.height; // tras close() el ancho y el alto valen 0
  const datos = ctx.getImageData(0, 0, w, h).data;
  bmp.close();
  return { w, h, datos };
}

/**
 * Decodifica a radiancia lineal (RGBA, fila 0 abajo como espera three). Convención del panorama:
 * centro = +x del juego; u crece hacia +z (u = atan2(z, x) / 2π + ½, como `EquirectangularReflectionMapping`), v = 0 arriba.
 */
function decodificar(w: number, h: number, px: Uint8ClampedArray, k: number, luces: LuzSonda[]): Float32Array {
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

export async function cargarSondas(
  datos: DatosNivel,
  base: string,
  renderer: THREE.WebGLRenderer,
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
  const sondas: Sonda[] = [];
  for (let i = 0; i < lista.length; i++) {
    const s = lista[i] as typeof lista[number] & { k?: number };
    const url = base + s.archivo;
    try {
      const { w, h, datos: px } = await leerPixeles(url);
      // media precisión: el filtrado lineal de texturas float32 no existe en muchos móviles
      const f = decodificar(w, h, px, s.k ?? kDefecto, lucesVistas(s.pos, datos.luces));
      const half = new Uint16Array(f.length);
      for (let j = 0; j < f.length; j++) half[j] = THREE.DataUtils.toHalfFloat(f[j]);
      const tex = new THREE.DataTexture(half, w, h, THREE.RGBAFormat, THREE.HalfFloatType);
      tex.mapping = THREE.EquirectangularReflectionMapping;
      tex.colorSpace = THREE.LinearSRGBColorSpace;
      tex.magFilter = tex.minFilter = THREE.LinearFilter;
      tex.needsUpdate = true;
      const rt = pmrem.fromEquirectangular(tex);
      tex.dispose();
      sondas.push({ pos: s.pos, caja: cajas[i], mapa: rt.texture });
      avisar(url, true);
    } catch (e) {
      console.error(e);
      avisar(url, false);
    }
  }
  pmrem.dispose();
  return sondas;
}
