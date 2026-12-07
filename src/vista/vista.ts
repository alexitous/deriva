import * as THREE from 'three';
import type { DatosNivel, Vec3 } from '../nivel/tipos';
import { Atmosfera } from './atmosfera';
import { ControlCalidad, type AjustesCalidad, type NivelCalidad } from './calidad';
import { Baliza, Linterna } from './luces';
import { calidadNivel, cargarNivel, ESTADO_VACIO, type EstadoNivel, type NivelCargado, type Progreso } from './nivel';
import { factorAveriada } from './parpadeo';
import { Post } from './post';

export interface CamaraDatos {
  pos: Vec3;
  yaw: number;
  pitch: number;
  /** Giro sobre el eje de visión, rad (sacudida: no mueve el centro de la pantalla). */
  alabeo?: number;
}

export interface InfoRender {
  /** Llamadas de dibujo del fotograma entero (sombras y posprocesado incluidos). */
  llamadas: number;
  triangulos: number;
  /** Solo la pasada principal de la escena. */
  llamadasEscena: number;
  triangulosEscena: number;
  /** Solo la pasada superpuesta (arma en primera persona). */
  llamadasArma: number;
  triangulosArma: number;
}

/** Escena que se dibuja encima de la principal, con su cámara y sin compartir profundidad (el arma). */
export interface PasadaSuperpuesta {
  escena: THREE.Scene;
  camara: THREE.Camera;
}

export interface OpcionesVista {
  calidad?: NivelCalidad;
  /** Campo de visión horizontal en grados (en vertical se limita a 75°). */
  fovH?: number;
  /** Desactiva la calidad adaptativa (capturas con reloj manual). */
  fija?: boolean;
}

const SIN_NIVEL: EstadoNivel = ESTADO_VACIO;

export class Vista {
  private readonly renderer: THREE.WebGLRenderer;
  private readonly escena = new THREE.Scene();
  private readonly camara = new THREE.PerspectiveCamera(60, 1, 0.05, 60);
  private readonly post = new Post();
  private readonly control: ControlCalidad;
  private readonly fovH: number;
  private readonly fija: boolean;
  private readonly linternaLuz: Linterna;
  private baliza: Baliza | null = null;
  private atmosfera: Atmosfera | null = null;
  private nivel: NivelCargado | null = null;
  private ultima: InfoRender = { llamadas: 0, triangulos: 0, llamadasEscena: 0, triangulosEscena: 0, llamadasArma: 0, triangulosArma: 0 };
  private superpuesta: PasadaSuperpuesta | null = null;
  private ajustes!: AjustesCalidad;
  /**
   * Exposición (multiplica la radiancia antes del tone mapping). 2 = la de los renders de Blender
   * (`view_settings.exposure = 1`, en pasos), con el que se comparan las capturas.
   */
  exposicion = 2.0;
  /** Parpadeo de la luminaria averiada fijado a mano (pruebas); null = el patrón normal. */
  private averiadaFija: number | null = null;
  private readonly porFotograma: ((camara: THREE.PerspectiveCamera, tiempo: number) => void)[] = [];

  constructor(private readonly canvas: HTMLCanvasElement, op: OpcionesVista = {}) {
    this.renderer = new THREE.WebGLRenderer({ canvas, antialias: false, powerPreference: 'high-performance', stencil: false });
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.toneMapping = THREE.AgXToneMapping;
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFShadowMap;
    this.renderer.info.autoReset = false;
    this.escena.background = new THREE.Color(0x000000);
    this.escena.fog = new THREE.FogExp2(0x07090d, 0.012);
    this.camara.rotation.order = 'YXZ';
    this.fovH = op.fovH ?? 90;
    this.fija = !!op.fija;
    this.control = new ControlCalidad(op.calidad ?? 'alto');
    this.linternaLuz = new Linterna(this.escena);
    this.aplicarCalidad();
    addEventListener('resize', () => this.redimensionar());
  }

  get gl(): THREE.WebGLRenderer {
    return this.renderer;
  }

  redimensionar(): void {
    const w = this.canvas.clientWidth || innerWidth;
    const h = this.canvas.clientHeight || innerHeight;
    this.renderer.setPixelRatio(Math.min(devicePixelRatio || 1, 2) * this.ajustes.escala);
    this.renderer.setSize(w, h, false);
    this.camara.aspect = w / h;
    const vfov = 2 * Math.atan(Math.tan(THREE.MathUtils.degToRad(this.fovH) / 2) / this.camara.aspect);
    this.camara.fov = Math.min(75, THREE.MathUtils.radToDeg(vfov));
    this.camara.updateProjectionMatrix();
    const b = this.renderer.getDrawingBufferSize(new THREE.Vector2());
    this.post.tamaño(b.x, b.y);
    if (this.atmosfera) this.atmosfera.u.uEscalaPx.value = b.y / (2 * Math.tan(THREE.MathUtils.degToRad(this.camara.fov) / 2));
  }

