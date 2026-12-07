// Luz del sitio para el arma: el «cubo ambiente» (ver `ambiente.ts`) medido contra el nivel bakeado.
// Los rayos van contra una rejilla de los triángulos del nivel (`rayos.ts`).
// - Indirecta: 26 rayos desde el arma; en cada impacto, radiancia = albedo de la superficie (media de
//   su textura de color × color de vértice) × lightmap decodificado (`k · v^2.2`, la radiancia de una
//   superficie blanca, lo mismo que suma el material del nivel).
// - Directa: cada luminaria del JSON como emisor de área (radiancia del difusor × área), con un rayo
//   de sombra. La averiada va en su propio cubo para multiplicarla por su parpadeo en cada fotograma.
// Los resultados se guardan por celda de 25 cm: en régimen no cuesta nada. Al entrar en una celda nueva
// los rayos se reparten entre varios fotogramas (`muestraEscalonada`, H5.2): mientras tanto vale la
// muestra anterior.
// `tinte` (luz local / luz en la sonda) lo siguen usando los drones (`enemigos/entorno.ts`).
import * as THREE from 'three';
import type { LuzNivel } from '../../nivel/tipos';
import { cuboDeMuestras, cuboVacio, DIRECCIONES, luzArea, sumarDireccional, type Cubo, type RGB } from './ambiente';
import { radianciaLuz } from '../luces';
import { impactoVacio, type Impacto, type RejillaRayos } from './rayos';

const CELDA = 0.25;
/** Clave numérica de una celda (sin cadenas: no reserva memoria en cada fotograma). */
const claveCelda = (cx: number, cy: number, cz: number) => ((cx + 2048) * 4096 + (cy + 2048)) * 4096 + (cz + 2048);
const ALCANCE = 14;
/** Albedo cuando la superficie no tiene textura legible. */
const ALBEDO_DEFECTO: RGB = [0.35, 0.35, 0.35];

export interface MuestraLuz {
  /** Irradiancia indirecta (rebotes en las superficies del nivel). */
  indirecta: Cubo;
  /** Irradiancia directa de las luminarias fijas, con sombras. */
  directa: Cubo;
  /** Directa de la luminaria averiada a plena potencia (se multiplica por su parpadeo). */
  averiada: Cubo;
}

interface Emisor {
  pos: [number, number, number];
  normal: [number, number, number];
  radiancia: [number, number, number];
  area: number;
  averiada: boolean;
}

/** Emisores de las luces del JSON: las de techo miran abajo; la de emergencia, al pasillo (+z). */
export function emisores(luces: readonly LuzNivel[]): Emisor[] {
  return luces.map((l) => {
    const t = l.tamano ?? (l.tipo === 'emergencia' ? [0.26, 0.11] : [0.3, 0.9]);
    return {
      pos: [...l.pos] as [number, number, number],
      normal: (l.tipo === 'emergencia' ? [0, 0, 1] : [0, -1, 0]) as [number, number, number],
      radiancia: radianciaLuz(l),
      area: t[0] * t[1],
      averiada: !!l.averiada,
    };
  });
}

/** Media lineal del color de una textura sRGB (reducida a 32 × 32). */
export function albedoTextura(img: CanvasImageSource & { width: number; height: number }): RGB | null {
  try {
    const n = 32;
    const c = document.createElement('canvas');
    c.width = c.height = n;
    const g = c.getContext('2d', { willReadFrequently: true })!;
    g.imageSmoothingQuality = 'high';
    g.drawImage(img, 0, 0, n, n);
    const px = g.getImageData(0, 0, n, n).data;
    let r = 0, gg = 0, b = 0;
    for (let i = 0; i < px.length; i += 4) {
      r += (px[i] / 255) ** 2.2; gg += (px[i + 1] / 255) ** 2.2; b += (px[i + 2] / 255) ** 2.2;
    }
    const m = px.length / 4;
    return [r / m, gg / m, b / m];
  } catch {
    return null;
  }
}

export class LuzLocal {
  private readonly cache = new Map<number, MuestraLuz>();
  private readonly visibles = new Map<number, boolean>();
  private readonly ids = new Map<string, number>();
  /** Muestra a medias (celda nueva repartida en varios fotogramas) y la última completa. */
  private trabajo: { clave: number; centro: THREE.Vector3; paso: number; res: MuestraLuz } | null = null;
  private ultima: MuestraLuz | null = null;
  private readonly dTmp = new THREE.Vector3();
  private readonly dirTmp = [0, 0, 0];
  private readonly eTmp = [0, 0, 0];
  private readonly qTmp = [0, 0, 0];
  private readonly lmTmp: RGB = [0, 0, 0];
  private readonly albTmp: RGB = [0, 0, 0];
  private readonly px: Uint8ClampedArray;
  private readonly w: number;
  private readonly h: number;
  private readonly imp: Impacto = impactoVacio();
  private readonly rad: RGB[] = DIRECCIONES.map(() => [0, 0, 0]);
  private readonly emis: Emisor[];
  /** Rayos lanzados en total y milisegundos gastados en muestrear (para medir el coste). */
  rayos = 0;
  ms = 0;

