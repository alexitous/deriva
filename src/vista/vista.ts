import * as THREE from 'three';
import type { DatosNivel, Vec3 } from '../nivel/tipos';

export interface CamaraDatos {
  pos: Vec3;
  yaw: number;
  pitch: number;
}

export interface InfoRender {
  llamadas: number;
  triangulos: number;
}

export class Vista {
  private readonly renderer: THREE.WebGLRenderer;
  private readonly escena = new THREE.Scene();
  private readonly camara = new THREE.PerspectiveCamera(75, 1, 0.05, 100);
  private readonly nivel = new THREE.Group();
  private ultima: InfoRender = { llamadas: 0, triangulos: 0 };

  constructor(private readonly canvas: HTMLCanvasElement) {
    this.renderer = new THREE.WebGLRenderer({ canvas, antialias: false, powerPreference: 'high-performance' });
    this.renderer.setPixelRatio(Math.min(devicePixelRatio || 1, 2));
    this.escena.background = new THREE.Color(0x05060a);
    this.escena.add(this.nivel);
    this.camara.rotation.order = 'YXZ';
    this.redimensionar();
    addEventListener('resize', () => this.redimensionar());
  }

  redimensionar(): void {
    const w = this.canvas.clientWidth || innerWidth;
    const h = this.canvas.clientHeight || innerHeight;
    this.renderer.setSize(w, h, false);
    this.camara.aspect = w / h;
    this.camara.updateProjectionMatrix();
  }

  /** Dibuja las cajas de `colisiones` en gris y las luces del nivel (máx. 3 dinámicas). */
  cargarNivel(datos: DatosNivel): void {
    this.nivel.clear();
    const geo = new THREE.BoxGeometry(1, 1, 1);
    const mat = new THREE.MeshStandardMaterial({ color: 0x8a8d94, roughness: 0.9, metalness: 0 });
    for (const c of datos.colisiones) {
      const m = new THREE.Mesh(geo, mat);
      m.scale.set(c.max[0] - c.min[0], c.max[1] - c.min[1], c.max[2] - c.min[2]);
      m.position.set((c.max[0] + c.min[0]) / 2, (c.max[1] + c.min[1]) / 2, (c.max[2] + c.min[2]) / 2);
      this.nivel.add(m);
    }
    this.nivel.add(new THREE.HemisphereLight(0x8890a8, 0x202028, 0.9));
    for (const l of datos.luces.slice(0, 3)) {
      const luz = new THREE.PointLight(new THREE.Color(...l.color), l.tipo === 'techo' ? 30 : 15, 0, 2);
      luz.position.set(...l.pos);
      this.nivel.add(luz);
    }
  }

  render(cam: CamaraDatos): void {
    this.camara.position.set(...cam.pos);
    this.camara.rotation.set(cam.pitch, cam.yaw, 0);
    this.renderer.render(this.escena, this.camara);
    const r = this.renderer.info.render;
    this.ultima = { llamadas: r.calls, triangulos: r.triangles };
  }

  /** Datos del último `render`. */
  info(): InfoRender {
    return this.ultima;
  }
}
