// Carga del nivel bakeado: GLB, texturas, lightmaps, suciedad y sondas, con progreso.
import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import type { DatosNivel } from '../nivel/tipos';
import type { NivelCalidad } from './calidad';
import { cargarSondas, TAM_CUBO, type Sonda } from './sondas';
import type { Caja } from './geometria';

import {
  crearMaterial, crearMaterialBarato, crearUniformes, crearUniformesBarato, fijarVariante, lecturasBarato, lecturasEstandar,
  lodMaximoAtlas, parchear, varianteDeCalidad, MAX_SONDAS, type UniformesBarato, type UniformesMaterial, type UniformesNivel,
  type VarianteNivel,
} from './materiales';

/** Distancia con signo de un punto a una caja (negativa dentro). */
export function distCaja(p: readonly number[], c: Caja): number {
  let fuera = 0, dentro = -Infinity;
  for (let k = 0; k < 3; k++) {
    const q = Math.abs(p[k] - (c.min[k] + c.max[k]) / 2) - (c.max[k] - c.min[k]) / 2;
    fuera += Math.max(q, 0) ** 2;
    dentro = Math.max(dentro, q);
  }
  return Math.sqrt(fuera) + Math.min(dentro, 0);
}

export interface InfoMaterial {
  nombre: string;
  color: boolean;
  normal: boolean;
  lightmap: boolean;
  reflejos: boolean;
  emisivo: boolean;
}

/** Lo que se ha cargado, para comprobarlo desde `lab`. */
export interface EstadoNivel {
  cargado: boolean;
  mallas: number;
  triangulos: number;
  materiales: InfoMaterial[];
  /** Mallas del GLB cuyo material no está en `estacion.json`. */
  sinMaterial: string[];
  lightmap: boolean;
  /** Lightmap de la luminaria averiada cargado (va empaquetado con la suciedad). */
  lightmapAveriada: boolean;
  suciedad: boolean;
  sondas: number;
  /** Sondas que han llegado como HDR (el resto, .webp). */
  sondasHdr: number;
  /** Bytes descargados de las sondas. */
  bytesSondas: number;
  /** Sondas que lee el sombreador (como mucho 4). */
  sondasSombreador: number;
  /** Programas distintos entre los materiales del nivel (debe ser 1). */
  programas: number;
  /** Variante del sombreador vigente (`sombreador`: el de alto, o el barato de medio o bajo). */
  variante: VarianteNivel & { sombreador: NivelCalidad };
  /** Lecturas de textura por píxel del material del nivel: [típicas, peor caso]. */
  lecturas: [number, number];
  /** Texturas de imagen cargadas (color, normales y lightmap; la suciedad y la averiada aparte). */
  texturas: number;
  fallidas: string[];
}

/** Estado antes de cargar nada. */
export const ESTADO_VACIO: EstadoNivel = {
  cargado: false, mallas: 0, triangulos: 0, materiales: [], sinMaterial: [], lightmap: false, lightmapAveriada: false,
  suciedad: false, sondas: 0, sondasHdr: 0, bytesSondas: 0, sondasSombreador: 0, programas: 0,
  variante: { paralaje: false, sucReflejos: false, sombreador: 'alto' }, lecturas: [0, 0], texturas: 0, fallidas: [],
};

export interface NivelCargado {
  grupo: THREE.Group;
  mallas: THREE.Mesh[];
  /** Materiales estándar (los de calidad alta), por nombre. */
  materiales: Map<string, THREE.MeshStandardMaterial>;
  /** Materiales baratos de calidad media y baja, por nombre. */
  baratos: Record<'medio' | 'bajo', Map<string, THREE.ShaderMaterial>>;
  uniformes: UniformesNivel;
  uniformesBarato: UniformesBarato;
  /** Sombreador vigente. */
  sombreador: NivelCalidad;
  sondas: Sonda[];
  estado: EstadoNivel;
  /** Índice en `datos.luces` de la luminaria averiada (-1 si no hay). */
  indiceParpadeo: number;
}

export type Progreso = (fraccion: number, texto: string) => void;

/**
 * Luminaria averiada: la luz de techo encendida del pasillo más alejada del módulo central
 * que no sea la del fondo (se ve desde el inicio y deja luz a ambos lados).
 */