  /**
   * `rejilla`: triángulos del nivel; `albedos[i]`: albedo medio del material de la malla `i` de la
   * rejilla (null = sin textura legible).
   */
  constructor(
    readonly rejilla: RejillaRayos,
    private readonly albedos: readonly (RGB | null)[],
    imagen: CanvasImageSource & { width: number; height: number },
    private readonly k: number,
    luces: readonly LuzNivel[],
  ) {
    const lienzo = document.createElement('canvas');
    this.w = lienzo.width = imagen.width;
    this.h = lienzo.height = imagen.height;
    const g = lienzo.getContext('2d', { willReadFrequently: true })!;
    g.drawImage(imagen, 0, 0);
    this.px = g.getImageData(0, 0, this.w, this.h).data;
    this.emis = emisores(luces);
  }

  /** Radiancia de una superficie blanca en (u, v) de UV1 (convención glTF: v hacia abajo, flipY = false). */
  private leer(u: number, v: number, out: RGB): RGB {
    const x = Math.min(this.w - 1, Math.max(0, Math.floor(u * this.w)));
    const y = Math.min(this.h - 1, Math.max(0, Math.floor(v * this.h)));
    // media de 3 × 3 téxeles: el punto puede caer en el borde de una isla
    let r = 0, g = 0, b = 0, n = 0;
    for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
      const xx = x + dx, yy = y + dy;
      if (xx < 0 || yy < 0 || xx >= this.w || yy >= this.h) continue;
      const i = (yy * this.w + xx) * 4;
      const cr = this.px[i], cg = this.px[i + 1], cb = this.px[i + 2];
      if (cr + cg + cb === 0) continue; // relleno negro entre islas
      r += (cr / 255) ** 2.2; g += (cg / 255) ** 2.2; b += (cb / 255) ** 2.2; n++;
    }
    if (!n) { out[0] = out[1] = out[2] = 0; return out; }
    out[0] = (r / n) * this.k; out[1] = (g / n) * this.k; out[2] = (b / n) * this.k;
    return out;
  }

  /** Albedo en un impacto: el medio de su material × el color de vértice de la cara. */
  albedoEn(h: Impacto, out: RGB): RGB {
    const base = this.albedos[h.malla] ?? ALBEDO_DEFECTO;
    out[0] = base[0] * h.color[0]; out[1] = base[1] * h.color[1]; out[2] = base[2] * h.color[2];
    return out;
  }

  /** Primer impacto contra el nivel (`d` unitario). El resultado se reutiliza en la siguiente llamada. */
  rayo(o: THREE.Vector3, d: THREE.Vector3, far: number): Impacto | null {
    this.rayos++;
    return this.rejilla.rayo(o.x, o.y, o.z, d.x, d.y, d.z, far, this.imp);
  }

  /** Si desde la celda de `p` se ve el punto `q` (guardado por celda y por `id`). */
  visibleDesde(p: THREE.Vector3, q: readonly number[], id: string): boolean {
    const cx = Math.round(p.x / CELDA), cy = Math.round(p.y / CELDA), cz = Math.round(p.z / CELDA);
    let n = this.ids.get(id);
    if (n === undefined) this.ids.set(id, (n = this.ids.size));
    const clave = claveCelda(cx, cy, cz) * 16 + (n % 16);
    const previa = this.visibles.get(clave);
    if (previa !== undefined) return previa;
    const o = new THREE.Vector3(cx * CELDA, cy * CELDA, cz * CELDA);
    const d = new THREE.Vector3(q[0] - o.x, q[1] - o.y, q[2] - o.z);
    const dist = d.length();
    const vis = dist < 1e-3 || !this.rayo(o, d.normalize(), Math.max(0, dist - 0.05));
    if (this.visibles.size > 4000) this.visibles.clear();
    this.visibles.set(clave, vis);
    return vis;
  }

  /** Mide la luz en `p` (coordenadas de juego). Resultado guardado por celda. */
  muestra(p: THREE.Vector3): MuestraLuz {
    return this.muestraEscalonada(p, Infinity);
  }

  /**
   * Como `muestra`, pero en una celda nueva lanza como mucho `rayos` rayos en esta llamada: si no le
   * da para acabar, devuelve la última muestra completa y sigue en las siguientes llamadas.
   */
  muestraEscalonada(p: THREE.Vector3, rayos: number): MuestraLuz {
    const cx = Math.round(p.x / CELDA), cy = Math.round(p.y / CELDA), cz = Math.round(p.z / CELDA);
    const clave = claveCelda(cx, cy, cz);
    const previa = this.cache.get(clave);
    if (previa) return (this.ultima = previa);
    let tr = this.trabajo;
    if (!tr || tr.clave !== clave) {
      tr = this.trabajo = {
        clave, centro: new THREE.Vector3(cx * CELDA, cy * CELDA, cz * CELDA), paso: 0,
        res: { indirecta: cuboVacio(), directa: cuboVacio(), averiada: cuboVacio() },
      };
    }
    // la primera vez no hay muestra anterior que dar: se mide entera
    const limite = this.ultima ? rayos : Infinity;
    if (!this.avanzar(tr, limite)) return this.ultima!;
    this.trabajo = null;
    if (this.cache.size > 4000) this.cache.clear();
    this.cache.set(clave, tr.res);
    return (this.ultima = tr.res);
  }

  /** Lanza hasta `limite` rayos más de la muestra a medias. Devuelve true si la ha terminado. */
  private avanzar(tr: { centro: THREE.Vector3; paso: number; res: MuestraLuz }, limite: number): boolean {
    const t0 = performance.now();
    const centro = tr.centro, d = this.dTmp;
    const lm = this.lmTmp, alb = this.albTmp;
    const nDir = DIRECCIONES.length, total = nDir + this.emis.length;
    let hechos = 0;
    while (tr.paso < total && hechos < limite) {
      const i = tr.paso++;
      hechos++;
      if (i < nDir) {
        // indirecta: lo que se ve en cada dirección
        const dir = DIRECCIONES[i];
        const hit = this.rayo(centro, d.set(dir[0], dir[1], dir[2]), ALCANCE);
        const r = this.rad[i];
        if (hit) {
          this.leer(hit.u, hit.v, lm);
          this.albedoEn(hit, alb);
          r[0] = lm[0] * alb[0]; r[1] = lm[1] * alb[1]; r[2] = lm[2] * alb[2];
        } else r[0] = r[1] = r[2] = 0;
        if (i === nDir - 1) tr.res.indirecta = cuboDeMuestras(DIRECCIONES, this.rad);
        continue;
      }
      // directa: cada luminaria con su rayo de sombra
      const em = this.emis[i - nDir];
      const dir = this.dirTmp, e = this.eTmp, q = this.qTmp;
      // se apunta al centro del difusor, un poco por delante de él (su marco no debe dar sombra)
      q[0] = em.pos[0] + em.normal[0] * 0.06; q[1] = em.pos[1] + em.normal[1] * 0.06; q[2] = em.pos[2] + em.normal[2] * 0.06;
      if (!luzArea([centro.x, centro.y, centro.z], em.pos, em.normal, em.radiancia, em.area, dir, e)) continue;
      const dist = Math.hypot(q[0] - centro.x, q[1] - centro.y, q[2] - centro.z);
      if (this.rayo(centro, d.set(dir[0], dir[1], dir[2]), Math.max(0, dist - 0.02))) continue;
      sumarDireccional(em.averiada ? tr.res.averiada : tr.res.directa, dir, e);
    }
    this.ms += performance.now() - t0;
    return tr.paso >= total;
  }
}

