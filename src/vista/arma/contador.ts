// Contador de munición de la pantalla del costado (la «trasera» del encargo): un lienzo pequeño que solo se repinta cuando cambia
// lo que muestra. El parpadeo de poca munición va por uniforme (no repinta).
import * as THREE from 'three';

/** Fracción de la capacidad a partir de la cual el contador se pone rojo y parpadea. */
export const UMBRAL_POCA = 0.25;

export class Contador {
  readonly textura: THREE.CanvasTexture;
  /** Texto mostrado ahora (para `lab`). */
  texto = '';
  rojo = false;
  /** Veces que se ha repintado (para comprobar que no es en cada fotograma). */
  repintados = 0;
  private readonly lienzo: HTMLCanvasElement;
  private readonly ctx: CanvasRenderingContext2D;
  private clave = '';

  constructor(private readonly azul: [number, number, number]) {
    this.lienzo = document.createElement('canvas');
    // Proporción de la pantalla en el modelo: 4,4 × 1,5 cm.
    this.lienzo.width = 256;
    this.lienzo.height = 88;
    this.ctx = this.lienzo.getContext('2d')!;
    this.textura = new THREE.CanvasTexture(this.lienzo);
    this.textura.colorSpace = THREE.SRGBColorSpace;
    this.textura.generateMipmaps = false;
    this.textura.minFilter = THREE.LinearFilter;
    this.textura.anisotropy = 4;
  }

  /** Muestra `balas` de `capacidad`; `infinita` añade el símbolo de reserva infinita. Repinta si cambia. */
  mostrar(balas: number, capacidad: number, infinita: boolean, recargando: boolean): void {
    const rojo = !recargando && capacidad > 0 && balas <= Math.max(1, Math.floor(capacidad * UMBRAL_POCA));
    const texto = recargando ? '--' : String(Math.max(0, balas)).padStart(2, '0');
    const clave = `${texto}|${rojo}|${infinita}|${capacidad}`;
    if (clave === this.clave) return;
    this.clave = clave;
    this.texto = texto;
    this.rojo = rojo;
    this.pintar(texto, rojo, infinita, recargando ? 0 : balas / Math.max(1, capacidad));
  }

  private pintar(texto: string, rojo: boolean, infinita: boolean, fraccion: number): void {
    const g = this.ctx, w = this.lienzo.width, h = this.lienzo.height;
    g.fillStyle = '#000';
    g.fillRect(0, 0, w, h);
    const [r, gr, b] = this.azul;
    const css = (k: number) => rojo ? `rgb(${Math.round(255 * k)},${Math.round(40 * k)},${Math.round(25 * k)})`
      : `rgb(${Math.round(255 * Math.min(1, r * 2.2) * k)},${Math.round(255 * Math.min(1, gr * 1.6) * k)},${Math.round(255 * b * k)})`;
    // La pantalla está en el costado izquierdo del cajón: u va de delante (izquierda) a atrás.
    // Barra de carga abajo.
    g.fillStyle = css(0.22);
    g.fillRect(14, h - 14, w - 28, 7);
    g.fillStyle = css(0.9);
    g.fillRect(14, h - 14, (w - 28) * Math.min(1, Math.max(0, fraccion)), 7);
    // Dígitos grandes (se ven de refilón desde la primera persona).
    g.font = 'bold 72px "DejaVu Sans Mono", "Roboto Mono", monospace';
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    g.fillStyle = css(1);
    g.fillText(texto, w / 2 - (infinita ? 30 : 0), h / 2 - 6);
    if (infinita) {
      g.font = 'bold 44px "DejaVu Sans Mono", monospace';
      g.fillStyle = css(0.7);
      g.fillText('∞', w / 2 + 70, h / 2 - 4);
    }
    this.textura.needsUpdate = true;
    this.repintados++;
  }
}
