// Luz dinámica (como mucho 3): linterna del jugador y baliza roja de emergencia.
import * as THREE from 'three';
import type { LuzNivel } from '../nivel/tipos';
import { baliza } from './parpadeo';

/** Radiancia RGB del difusor de una luz (`potencia · color / max(color)`). Sin `potencia`, valores de H0. */
export function radianciaLuz(l: LuzNivel): [number, number, number] {
  const m = Math.max(...l.color) || 1;
  const p = l.potencia ?? (l.tipo === 'emergencia' ? 14 : 45 * m);
  return [p * l.color[0] / m, p * l.color[1] / m, p * l.color[2] / m];
}

/** Flujo relativo (radiancia × área del difusor, luminancia) de una luz. */
function flujo(l: LuzNivel): number {
  const [r, g, b] = radianciaLuz(l);
  const t = l.tamano ?? (l.tipo === 'emergencia' ? [0.26, 0.11] : [0.3, 0.9]);
  return (0.2126 * r + 0.7152 * g + 0.0722 * b) * t[0] * t[1];
}

/**
 * Nivel de una luz relativo a la luminaria de techo más fuerte (1), para la atmósfera (polvo,
 * conos, halos). La de emergencia cuenta la mitad: su luz roja apenas se ve en el polvo.
 */
export function nivelLuz(l: LuzNivel, todas: readonly LuzNivel[]): number {
  const ref = Math.max(1e-6, ...todas.filter((x) => x.tipo === 'techo').map(flujo));
  return (flujo(l) / ref) * (l.tipo === 'emergencia' ? 0.5 : 1);
}

/**
 * Galleta de la linterna: mancha central intensa que cae con suavidad hasta un derrame tenue,
 * sin aros (el borde del cono lo apaga la penumbra del foco), con alguna irregularidad del reflector.
 */
export function perfilLinterna(r: number): number {
  const centro = 0.7 * Math.exp(-((r / 0.3) ** 2));
  const derrame = 0.3 * (1 - THREE.MathUtils.smoothstep(r, 0.15, 1.0)) ** 1.5;
  return centro + derrame;
}

function crearGalleta(): THREE.Texture {
  const n = 128;
  const lienzo = document.createElement('canvas');
  lienzo.width = lienzo.height = n;
  const ctx = lienzo.getContext('2d')!;
  const img = ctx.createImageData(n, n);
  let s = 12345;
  const azar = () => ((s = (Math.imul(s, 1664525) + 1013904223) >>> 0) / 4294967296);
  const manchas = Array.from({ length: 10 }, () => [azar() * 2 - 1, azar() * 2 - 1, 0.15 + azar() * 0.25, azar() * 0.08]);
  for (let y = 0; y < n; y++) {
    for (let x = 0; x < n; x++) {
      const u = (x + 0.5) / n * 2 - 1, v = (y + 0.5) / n * 2 - 1;
      const r = Math.hypot(u, v);
      let a = perfilLinterna(r);
      for (const [mx, my, mr, mi] of manchas) a *= 1 - mi * Math.exp(-(((u - mx) ** 2 + (v - my) ** 2) / (mr * mr)));
      // sRGB: la textura se decodifica a lineal y así hay más precisión en la caída
      const c = Math.min(255, Math.round(Math.pow(a, 1 / 2.2) * 255));
      const i = (y * n + x) * 4;
      img.data[i] = c;
      img.data[i + 1] = c;
      img.data[i + 2] = c;
      img.data[i + 3] = 255;
    }
  }
  ctx.putImageData(img, 0, 0);
  const t = new THREE.CanvasTexture(lienzo);
  t.colorSpace = THREE.SRGBColorSpace; // guardada con gamma para que la caída no tenga escalones
  return t;
}

export class Linterna {
  // cono de 29° de semiángulo con penumbra completa: el borde se apaga poco a poco, sin aro
  readonly luz = new THREE.SpotLight(0xfff0dc, 0, 22, 0.5, 1.0, 2);
  private encendida = false;
  private conSombras = false;
  private readonly intensidad = 110; // candelas (linterna táctica modesta; con exposición 2)
  private readonly adelante = new THREE.Vector3();
  private readonly desfase = new THREE.Vector3();