const lum = (c: THREE.Color) => 0.2126 * c.r + 0.7152 * c.g + 0.0722 * c.b;

/**
 * Tinte = luz local / luz en la sonda, separado en brillo (cociente de luminancias) y color
 * (cociente de cromaticidades), para que un canal casi negro en la sonda no dispare el cociente.
 * (Lo usan los drones; el arma ya no: se ilumina con el cubo ambiente.)
 */
export function tinte(local: THREE.Color, sonda: THREE.Color, out: THREE.Color, min = 0.04, max = 2.5): THREE.Color {
  const ll = lum(local), ls = Math.max(1e-4, lum(sonda));
  // Exponentes > 1: el lightmap varía poco dentro del pasillo y el arma, a un palmo de la cámara,
  // necesita más contraste entre luz y penumbra para que se note.
  const brillo = Math.min(max, Math.max(min, (ll / ls) ** 1.4));
  if (ll < 1e-5) return out.setRGB(brillo, brillo, brillo);
  const cr = (local.r / ll) / Math.max(0.05, sonda.r / ls);
  const cg = (local.g / ll) / Math.max(0.05, sonda.g / ls);
  const cb = (local.b / ll) / Math.max(0.05, sonda.b / ls);
  // normaliza la cromaticidad relativa a luminancia 1 y la limita
  const lc = 0.2126 * cr + 0.7152 * cg + 0.0722 * cb;
  const f = (x: number) => Math.min(2.2, Math.max(0.15, (x / lc) ** 1.3));
  return out.setRGB(f(cr) * brillo, f(cg) * brillo, f(cb) * brillo);
}
