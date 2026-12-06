// Carga del nivel bakeado: GLB, texturas, lightmap y sondas, con progreso.
import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import type { DatosNivel } from '../nivel/tipos';
import { cargarSondas, type Sonda } from './sondas';
import { crearMaterial, crearUniformes, parchear, type UniformesNivel } from './materiales';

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
  sondas: number;
  texturas: number;
  fallidas: string[];
}

export interface NivelCargado {
  grupo: THREE.Group;
  mallas: THREE.Mesh[];
  materiales: Map<string, THREE.MeshStandardMaterial>;
  uniformes: UniformesNivel;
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

export async function cargarNivel(
  datos: DatosNivel,
  base: string,
  renderer: THREE.WebGLRenderer,
  progreso: Progreso,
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
  const cargarTexAsync = (ruta: string, srgb: boolean, repetir = true): THREE.Texture => {
    const url = base + ruta;
    const previa = cache.get(url);
    if (previa) return previa;
    empezar(url);
    const t = new THREE.Texture();
    t.flipY = false;
    t.colorSpace = srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace;
    if (repetir) t.wrapS = t.wrapT = THREE.RepeatWrapping;
    t.anisotropy = aniso;
    pendientes.push(cargador.loadAsync(url).then(
      (img) => { t.image = img.image; t.needsUpdate = true; texturas++; terminar(url, true); },
      () => { terminar(url, false); },
    ));
    cache.set(url, t);
    return t;
  };

  const lmInfo = datos.lightmap;
  let lightmap: THREE.Texture | null = null;
  if (lmInfo) {
    // El lightmap se decodifica a mano en el shader (v^2.2), así que va sin espacio de color.
    lightmap = cargarTexAsync(lmInfo.archivo, false, false);
    lightmap.channel = 1;
    lightmap.wrapS = lightmap.wrapT = THREE.ClampToEdgeWrapping;
    lightmap.anisotropy = 1;
  }

  const urlGlb = base + 'estacion.glb';
  empezar(urlGlb, 4);
  const gltf = new GLTFLoader().loadAsync(urlGlb, (e) => {
    const p = pesos.get(urlGlb);
    if (p && e.total) { p[0] = (4 * e.loaded) / e.total; avisar(urlGlb); }
  }).then((g) => { terminar(urlGlb, true); return g; }, (e) => { terminar(urlGlb, false); throw e; });

  for (const s of datos.sondas ?? []) empezar(base + s.archivo, 2);
  const sondasP = cargarSondas(datos, base, renderer, (url, ok) => terminar(url, ok));

  const indiceParpadeo = elegirParpadeo(datos);
  const [g, sondas] = await Promise.all([gltf, sondasP]);
  const uniformes = crearUniformes(datos, sondas, indiceParpadeo);
  const k = lmInfo?.k ?? 1;

  const materiales = new Map<string, THREE.MeshStandardMaterial>();
  const tex = { cargar: (ruta: string, srgb: boolean) => cargarTexAsync(ruta, srgb) };
  for (const [nombre, m] of Object.entries(datos.materiales ?? {})) {
    const mat = crearMaterial(nombre, m, tex, lightmap, k, sondas[0]?.mapa ?? null);
    parchear(mat, uniformes, sondas.length);
    materiales.set(nombre, mat);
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
    sondas: sondas.length,
    texturas,
    fallidas,
  };
  progreso(1, 'listo');
  return { grupo, mallas, materiales, uniformes, sondas, estado, indiceParpadeo };
}