export function elegirParpadeo(datos: DatosNivel): number {
  let mejor = -1, mejorZ = Infinity;
  datos.luces.forEach((l, i) => {
    const encendida = l.tipo === 'techo' && Math.max(...l.color) > 0.5;
    if (encendida && l.pos[2] < -3 && l.pos[2] > -9 && l.pos[2] < mejorZ) { mejor = i; mejorZ = l.pos[2]; }
  });
  return mejor;
}

/** Lee una imagen sin conversión de espacio de color ni alfa premultiplicado. */
async function leerImagen(url: string): Promise<{ w: number; h: number; px: Uint8ClampedArray }> {
  const r = await fetch(url);
  if (!r.ok) throw new Error(`No se pudo cargar ${url} (${r.status})`);
  const bmp = await createImageBitmap(await r.blob(), { colorSpaceConversion: 'none', premultiplyAlpha: 'none' });
  const w = bmp.width, h = bmp.height;
  const ctx = new OffscreenCanvas(w, h).getContext('2d', { willReadFrequently: true })!;
  ctx.drawImage(bmp, 0, 0);
  bmp.close();
  return { w, h, px: ctx.getImageData(0, 0, w, h).data };
}

/**
 * Suciedad (R multiplicador, G desgaste) y lightmap de la averiada en una sola textura RGBA de la
 * UV1: B = canal máximo del lightmap de la averiada (su luz es de un solo color; el tinte de los
 * rebotes varía menos de un 3 %). Una lectura y una textura de 2048² en vez de dos.
 */
export function empaquetarSucAv(
  suc: Uint8ClampedArray | null,
  av: Uint8ClampedArray | null,
  n: number,
): Uint8Array {
  const out = new Uint8Array(n * 4);
  for (let i = 0; i < n; i++) {
    const o = i * 4;
    out[o] = suc ? suc[o] : 255;
    out[o + 1] = suc ? suc[o + 1] : 0;
    out[o + 2] = av ? Math.max(av[o], av[o + 1], av[o + 2]) : 0;
    out[o + 3] = 255;
  }
  return out;
}

/**
 * Lecturas de textura por píxel del material del nivel: [típicas, peor caso]. En alto, cada sonda
 * PMREM son dos lecturas (dos niveles del atlas) y se leen las que pesan (una o, en las
 * transiciones, hasta cuatro); en medio y bajo, cubos con mipmaps (una lectura cada uno).
 */
export function lecturasPorPixel(numSondas: number, sombreador: NivelCalidad = 'alto', v?: VarianteNivel): [number, number] {
  if (sombreador !== 'alto') { const l = lecturasBarato(sombreador === 'medio'); return [l, l]; }
  return lecturasEstandar(numSondas, v);
}

/**
 * Cambia el sombreador de todas las mallas del nivel según la calidad: el estándar (con la
 * variante `v`, para el diagnóstico) en alto, el barato en medio y bajo.
 */
export function calidadNivel(n: NivelCargado, nivel: NivelCalidad, v: VarianteNivel = varianteDeCalidad(nivel)): void {
  for (const m of n.materiales.values()) fijarVariante(m, n.sondas.length, v);
  for (const malla of n.mallas) {
    const std = malla.userData.std as THREE.MeshStandardMaterial | undefined;
    if (!std) continue;
    malla.material = nivel === 'alto' ? std : n.baratos[nivel].get(std.name) ?? std;
  }
  n.sombreador = nivel;
  n.estado.variante = { ...v, sombreador: nivel };
  n.estado.lecturas = lecturasPorPixel(n.sondas.length, nivel, v);
  n.estado.programas = contarProgramas(n);
}

/**
 * Sondas del sombreador barato según la posición de la cámara: A = la de la zona en la que está
 * (o la más cercana), B = la siguiente más cercana (solo se lee en medio). Se hace en CPU una vez
 * por fotograma y solo se tocan los uniformes cuando cambia la elección. Devuelve [A, B].
 */
