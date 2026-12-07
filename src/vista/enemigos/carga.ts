// Carga del reptador: JSON, GLB (sin imágenes) y las cuatro texturas del atlas.
import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import type { DatosReptador } from './datos';

export interface TexturasReptador {
  color: THREE.Texture;
  normal: THREE.Texture;
  orm: THREE.Texture;
  emisivo: THREE.Texture;
}

export interface ReptadorCargado {
  datos: DatosReptador;
  escena: THREE.Group;
  texturas: TexturasReptador;
  /** Bytes descargados (GLB + texturas). */
  bytes: number;
}

async function textura(url: string, srgb: boolean, aniso: number): Promise<{ t: THREE.Texture; bytes: number }> {
  const r = await fetch(url);
  if (!r.ok) throw new Error(`No se pudo cargar ${url} (${r.status})`);
  const blob = await r.blob();
  // tal cual: convención glTF (flipY = false)
  const bmp = await createImageBitmap(blob, { imageOrientation: 'none', premultiplyAlpha: 'none', colorSpaceConversion: 'none' });
  const t = new THREE.Texture(bmp);
  t.flipY = false;
  t.colorSpace = srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace;
  t.anisotropy = aniso;
  t.needsUpdate = true;
  return { t, bytes: blob.size };
}

/** Carga `reptador.json`, su GLB y sus texturas desde `base` (la carpeta `enemigos/`). */
export async function cargarReptador(base: string, renderer: THREE.WebGLRenderer): Promise<ReptadorCargado> {
  const rj = await fetch(base + 'reptador.json');
  if (!rj.ok) throw new Error(`No se pudo cargar ${base}reptador.json (${rj.status})`);
  const datos = (await rj.json()) as DatosReptador;
  const aniso = Math.min(4, renderer.capabilities.getMaxAnisotropy());
  const m = datos.materiales.reptador;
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