  private aplicarCalidad(): void {
    this.ajustes = this.control.ajustes;
    const a = this.ajustes;
    this.post.configurar({ bloom: a.bloom, efectos: a.efectos, msaa: a.msaa });
    this.linternaLuz.sombras(a.sombras);
    this.atmosfera?.calidad(a.atmosfera);
    if (this.nivel) calidadNivel(this.nivel, this.control.nivel);
    this.redimensionar();
  }

  calidad(nivel?: NivelCalidad): NivelCalidad {
    if (nivel) {
      this.control.fijar(nivel);
      this.aplicarCalidad();
    }
    return this.control.nivel;
  }

  get escalon(): number {
    return this.control.indice;
  }

  linterna(on?: boolean): boolean {
    if (on !== undefined) this.linternaLuz.activar(on);
    return this.linternaLuz.activa;
  }

  /** Para la calidad adaptativa: registra la duración real de un fotograma. */
  cuadro(dt: number): void {
    if (this.fija) return;
    if (this.control.cuadro(dt)) this.aplicarCalidad();
  }

  /** Carga GLB, texturas, lightmap y sondas. `base` es la carpeta de `public/nivel/`. */
  async cargarNivel(datos: DatosNivel, base: string, progreso: Progreso = () => {}): Promise<void> {
    if (this.nivel) this.escena.remove(this.nivel.grupo);
    if (this.atmosfera) this.escena.remove(this.atmosfera.grupo);
    if (this.baliza) this.escena.remove(this.baliza.luz, this.baliza.luz.target);
    const n = await cargarNivel(datos, base, this.renderer, progreso, this.control.nivel);
    this.nivel = n;
    this.escena.add(n.grupo);
    const emerg = datos.luces.find((l) => l.tipo === 'emergencia');
    this.baliza = emerg ? new Baliza(this.escena, emerg) : null;
    const volumenes = n.sondas.length ? n.sondas.map((s) => s.caja) : [datos.limites];
    this.atmosfera = new Atmosfera(datos, volumenes, n.uniformes);
    this.escena.add(this.atmosfera.grupo);
    this.aplicarCalidad();
    this.precompilar();
  }

  /** Compila todos los programas ahora (con y sin linterna) para no dar tirones al empezar. */
  precompilar(): void {
    // Con posprocesado la escena se dibuja en un búfer lineal (sin tone mapping): se compila para él.
    const antes = this.linternaLuz.activa;
    this.renderer.setRenderTarget(this.ajustes.post ? this.post.escena : null);
    this.renderer.compile(this.escena, this.camara);
    this.linternaLuz.activar(!antes);
    this.renderer.compile(this.escena, this.camara);
    this.linternaLuz.activar(antes);
    if (this.superpuesta) this.renderer.compile(this.superpuesta.escena, this.superpuesta.camara);
    this.renderer.setRenderTarget(null);
  }

  /** Pasada que se dibuja encima de la escena (el arma), o null para quitarla. */
  superponer(p: PasadaSuperpuesta | null): void {
    this.superpuesta = p;
  }

  /** Nivel cargado (mallas, sondas, lightmap) o null. */
  get nivelCargado(): NivelCargado | null {
    return this.nivel;
  }

  /** Ajustes del escalón de calidad vigente. */
  get ajustesCalidad(): AjustesCalidad {
    return this.ajustes;
  }

  /** Dibuja la pasada superpuesta sobre lo ya dibujado, limpiando solo la profundidad. */
  private dibujarSuperpuesta(): void {
    const p = this.superpuesta, r = this.renderer;
    if (!p) return;
    const c0 = r.info.render.calls, t0 = r.info.render.triangles;
    r.autoClear = false;
    r.clearDepth();
    r.render(p.escena, p.camara);
    r.autoClear = true;
    this.ultima.llamadasArma = r.info.render.calls - c0;
    this.ultima.triangulosArma = r.info.render.triangles - t0;
  }