export function elegirSondasBarato(n: NivelCargado, pos: THREE.Vector3, previa: [number, number] = [-1, -1]): [number, number] {
  const s = n.sondas;
  if (!s.length) return previa;
  let a = 0, b = -1, da = Infinity, db = Infinity;
  const p: [number, number, number] = [pos.x, pos.y, pos.z];
  for (let i = 0; i < s.length; i++) {
    const d = distCaja(p, s[i].caja);
    if (d < da) { b = a; db = da; a = i; da = d; } else if (d < db) { b = i; db = d; }
  }
  if (b < 0) b = a;
  if (a === previa[0] && b === previa[1]) return previa;
  const u = n.uniformesBarato;
  const poner = (i: number, env: { value: THREE.Texture | null }, pos: THREE.Vector3, neg: THREE.Vector3, alt: THREE.Vector2, min: THREE.Vector3, max: THREE.Vector3, sp: THREE.Vector3) => {
    const z = s[i];
    sp.set(...z.pos);
    env.value = z.cuboMip;
    pos.set(z.cubo[0], z.cubo[2], z.cubo[4]);
    neg.set(z.cubo[1], z.cubo[3], z.cubo[5]);
    alt.set(z.paralaje.max[1], z.pos[1]);
    min.set(...z.paralaje.min);
    max.set(...z.paralaje.max);
  };
  poner(a, u.uEnvA, u.uIrrPosA.value, u.uIrrNegA.value, u.uAlturaA.value, u.uCajaMinA.value, u.uCajaMaxA.value, u.uSondaPosA.value);
  poner(b, u.uEnvB, u.uIrrPosB.value, u.uIrrNegB.value, u.uAlturaB.value, u.uCajaMinB.value, u.uCajaMaxB.value, u.uSondaPosB.value);
  return [a, b];
}

/** Programas distintos entre los materiales que llevan ahora las mallas del nivel. */
function contarProgramas(n: NivelCargado): number {
  const claves = new Set<string>();
  for (const m of n.mallas) {
    const mat = m.material as THREE.Material;
    claves.add(mat.type + JSON.stringify(mat.defines ?? {}) + mat.customProgramCacheKey());
  }
  return claves.size;
}

/**
 * Mipmaps de un atlas cortados en el último nivel que no sangra entre celdas (`lodMaximoAtlas`).
 * three reserva el almacenamiento con tantos niveles como haya aquí (`texStorage2D`), así que la
 * textura queda completa y la GPU nunca baja más: `texture()` normal sirve, sin `textureGrad`.
 */
export function nivelesAtlas(tamano: number): number {
  return Math.floor(lodMaximoAtlas(tamano)) + 1;
}

function mipsAtlas(img: CanvasImageSource & { width: number; height: number }): (CanvasImageSource)[] {
  const niveles = nivelesAtlas(img.width);
  const mips: CanvasImageSource[] = [img];
  let w = img.width, h = img.height, previo: CanvasImageSource = img;
  for (let i = 1; i < niveles && w > 1 && h > 1; i++) {
    w = Math.max(1, w >> 1);
    h = Math.max(1, h >> 1);
    const c = document.createElement('canvas');
    c.width = w;
    c.height = h;
    const ctx = c.getContext('2d')!;
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = 'high';
    ctx.drawImage(previo, 0, 0, w, h);
    mips.push(c);
    previo = c;
  }
  return mips;
}

/** La luminaria marcada `averiada: true` en el JSON; si ninguna lo está, la que elige `elegirParpadeo`. */
export function indiceAveriada(datos: DatosNivel): number {
  const i = datos.luces.findIndex((l) => l.averiada);
  return i >= 0 ? i : elegirParpadeo(datos);
}

