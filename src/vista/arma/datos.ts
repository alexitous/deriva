// Datos del fusil (`public/armas/fusil.json`) y carga del GLB con sus texturas.

import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';

type V3 = [number, number, number];
type V2 = [number, number];

export interface DatosFusil {
  version: number;
  modelo: string;
  largo_m: number;
  caja: { min: V3; max: V3 };
  triangulos: Record<string, number>;
  partes: {
    cuerpo: { nodo: string; pivote: V3 };
    cargador: { nodo: string; pivote: V3; extraccion: V3; recorrido_m: number };
    palanca: { nodo: string; pivote: V3; eje: V3; recorrido_m: number };
    gatillo: { nodo: string; pivote: V3; eje: V3; giro_grados: number };
  };
  puntos: { boca: V3; mira: V3; mano: V3 };
  materiales: {
    fusil: { color: string; normal: string; orm: string; emisivo: string; intensidad_emisiva: number };
    cristal: { color: V3; opacidad: number; rugosidad: number; metal: number; ior: number };
  };
  pantalla: {
    uv: { abajo_izq: V2; abajo_der: V2; arriba_der: V2; arriba_izq: V2 };
    color_emision: V3;
  };
}

export interface TexturasFusil {
  color: THREE.Texture;
  normal: THREE.Texture;
  orm: THREE.Texture;
  emisivo: THREE.Texture;
}

export interface FusilCargado {
  datos: DatosFusil;
  escena: THREE.Group;
  texturas: TexturasFusil;
  /** Bytes descargados (GLB + texturas), para el informe. */
  bytes: number;
}

/** Opciones de la carga: `reserva` usa el camino más conservador; `fase` avisa de cada paso y lo que tardó. */
export interface OpcionesCarga {
  reserva?: boolean;
  fase?: (nombre: string, ms: number) => void;
}

/**
 * Imagen decodificada. Camino normal: `createImageBitmap` sin orientar ni premultiplicar. Reserva (si
 * el normal falla o no responde): un `<img>` decodificado, que entienden todos los navegadores.
 */
async function imagen(blob: Blob, reserva: boolean): Promise<{ img: TexImageSource & { width: number; height: number }; bmp: boolean }> {
  if (!reserva) {
    try {
      return { img: await createImageBitmap(blob, { imageOrientation: 'none', premultiplyAlpha: 'none', colorSpaceConversion: 'none' }), bmp: true };
    } catch (e) {
      console.warn('Arma: createImageBitmap falló, se usa <img>', e);
    }
  }
  const url = URL.createObjectURL(blob);
  try {
    const img = new Image();
    img.src = url;
    await img.decode();
    return { img, bmp: false };
  } finally {
    URL.revokeObjectURL(url);
  }
}

async function textura(url: string, srgb: boolean, aniso: number, reserva = false): Promise<{ t: THREE.Texture; bytes: number }> {
  const r = await fetch(url);
  if (!r.ok) throw new Error(`No se pudo cargar ${url} (${r.status})`);
  const blob = await r.blob();
  // tal cual: la textura va sin voltear (flipY = false, convención glTF)
  const { img } = await imagen(blob, reserva);
  const t = new THREE.Texture(img as THREE.Texture['image']);
  t.flipY = false;
  t.colorSpace = srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace;
  t.anisotropy = aniso;
  t.needsUpdate = true;
  return { t, bytes: blob.size };
}

/** Carga `fusil.json`, `fusil.glb` y sus texturas desde `base` (la carpeta `armas/`). */
export async function cargarFusil(base: string, renderer: THREE.WebGLRenderer, op: OpcionesCarga = {}): Promise<FusilCargado> {
  const reserva = !!op.reserva;
  const fase = op.fase ?? (() => {});
  let t0 = performance.now();
  fase('json', 0);
  const rj = await fetch(base + 'fusil.json', reserva ? { cache: 'reload' } : undefined);
  if (!rj.ok) throw new Error(`No se pudo cargar ${base}fusil.json (${rj.status})`);
  const datos = (await rj.json()) as DatosFusil;
  fase('json', performance.now() - t0);
  const aniso = Math.min(4, renderer.capabilities.getMaxAnisotropy());
  const m = datos.materiales.fusil;
  let bytesGlb = 0;
  t0 = performance.now();
  fase('descarga', 0);
  // GLB: en la reserva se descarga entero y se interpreta aparte (sin el cargador con progreso).
  const glb = reserva
    ? fetch(base + datos.modelo, { cache: 'reload' }).then(async (r) => {
      if (!r.ok) throw new Error(`No se pudo cargar ${base}${datos.modelo} (${r.status})`);
      const buf = await r.arrayBuffer();
      bytesGlb = buf.byteLength;
      return new GLTFLoader().parseAsync(buf, base);
    })
    : new GLTFLoader().loadAsync(base + datos.modelo, (e) => { bytesGlb = e.total || e.loaded; });
  const [gltf, color, normal, orm, emisivo] = await Promise.all([
    glb,
    textura(base + m.color, true, aniso, reserva),
    textura(base + m.normal, false, aniso, reserva),
    textura(base + m.orm, false, aniso, reserva),
    textura(base + m.emisivo, true, aniso, reserva),
  ]);
  fase('descarga', performance.now() - t0);
  return {
    datos,
    escena: gltf.scene,
    texturas: { color: color.t, normal: normal.t, orm: orm.t, emisivo: emisivo.t },
    bytes: bytesGlb + color.bytes + normal.bytes + orm.bytes + emisivo.bytes,
  };
}
