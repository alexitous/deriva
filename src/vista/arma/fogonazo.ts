// Fogonazo azul de la boca: tres quads aditivos en una sola malla (uno de frente y dos a lo largo
// del cañón, cruzados) con un atlas de formas generadas con semilla. Cada disparo elige formas,
// giro y tamaño distintos; dura dos fotogramas dibujados.
import * as THREE from 'three';
import { Azar } from '../../sim/azar';

const VARIANTES = 4;
const CELDA = 128;

/** Atlas 4 × 2: fila de arriba, estrellas de frente; fila de abajo, llamas laterales (base a la izquierda). */
function crearAtlas(azar: Azar): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = CELDA * VARIANTES;
  c.height = CELDA * 2;
  const g = c.getContext('2d')!;
  g.fillStyle = '#000';
  g.fillRect(0, 0, c.width, c.height);
  g.globalCompositeOperation = 'lighter';
  for (let i = 0; i < VARIANTES; i++) {
    // De frente: núcleo blanco azulado y puntas irregulares.
    const cx = i * CELDA + CELDA / 2, cy = CELDA / 2;
    const n = azar.entero(5, 8);
    const giro = azar.entre(0, Math.PI * 2);
    for (let k = 0; k < n; k++) {
      const a = giro + (k / n) * Math.PI * 2 + azar.entre(-0.25, 0.25);
      const largo = CELDA * azar.entre(0.26, 0.48);
      const ancho = azar.entre(0.1, 0.22);
      const gr = g.createLinearGradient(cx, cy, cx + Math.cos(a) * largo, cy + Math.sin(a) * largo);
      gr.addColorStop(0, 'rgba(200,225,255,0.9)');
      gr.addColorStop(0.4, 'rgba(70,140,255,0.55)');
      gr.addColorStop(1, 'rgba(20,60,255,0)');
      g.fillStyle = gr;
      g.beginPath();
      g.moveTo(cx + Math.cos(a + Math.PI / 2) * largo * ancho * 0.5, cy + Math.sin(a + Math.PI / 2) * largo * ancho * 0.5);
      g.lineTo(cx + Math.cos(a) * largo, cy + Math.sin(a) * largo);
      g.lineTo(cx + Math.cos(a - Math.PI / 2) * largo * ancho * 0.5, cy + Math.sin(a - Math.PI / 2) * largo * ancho * 0.5);
      g.closePath();
      g.fill();
    }
    const r = g.createRadialGradient(cx, cy, 0, cx, cy, CELDA * 0.32);
    r.addColorStop(0, 'rgba(255,255,255,1)');
    r.addColorStop(0.18, 'rgba(170,215,255,0.95)');
    r.addColorStop(0.5, 'rgba(60,130,255,0.35)');
    r.addColorStop(1, 'rgba(20,50,255,0)');
    g.fillStyle = r;
    g.fillRect(i * CELDA, 0, CELDA, CELDA);

    // Lateral: lengua de plasma que sale de la izquierda y se abre, con dos o tres lóbulos.
    const y0 = CELDA + CELDA / 2, x0 = i * CELDA + 4;
    const lobulos = azar.entero(2, 3);
    for (let k = 0; k < lobulos; k++) {
      const largo = CELDA * azar.entre(0.55, 0.95);
      const alto = CELDA * azar.entre(0.12, 0.3);
      const dy = azar.entre(-0.08, 0.08) * CELDA;
      const gr = g.createLinearGradient(x0, 0, x0 + largo, 0);
      gr.addColorStop(0, 'rgba(230,240,255,0.95)');
      gr.addColorStop(0.25, 'rgba(110,170,255,0.7)');
      gr.addColorStop(1, 'rgba(20,60,255,0)');
      g.fillStyle = gr;
      g.beginPath();
      g.moveTo(x0, y0 - alto * 0.2);
      g.quadraticCurveTo(x0 + largo * 0.4, y0 + dy - alto, x0 + largo, y0 + dy);
      g.quadraticCurveTo(x0 + largo * 0.4, y0 + dy + alto, x0, y0 + alto * 0.2);
      g.closePath();
      g.fill();
    }
  }
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

export class Fogonazo {
  readonly malla: THREE.Mesh;
  /** Fotogramas dibujados que le quedan (2 al disparar). */
  cuadros = 0;
  /** Disparos mostrados (para `lab`). */
  cuenta = 0;
  private readonly uv: THREE.BufferAttribute;
  private readonly pos: THREE.BufferAttribute;
  /** Color (radiancia) del fogonazo antes de la exposición de la pasada del arma. */
  private static readonly COLOR = new THREE.Color(1.6, 2.0, 3.2);

