// Luz de la zona para el arma: lanza unos rayos desde el arma contra el nivel, lee el lightmap en
// cada punto de impacto (UV1) y compara con la misma medida tomada en el punto de captura de la
// sonda. El cociente tiñe la luz de la sonda: el arma se oscurece en la penumbra y enrojece junto
// a la baliza. Los resultados se guardan por celda de 25 cm, así que en régimen no cuesta nada.
import * as THREE from 'three';
import type { Vec3 } from '../../nivel/tipos';

/** Direcciones de muestreo: arriba, abajo, cuatro horizontales y cuatro oblicuas hacia abajo. */
const DIRS: THREE.Vector3[] = [
  [0, 1, 0], [0, -1, 0], [1, 0, 0], [-1, 0, 0], [0, 0, 1], [0, 0, -1],
  [1, -0.7, 1], [-1, -0.7, 1], [1, -0.7, -1], [-1, -0.7, -1],
].map((d) => new THREE.Vector3(...(d as Vec3)).normalize());
/** Peso de cada dirección (el arma ve sobre todo lo que tiene alrededor y debajo, no el techo). */
const PESOS = [0.6, 1, 1, 1, 1, 1, 0.8, 0.8, 0.8, 0.8];
const CELDA = 0.25;
const ALCANCE = 12;

export interface MuestraLuz {
  /** Radiancia difusa media (lightmap decodificado, sin albedo). */
  media: THREE.Color;
  /** Arriba y abajo, para la luz hemisférica de la calidad baja. */
  arriba: THREE.Color;
  abajo: THREE.Color;
}

export class LuzLocal {
  private readonly ray = new THREE.Raycaster();
  private readonly cache = new Map<string, MuestraLuz>();
  private readonly px: Uint8ClampedArray;
  private readonly w: number;
  private readonly h: number;
  private readonly hits: THREE.Intersection[] = [];
  /** Rayos lanzados en total (para medir el coste). */
  rayos = 0;

  constructor(private readonly mallas: THREE.Object3D[], imagen: CanvasImageSource & { width: number; height: number }, private readonly k: number) {
    const lienzo = document.createElement('canvas');
    this.w = lienzo.width = imagen.width;
    this.h = lienzo.height = imagen.height;
    const g = lienzo.getContext('2d', { willReadFrequently: true })!;
    g.drawImage(imagen, 0, 0);
    this.px = g.getImageData(0, 0, this.w, this.h).data;
    this.ray.far = ALCANCE;
  }

  /** Radiancia del lightmap en (u, v) de UV1 (convención glTF: v hacia abajo, flipY = false). */
  private leer(u: number, v: number, out: THREE.Color): THREE.Color {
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
    if (!n) return out.setRGB(0, 0, 0);
    return out.setRGB((r / n) * this.k, (g / n) * this.k, (b / n) * this.k);
  }

  /** Mide la luz en `p` (coordenadas de juego). Resultado guardado por celda. */
  muestra(p: THREE.Vector3): MuestraLuz {
    const clave = `${Math.round(p.x / CELDA)},${Math.round(p.y / CELDA)},${Math.round(p.z / CELDA)}`;
    const previa = this.cache.get(clave);
    if (previa) return previa;
    const res: MuestraLuz = { media: new THREE.Color(0, 0, 0), arriba: new THREE.Color(0, 0, 0), abajo: new THREE.Color(0, 0, 0) };
    const c = new THREE.Color();
    const centro = new THREE.Vector3(Math.round(p.x / CELDA) * CELDA, Math.round(p.y / CELDA) * CELDA, Math.round(p.z / CELDA) * CELDA);
    let peso = 0, pa = 0, pb = 0;
    DIRS.forEach((d, i) => {
      this.ray.set(centro, d);
      this.hits.length = 0;
      this.ray.intersectObjects(this.mallas, false, this.hits);
      this.rayos++;
      const hit = this.hits[0];
      if (hit?.uv1) this.leer(hit.uv1.x, hit.uv1.y, c);
      else c.setRGB(0, 0, 0);
      res.media.r += c.r * PESOS[i]; res.media.g += c.g * PESOS[i]; res.media.b += c.b * PESOS[i];
      peso += PESOS[i];
      if (d.y > 0.5) { res.arriba.add(c); pa++; }
      if (d.y < -0.3) { res.abajo.add(c); pb++; }
    });
    res.media.multiplyScalar(1 / peso);
    // lo horizontal también ilumina el hemisferio de arriba
    if (pa) res.arriba.multiplyScalar(1 / pa).lerp(res.media, 0.5);
    if (pb) res.abajo.multiplyScalar(1 / pb);
    if (this.cache.size > 4000) this.cache.clear();
    this.cache.set(clave, res);
    return res;
  }
}

const lum = (c: THREE.Color) => 0.2126 * c.r + 0.7152 * c.g + 0.0722 * c.b;

/**
 * Tinte = luz local / luz en la sonda, separado en brillo (cociente de luminancias) y color
 * (cociente de cromaticidades), para que un canal casi negro en la sonda no dispare el cociente.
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
