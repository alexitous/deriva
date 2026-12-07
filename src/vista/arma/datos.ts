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

async function textura(url: string, srgb: boolean, aniso: number): Promise<{ t: THREE.Texture; bytes: number }> {
  const r = await fetch(url);
  if (!r.ok) throw new Error(`No se pudo cargar ${url} (${r.status})`);
  const blob = await r.blob();
  // imageOrientation 'none': la textura va tal cual (flipY = false, convención glTF)
  const bmp = await createImageBitmap(blob, { imageOrientation: 'none', premultiplyAlpha: 'none', colorSpaceConversion: 'none' });
  const t = new THREE.Texture(bmp);
  t.flipY = false;
  t.colorSpace = srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace;
  t.anisotropy = aniso;
  t.needsUpdate = true;
  return { t, bytes: blob.size };
}

/** Carga `fusil.json`, `fusil.glb` y sus texturas desde `base` (la carpeta `armas/`). */
export async function cargarFusil(base: string, renderer: THREE.WebGLRenderer): Promise<FusilCargado> {
  const rj = await fetch(base + 'fusil.json');
  if (!rj.ok) throw new Error(`No se pudo cargar ${base}fusil.json (${rj.status})`);
  const datos = (await rj.json()) as DatosFusil;
  const aniso = Math.min(4, renderer.capabilities.getMaxAnisotropy());
  const m = datos.materiales.fusil;
  let bytesGlb = 0;
  const [gltf, color, normal, orm, emisivo] = await Promise.all([
    new GLTFLoader().loadAsync(base + datos.modelo, (e) => { bytesGlb = e.total || e.loaded; }),
    textura(base + m.color, true, aniso),
    textura(base + m.normal, false, aniso),
    textura(base + m.orm, false, aniso),
    textura(base + m.emisivo, true, aniso),
  ]);
  return {
    datos,
    escena: gltf.scene,
    texturas: { color: color.t, normal: normal.t, orm: orm.t, emisivo: emisivo.t },
    bytes: bytesGlb + color.bytes + normal.bytes + orm.bytes + emisivo.bytes,
  };
}