  constructor(private readonly azar: Azar, private readonly escala = 1) {
    const g = new THREE.BufferGeometry();
    // 3 quads × 4 vértices; posiciones e UV se rellenan en cada disparo.
    this.pos = new THREE.BufferAttribute(new Float32Array(12 * 3), 3).setUsage(THREE.DynamicDrawUsage);
    this.uv = new THREE.BufferAttribute(new Float32Array(12 * 2), 2).setUsage(THREE.DynamicDrawUsage);
    g.setAttribute('position', this.pos);
    g.setAttribute('uv', this.uv);
    const idx: number[] = [];
    for (let q = 0; q < 3; q++) idx.push(q * 4, q * 4 + 1, q * 4 + 2, q * 4, q * 4 + 2, q * 4 + 3);
    g.setIndex(idx);
    g.boundingSphere = new THREE.Sphere(new THREE.Vector3(0, 0, -0.1), 0.4);
    const mat = new THREE.MeshBasicMaterial({
      map: crearAtlas(new Azar(0xb10e)),
      color: Fogonazo.COLOR.clone(),
      blending: THREE.AdditiveBlending,
      transparent: true,
      depthWrite: false,
      side: THREE.DoubleSide,
      fog: false,
    });
    this.malla = new THREE.Mesh(g, mat);
    this.malla.name = 'fogonazo_arma';
    this.malla.frustumCulled = false;
    this.malla.renderOrder = 5;
    this.malla.visible = false;
  }

  /** Nuevo fogonazo con forma, giro y tamaño al azar. `fuerza` escala el tamaño (escopeta > fusil > pistola). */
  disparar(fuerza = 1): void {
    const z = this.azar;
    const s = this.escala * fuerza;
    const frente = z.entero(0, VARIANTES - 1), lado1 = z.entero(0, VARIANTES - 1), lado2 = z.entero(0, VARIANTES - 1);
    const rf = 0.055 * s * z.entre(0.8, 1.25);
    const largo = 0.17 * s * z.entre(0.75, 1.3);
    const ancho = 0.05 * s * z.entre(0.8, 1.2);
    const giro = z.entre(0, Math.PI * 2);
    const c = Math.cos(giro), sn = Math.sin(giro);
    const p = this.pos, uv = this.uv;
    const ponerUV = (q: number, fila: number, col: number) => {
      const u0 = col / VARIANTES, u1 = (col + 1) / VARIANTES;
      const v0 = fila === 0 ? 0.5 : 0, v1 = fila === 0 ? 1 : 0.5; // flipY: fila de arriba = v alto
      uv.setXY(q * 4, u0, v0); uv.setXY(q * 4 + 1, u1, v0); uv.setXY(q * 4 + 2, u1, v1); uv.setXY(q * 4 + 3, u0, v1);
    };
    // De frente, perpendicular al cañón (plano xy), un poco por delante de la boca.
    const zf = -0.01;
    const rot = (x: number, y: number): [number, number] => [x * c - y * sn, x * sn + y * c];
    const esq = [[-1, -1], [1, -1], [1, 1], [-1, 1]];
    esq.forEach(([x, y], i) => { const [a, b] = rot(x * rf, y * rf); p.setXYZ(i, a, b, zf); });
    ponerUV(0, 0, frente);
    // Laterales: dos planos que contienen el eje del cañón, cruzados y girados con el frontal.
    for (let q = 1; q <= 2; q++) {
      const [ex, ey] = q === 1 ? rot(1, 0) : rot(0, 1);
      // u a lo largo del cañón (base en la boca), v a lo ancho
      const pts: [number, number][] = [[0, -1], [1, -1], [1, 1], [0, 1]];
      pts.forEach(([l, w], i) => p.setXYZ(q * 4 + i, ex * w * ancho, ey * w * ancho, -l * largo));
      ponerUV(q, 1, q === 1 ? lado1 : lado2);
    }
    p.needsUpdate = true;
    uv.needsUpdate = true;
    this.cuadros = 2;
    this.cuenta++;
  }

  /** Llamar una vez por fotograma dibujado, antes de dibujar. */
  cuadro(): void {
    this.malla.visible = this.cuadros > 0;
    if (this.cuadros > 0) this.cuadros--;
  }

  /** Multiplicador de exposición de la pasada del arma (ver `arma.ts`). */
  exposicion(k: number): void {
    (this.malla.material as THREE.MeshBasicMaterial).color.copy(Fogonazo.COLOR).multiplyScalar(k);
  }

  apagar(): void {
    this.cuadros = 0;
    this.malla.visible = false;
  }
}
