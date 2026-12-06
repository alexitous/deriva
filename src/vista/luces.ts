// Luz dinámica (como mucho 3): linterna del jugador y baliza roja de emergencia.
import * as THREE from 'three';
import type { LuzNivel } from '../nivel/tipos';
import { baliza } from './parpadeo';

/** Galleta de la linterna: foco central, anillo del reflector y un halo exterior tenue con manchas. */
function crearGalleta(): THREE.Texture {
  const n = 256;
  const lienzo = document.createElement('canvas');
  lienzo.width = lienzo.height = n;
  const ctx = lienzo.getContext('2d')!;
  const img = ctx.createImageData(n, n);
  let s = 12345;
  const azar = () => ((s = (Math.imul(s, 1664525) + 1013904223) >>> 0) / 4294967296);
  const manchas = Array.from({ length: 14 }, () => [azar() * 2 - 1, azar() * 2 - 1, 0.05 + azar() * 0.15, azar() * 0.12]);
  for (let y = 0; y < n; y++) {
    for (let x = 0; x < n; x++) {
      const u = (x + 0.5) / n * 2 - 1, v = (y + 0.5) / n * 2 - 1;
      const r = Math.hypot(u, v);
      // valores lineales: foco 1, anillo del reflector, derrame exterior ~0,3
      let a = 0.2 * Math.max(0, 1 - r * r);
      a += 0.8 * Math.exp(-((r / 0.32) ** 2));
      a += 0.12 * Math.exp(-(((r - 0.45) / 0.05) ** 2));
      a += 0.06 * Math.exp(-(((r - 0.66) / 0.04) ** 2));
      for (const [mx, my, mr, mi] of manchas) a *= 1 - mi * Math.exp(-(((u - mx) ** 2 + (v - my) ** 2) / (mr * mr)));
      a *= 1 - THREE.MathUtils.smoothstep(r, 0.86, 1.0);
      const c = Math.min(255, Math.round(a * 255));
      const i = (y * n + x) * 4;
      img.data[i] = c;
      img.data[i + 1] = c;
      img.data[i + 2] = c;
      img.data[i + 3] = 255;
    }
  }
  ctx.putImageData(img, 0, 0);
  const t = new THREE.CanvasTexture(lienzo);
  t.colorSpace = THREE.NoColorSpace; // valores lineales: la galleta solo modula la intensidad
  return t;
}

export class Linterna {
  readonly luz = new THREE.SpotLight(0xfff0dc, 0, 22, 0.36, 0.3, 2);
  private encendida = false;
  private conSombras = false;
  private readonly intensidad = 150; // candelas (linterna táctica modesta)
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
    // Sin sombras atravesaría paredes: el alcance (9,5 m) no llega al módulo central.
    // se separa un poco de la pared hacia el interior para que el foco no quede dentro de ella
    this.centro.z += 0.12;
    this.luz = new THREE.SpotLight(new THREE.Color(l.color[0], l.color[1], l.color[2]), 7, 9.5, 0.5, 0.45, 2);
    this.luz.position.copy(this.centro);
    escena.add(this.luz, this.luz.target);
  }

  /** Devuelve el pulso (0-1) para modular el emisivo del piloto. */
  actualizar(t: number): number {
    const { angulo, pulso } = baliza(t);
    // gira alrededor del eje vertical; el ángulo 0 mira hacia +z (hacia el pasillo)
    this.luz.target.position.set(this.centro.x + Math.sin(angulo) * 2, this.centro.y - 0.9, this.centro.z + Math.cos(angulo) * 2);
    this.luz.target.updateMatrixWorld();
    return pulso;
  }
}