export async function cargarNivel(
  datos: DatosNivel,
  base: string,
  renderer: THREE.WebGLRenderer,
  progreso: Progreso,
  calidad: NivelCalidad = 'alto',
): Promise<NivelCargado> {
  const fallidas: string[] = [];
  const pesos = new Map<string, [number, number]>(); // url → [cargado, total] en unidades arbitrarias
  let texturas = 0;
  const avisar = (texto: string) => {
    let a = 0, t = 0;
    for (const [c, tot] of pesos.values()) { a += c; t += tot; }
    progreso(t ? a / t : 0, texto);
  };
  const empezar = (url: string, peso = 1) => { pesos.set(url, [0, peso]); avisar(url); };
  const terminar = (url: string, ok: boolean) => {
    const p = pesos.get(url);
    if (p) p[0] = p[1];
    if (!ok) fallidas.push(url);
    avisar(url);
  };

  // Texturas: todas en paralelo; se espera a que terminen antes de mostrar nada.
  const aniso = Math.min(8, renderer.capabilities.getMaxAnisotropy());
  const cargador = new THREE.TextureLoader();
  const pendientes: Promise<unknown>[] = [];
  const cache = new Map<string, THREE.Texture>();

  // Cada textura se crea vacía y se rellena cuando llega la imagen; los fallos quedan anotados.
  // Los atlas no se repiten: bordes fijos y anisotropía moderada (el nivel de mipmap se limita en el shader).
  const cargarTexAsync = (ruta: string, srgb: boolean, atlas = false, repetir = true): THREE.Texture => {
    const url = base + ruta;
    const previa = cache.get(url);
    if (previa) return previa;
    empezar(url);
    const t = new THREE.Texture();
    t.flipY = false;
    t.colorSpace = srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace;
    if (repetir && !atlas) t.wrapS = t.wrapT = THREE.RepeatWrapping;
    t.anisotropy = atlas ? Math.min(4, aniso) : aniso;
    pendientes.push(cargador.loadAsync(url).then(
      (img) => {
        t.image = img.image;
        // atlas: cadena de mipmaps cortada (ver `mipsAtlas`)
        if (atlas && img.image) t.mipmaps = mipsAtlas(img.image as HTMLImageElement) as unknown as typeof t.mipmaps;
        t.needsUpdate = true; texturas++; terminar(url, true);
      },
      () => { terminar(url, false); },
    ));
    cache.set(url, t);
    return t;
  };

  const lmInfo = datos.lightmap;
  let lightmap: THREE.Texture | null = null;
  if (lmInfo) {
    // El lightmap se decodifica a mano en el shader (v^2.2), así que va sin espacio de color.
    lightmap = cargarTexAsync(lmInfo.archivo, false, false, false);
    lightmap.channel = 1;
    lightmap.wrapS = lightmap.wrapT = THREE.ClampToEdgeWrapping;
    lightmap.anisotropy = 1;
    // Sin mipmaps: las cartas del lightmap están pegadas unas a otras y los niveles bajos mezclan
    // cartas vecinas (el techo junto a una luminaria se llevaba la luz del suelo en vistas rasantes).
    // El lightmap es de baja frecuencia: sin mipmaps apenas hay aliasing, y ocupa un 25 % menos.
    lightmap.generateMipmaps = false;
    lightmap.minFilter = THREE.LinearFilter;
  }

  // Suciedad + averiada, empaquetadas en una textura de datos de la UV1.
  const urlSuc = datos.suciedad ? base + datos.suciedad.archivo : null;
  const urlAv = lmInfo?.averiada ? base + lmInfo.averiada : null;
  const leerOpc = (url: string | null) => {
    if (!url) return Promise.resolve(null);
    empezar(url, 2);
    return leerImagen(url).then(
      (r) => { terminar(url, true); return r; },
      (e) => { console.error(e); terminar(url, false); return null; },
    );
  };
  const sucAvP = Promise.all([leerOpc(urlSuc), leerOpc(urlAv)]).then(([suc, av]) => {
    const ref = suc ?? av;
    if (!ref) return { tex: null, suc: false, av: false };
    const n = ref.w * ref.h;
    const ok = (x: typeof suc) => x && x.w === ref.w && x.h === ref.h ? x.px : null;
    const tex = new THREE.DataTexture(empaquetarSucAv(ok(suc), ok(av), n), ref.w, ref.h, THREE.RGBAFormat);
    tex.colorSpace = THREE.NoColorSpace;
    tex.channel = 1;
    tex.minFilter = THREE.LinearFilter; // sin mipmaps, como el lightmap (mismas cartas)
    tex.magFilter = THREE.LinearFilter;
    tex.generateMipmaps = false;
    tex.needsUpdate = true;
    return { tex, suc: !!ok(suc), av: !!ok(av) };
  });

  const urlGlb = base + 'estacion.glb';
  empezar(urlGlb, 4);
  const gltf = new GLTFLoader().loadAsync(urlGlb, (e) => {
    const p = pesos.get(urlGlb);
    if (p && e.total) { p[0] = (4 * e.loaded) / e.total; avisar(urlGlb); }
  }).then((g) => { terminar(urlGlb, true); return g; }, (e) => { terminar(urlGlb, false); throw e; });

  // En calidad alta, panoramas HDR (unos 5 MB en total: la descarga sigue por debajo de 25 MB).
  const hdr = calidad === 'alto';
  for (const s of datos.sondas ?? []) empezar(base + s.archivo, hdr && s.hdr ? 8 : 2);
  const sondasP = cargarSondas(datos, base, renderer, { hdr }, (url, ok) => terminar(url, ok));

  const indiceParpadeo = indiceAveriada(datos);
  const [g, sondas, sucAv] = await Promise.all([gltf, sondasP, sucAvP]);
  const uniformes = crearUniformes(datos, sondas, indiceParpadeo, sucAv.tex);
  const variante = varianteDeCalidad(calidad);

  const materiales = new Map<string, THREE.MeshStandardMaterial>();
  const propiosDe = new Map<string, UniformesMaterial>();
  const tex = { cargar: (ruta: string, srgb: boolean, atlas: boolean) => cargarTexAsync(ruta, srgb, atlas) };
  for (const [nombre, m] of Object.entries(datos.materiales ?? {})) {
    const { mat, propios } = crearMaterial(nombre, m, tex, lightmap, sondas[0]?.mapa ?? null);
    parchear(mat, uniformes, propios, sondas.length, variante);
    materiales.set(nombre, mat);
    propiosDe.set(nombre, propios);
  }
  // Sombreador barato (medio y bajo): mismas texturas y parámetros, otro programa.
  const uniformesBarato = crearUniformesBarato();
  uniformesBarato.uMipMax.value = Math.log2(TAM_CUBO);
  const baratos = { medio: new Map<string, THREE.ShaderMaterial>(), bajo: new Map<string, THREE.ShaderMaterial>() };
  for (const [nombre, mat] of materiales) {
    for (const k of ['medio', 'bajo'] as const) {
      baratos[k].set(nombre, crearMaterialBarato(mat, propiosDe.get(nombre)!, uniformes, uniformesBarato, k === 'medio'));
    }
  }
  await Promise.all(pendientes);

  const grupo = new THREE.Group();
  grupo.name = 'nivel';
  const mallas: THREE.Mesh[] = [];
  const sinMaterial: string[] = [];
  let triangulos = 0;
  g.scene.updateMatrixWorld(true);
  g.scene.traverse((o) => {
    const m = o as THREE.Mesh;
    if (!m.isMesh) return;
    const nombre = (m.material as THREE.Material).name;
    const mat = materiales.get(nombre);
    if (!mat) sinMaterial.push(`${m.name}:${nombre}`);
    (m.material as THREE.Material).dispose();
    m.material = mat ?? new THREE.MeshStandardMaterial({ color: 0xff00ff });
    if (mat) m.userData.std = mat;
    if (!m.geometry.getAttribute('uv1')) sinMaterial.push(`${m.name}: sin UV1`);
    m.castShadow = true;
    m.receiveShadow = true;
    m.matrixAutoUpdate = false;
    const idx = m.geometry.index;
    triangulos += (idx ? idx.count : m.geometry.getAttribute('position').count) / 3;
    mallas.push(m);
  });
  for (const m of mallas) {
    m.applyMatrix4(m.parent!.matrixWorld);
    m.updateMatrix();
    grupo.add(m);
  }

  const estado: EstadoNivel = {
    cargado: true,
    mallas: mallas.length,
    triangulos,
    materiales: [...materiales.values()].map((m) => ({
      nombre: m.name,
      color: !!m.map?.image,
      normal: !!m.normalMap?.image,
      lightmap: !!m.lightMap?.image,
      reflejos: !!m.envMap,
      emisivo: m.emissive.getHex() !== 0,
    })),
    sinMaterial,
    lightmap: !!lightmap?.image,
    lightmapAveriada: sucAv.av,
    suciedad: sucAv.suc,
    sondas: sondas.length,
    sondasHdr: sondas.filter((x) => x.hdr).length,
    bytesSondas: sondas.reduce((a, x) => a + x.bytes, 0),
    sondasSombreador: Math.min(sondas.length, MAX_SONDAS),
    programas: new Set([...materiales.values()].map((m) => m.customProgramCacheKey())).size,
    variante: { ...variante, sombreador: 'alto' },
    lecturas: lecturasPorPixel(sondas.length),
    texturas,
    fallidas,
  };
  progreso(1, 'listo');
  const n: NivelCargado = { grupo, mallas, materiales, baratos, uniformes, uniformesBarato, sombreador: 'alto', sondas, estado, indiceParpadeo };
  calidadNivel(n, calidad);
  return n;
}