  constructor(escena: THREE.Scene) {
    this.luz.map = crearGalleta();
    this.luz.shadow.mapSize.set(512, 512);
    this.luz.shadow.camera.near = 0.15;
    this.luz.shadow.camera.far = 20;
    this.luz.shadow.bias = -0.0004;
    this.luz.shadow.normalBias = 0.025;
    escena.add(this.luz, this.luz.target);
  }

  get activa(): boolean {
    return this.encendida;
  }

  activar(on: boolean): void {
    // La luz sigue en la escena aunque esté apagada: así no cambia el número de luces y
    // no se recompilan los shaders al encenderla.
    this.encendida = on;
    this.luz.intensity = on ? this.intensidad : 0;
    this.luz.castShadow = on && this.conSombras;
  }

  sombras(on: boolean): void {
    this.conSombras = on;
    this.luz.castShadow = this.encendida && on;
  }

  /**
   * Uniformes de la linterna para el sombreador barato del nivel: posición, dirección, color ×
   * intensidad (negro si está apagada) y cono (coseno del borde, 1 / tan del semiángulo, alcance).
   */
  aUniformes(pos: THREE.Vector3, dir: THREE.Vector3, color: THREE.Color, cono: THREE.Vector3): void {
    const l = this.luz;
    pos.copy(l.position);
    dir.subVectors(l.target.position, l.position).normalize();
    color.copy(l.color).multiplyScalar(this.encendida ? this.intensidad : 0);
    cono.set(Math.cos(l.angle), 1 / Math.tan(l.angle), l.distance);
  }

  /** Coloca la linterna un poco a la derecha y por debajo de los ojos, apuntando a donde mira la cámara. */
  seguir(camara: THREE.Camera): void {
    camara.getWorldDirection(this.adelante);
    this.desfase.set(0.16, -0.2, 0).applyQuaternion(camara.quaternion);
    this.luz.position.copy(camara.position).add(this.desfase);
    this.luz.target.position.copy(camara.position).addScaledVector(this.adelante, 6);
    this.luz.target.updateMatrixWorld();
  }
}

export class Baliza {
  readonly luz: THREE.SpotLight;
  private readonly centro: THREE.Vector3;

  constructor(escena: THREE.Scene, l: LuzNivel) {
    this.centro = new THREE.Vector3(...l.pos);
    // Sin sombras atravesaría paredes: el alcance (5,5 m) se queda en el fondo del pasillo.
    // se separa un poco de la pared hacia el interior para que el foco no quede dentro de ella
    this.centro.z += 0.12;
    // Haz ancho casi horizontal (un poco hacia arriba): al girar barre paredes y techo y los tiñe
    // de rojo; la luz fija del piloto ya está en el lightmap.
    this.luz = new THREE.SpotLight(new THREE.Color(l.color[0], l.color[1], l.color[2]), 5, 5.5, 0.7, 0.8, 2);
    this.luz.position.copy(this.centro);
    escena.add(this.luz, this.luz.target);
  }

  /**
   * Luz por píxel de la baliza: solo en calidad alta. Apagada se saca de las luces de la escena
   * (`visible`), así que los programas que la usaban se recompilan una vez al cambiar de calidad.
   */
  activar(on: boolean): void {
    this.luz.visible = on;
  }

  /** Devuelve el pulso (0-1) para modular el emisivo del piloto. */
  actualizar(t: number): number {
    const { angulo, pulso } = baliza(t);
    // gira alrededor del eje vertical; el ángulo 0 mira hacia +z (hacia el pasillo)
    this.luz.target.position.set(this.centro.x + Math.sin(angulo) * 2, this.centro.y + 0.25, this.centro.z + Math.cos(angulo) * 2);
    this.luz.target.updateMatrixWorld();
    return pulso;
  }
}