  /**
   * Ajustes finos para comparar capturas sin recompilar: `exposicion`, `reflejos`
   * (envMapIntensity de todo el nivel), `oclusion` (oclusión especular), `normalizacion` (umbral de
   * la normalización de reflejos con el lightmap), `averiada` (parpadeo fijo de 0 a 1; -1 = el
   * normal), `bloom`, `vineta`, `grano`, `aberracion`. Devuelve el valor vigente.
   */
  ajuste(nombre: string, valor?: number): number | null {
    const fin = this.post.matFinal.uniforms;
    const u = this.nivel?.uniformes;
    const tabla: Record<string, [() => number, (v: number) => void]> = {
      exposicion: [() => this.exposicion, (v) => { this.exposicion = v; }],
      averiada: [() => this.averiadaFija ?? -1, (v) => { this.averiadaFija = v < 0 ? null : v; }],
      oclusion: [() => u?.uOclusion.value ?? 0, (v) => { if (u) u.uOclusion.value = v; }],
      normalizacion: [() => u?.uRefNorm.value ?? 0, (v) => { if (u) u.uRefNorm.value = v; }],
      reflejos: [
        () => this.nivel?.materiales.values().next().value?.envMapIntensity ?? 0,
        (v) => { for (const m of this.nivel?.materiales.values() ?? []) m.envMapIntensity = v; },
      ],
      bloom: [() => fin.uBloom.value, (v) => { fin.uBloom.value = v; }],
      vineta: [() => fin.uVineta.value, (v) => { fin.uVineta.value = v; }],
      grano: [() => fin.uGrano.value, (v) => { fin.uGrano.value = v; }],
      aberracion: [() => fin.uAberracion.value, (v) => { fin.uAberracion.value = v; }],
    };
    const e = tabla[nombre];
    if (!e) return null;
    if (valor !== undefined) e[1](valor);
    return e[0]();
  }

  /** Añade objetos propios (drones, efectos) a la escena. */
  anadir(o: THREE.Object3D): void {
    this.escena.add(o);
  }

  /** `fn` se llama en cada `render`, con la cámara ya colocada y antes de dibujar. */
  alDibujar(fn: (camara: THREE.PerspectiveCamera, tiempo: number) => void): void {
    this.porFotograma.push(fn);
  }

  estadoNivel(): EstadoNivel {
    return this.nivel?.estado ?? SIN_NIVEL;
  }

  /** `tiempo`: segundos de juego (anima las luces y el polvo; con `?capture` avanza con `lab.step`). */
  render(cam: CamaraDatos, tiempo = 0): void {
    this.camara.position.set(...cam.pos);
    this.camara.rotation.set(cam.pitch, cam.yaw, cam.alabeo ?? 0);
    this.camara.updateMatrixWorld();
    this.linternaLuz.seguir(this.camara);
    for (const fn of this.porFotograma) fn(this.camara, tiempo);

    if (this.nivel) {
      const f = this.nivel.indiceParpadeo >= 0 ? this.averiadaFija ?? factorAveriada(tiempo) : 1;
      this.nivel.uniformes.uParpadeo.value.w = f;
      const pulso = this.baliza ? this.baliza.actualizar(tiempo) : 1;
      const piloto = this.nivel.materiales.get('luz_emergencia');
      if (piloto) piloto.emissiveIntensity = pulso;
      if (this.atmosfera) {
        const u = this.atmosfera.u;
        u.uTiempo.value = tiempo;
        u.uLinOn.value = this.linternaLuz.activa ? 1 : 0;
        u.uLinPos.value.copy(this.linternaLuz.luz.position);
        u.uLinDir.value.subVectors(this.linternaLuz.luz.target.position, this.linternaLuz.luz.position).normalize();
        this.atmosfera.pulso(pulso);
      }
    }

    const r = this.renderer;
    r.info.reset();
    r.toneMappingExposure = this.exposicion;
    if (this.ajustes.post) {
      r.setRenderTarget(this.post.escena);
      r.render(this.escena, this.camara);
      const llamadasEscena = r.info.render.calls, triangulosEscena = r.info.render.triangles;
      this.dibujarSuperpuesta();
      this.post.matFinal.uniforms.uTiempo.value = tiempo;
      // la exposición la aplica el tone mapping de la pasada final (toneMappingExposure)
      this.post.terminar(r, tiempo);
      this.ultima = { ...this.ultima, llamadas: r.info.render.calls, triangulos: r.info.render.triangles, llamadasEscena, triangulosEscena };
    } else {
      r.setRenderTarget(null);
      r.render(this.escena, this.camara);
      const c = r.info.render.calls, t = r.info.render.triangles;
      this.dibujarSuperpuesta();
      const i = r.info.render;
      this.ultima = { ...this.ultima, llamadas: i.calls, triangulos: i.triangles, llamadasEscena: c, triangulosEscena: t };
    }
  }

  /** Datos del último `render`. */
  info(): InfoRender {
    return this.ultima;
  }
}
