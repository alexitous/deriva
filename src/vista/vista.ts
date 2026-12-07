import * as THREE from 'three';
import type { DatosNivel, Vec3 } from '../nivel/tipos';
import { Atmosfera } from './atmosfera';
import {
  calidadInicial, ControlCalidad, leerGuardada, leerModo, nivelDeIndice, type AjustesCalidad, type ModoCalidad, type NivelCalidad,
} from './calidad';
import { Baliza, Linterna } from './luces';
import type { VarianteNivel } from './materiales';
import {
  calidadNivel, cargarNivel, elegirSondasBarato, ESTADO_VACIO, type EstadoNivel, type NivelCargado, type Progreso,
} from './nivel';
import { instalarSelectorCalidad } from '../interfaz/calidad';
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

/** Milisegundos de CPU de cada bloque del último `render` (para buscar el trabajo por fotograma). */
export interface TiemposRender {
  /** Funciones de `alDibujar` (arma, drones, efectos). */
  externos: number;
  /** Uniformes del nivel, sondas, linterna, baliza y atmósfera. */
  nivel: number;
  /** `renderer.render` de la escena principal (incluye sombras). */
  escena: number;
  /** Pasada superpuesta (arma). */
  arma: number;
  /** Bloom y pasada final. */
  post: number;
}

/** Ajustes forzados por el diagnóstico (`?diag`) por encima del escalón vigente. */
export interface ForzadoDiag {
  variante?: Partial<VarianteNivel>;
  sombreador?: NivelCalidad;
  post?: boolean;
  msaa?: number;
  bloom?: boolean;
  atmosfera?: boolean;
  /** Multiplica la escala del escalón. */
  escala?: number;
}

const CLAVE_GUARDADA = 'deriva.calidad';

export interface OpcionesVista {
  /** Nivel inicial. Solo se respeta con `fija` o si la URL trae `?calidad=`; si no, se elige solo. */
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
  private readonly post: Post;
  private readonly control: ControlCalidad;
  private readonly fovH: number;
  /** Sin calidad adaptativa (capturas y diagnóstico). */
  fija: boolean;
  /** Modo elegido: automático o un nivel fijo (el control solo se mueve dentro de ese nivel). */
  private modo: ModoCalidad = 'auto';
  /** Guardar en localStorage los cambios (no con `?capture` ni con `?calidad=`). */
  private guardar = false;
  private forzado: ForzadoDiag = {};
  private sondasBarato: [number, number] = [-1, -1];
  private piloto: { std: THREE.MeshStandardMaterial; barato: THREE.Color[]; base: THREE.Color } | null = null;
  /** Tiempos del último `render`. */
  readonly tiempos: TiemposRender = { externos: 0, nivel: 0, escena: 0, arma: 0, post: 0 };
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
    this.post = new Post(this.renderer.getContext() as WebGL2RenderingContext);
    this.control = new ControlCalidad(op.calidad ?? 'alto');
    if (!this.fija) this.calidadDeArranque();
    this.linternaLuz = new Linterna(this.escena);
    this.aplicarCalidad();
    addEventListener('resize', () => this.redimensionar());
    if (typeof document !== 'undefined') instalarSelectorCalidad(this);
  }

  /** GPU (`UNMASKED_RENDERER_WEBGL`) o '' si el navegador no la dice. */
  get gpu(): string {
    const gl = this.renderer.getContext();
    const ext = gl.getExtension('WEBGL_debug_renderer_info');
    return ext ? String(gl.getParameter(ext.UNMASKED_RENDERER_WEBGL)) : '';
  }

  /**
   * Calidad al arrancar sin `?capture`: la de la URL (`?calidad=alto|medio|bajo|auto`, sin guardar);
   * si no, la guardada (modo y último escalón del automático); si no hay nada, la que toca al
   * dispositivo (táctil o GPU modesta → bajo).
   */
  private calidadDeArranque(): void {
    const url = leerModo(new URLSearchParams(location.search).get('calidad'));
    let guardada = null;
    try { guardada = leerGuardada(localStorage.getItem(CLAVE_GUARDADA)); } catch { /* sin almacenamiento */ }
    this.guardar = !url;
    const modo = url ?? guardada?.modo ?? 'auto';
    this.modo = modo;
    if (modo !== 'auto') { this.control.fijar(modo, true); return; }
    if (!url && guardada?.indice !== undefined) { this.control.irA(guardada.indice); return; }
    const mem = (navigator as Navigator & { deviceMemory?: number }).deviceMemory;
    this.control.fijar(calidadInicial({ tactil: matchMedia('(pointer: coarse)').matches, gpu: this.gpu, memoria: mem }));
  }

  private guardarCalidad(): void {
    if (!this.guardar) return;
    try {
      localStorage.setItem(CLAVE_GUARDADA, JSON.stringify(this.modo === 'auto' ? { modo: 'auto', indice: this.control.indice } : { modo: this.modo }));
    } catch { /* sin almacenamiento */ }
  }

  /**
   * Modo elegido en opciones: `auto` (empieza donde estaba y se adapta) o un nivel (fija el
   * sombreador y los efectos; solo la resolución se adapta dentro del nivel). Se guarda.
   */
  modoCalidad(m?: ModoCalidad): ModoCalidad {
    if (m && m !== this.modo) {
      this.modo = m;
      if (m === 'auto') this.control.irA(this.control.indice);
      else this.control.fijar(m, true);
      this.guardar = true;
      this.guardarCalidad();
      this.aplicarCalidad();
    }
    return this.modo;
  }

  /** Para el diagnóstico: fuerza ajustes por encima del escalón (`{}` = ninguno). */
  forzar(f: ForzadoDiag): void {
    this.forzado = { ...f };
    this.aplicarCalidad();
  }

  /** Formato de los búferes del posprocesado. */
  get formatoPost(): string {
    return this.post.formato;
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
    const f = this.forzado;
    const base = this.control.ajustes;
    const a: AjustesCalidad = {
      ...base,
      escala: base.escala * (f.escala ?? 1),
      post: f.post ?? base.post,
      msaa: f.msaa ?? base.msaa,
      bloom: f.bloom ?? base.bloom,
      atmosfera: f.atmosfera ?? base.atmosfera,
      sombreador: f.sombreador ?? base.sombreador,
    };
    this.ajustes = a;
    this.post.configurar({ bloom: a.bloom, bloomReducido: a.bloomReducido, efectos: a.efectos, msaa: a.msaa });
    if (!a.post) this.post.liberar();
    this.linternaLuz.sombras(a.sombras);
    this.baliza?.activar(a.baliza);
    this.atmosfera?.calidad(a.atmosfera);
    if (this.nivel) {
      const antes = this.nivel.sombreador;
      calidadNivel(this.nivel, a.sombreador, { paralaje: true, sucReflejos: true, ...f.variante });
      this.sondasBarato = [-1, -1];
      if (antes !== a.sombreador) this.precompilar();
    }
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

  /** Nivel del escalón vigente (sin lo forzado por el diagnóstico). */
  get nivelEscalon(): NivelCalidad {
    return nivelDeIndice(this.control.indice);
  }

  linterna(on?: boolean): boolean {
    if (on !== undefined) this.linternaLuz.activar(on);
    return this.linternaLuz.activa;
  }

  /** Para la calidad adaptativa: registra la duración real de un fotograma. */
  cuadro(dt: number): void {
    if (this.fija) return;
    if (this.control.cuadro(dt)) {
      this.aplicarCalidad();
      this.guardarCalidad();
    }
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
    const std = n.materiales.get('luz_emergencia') ?? null;
    this.piloto = std ? {
      std,
      barato: (['medio', 'bajo'] as const).map((k) => (n.baratos[k].get('luz_emergencia')?.uniforms.uEmisivo.value as THREE.Color)).filter(Boolean),
      base: std.emissive.clone(),
    } : null;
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
    if (!p) { this.ultima.llamadasArma = 0; this.ultima.triangulosArma = 0; return; }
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
        (v) => {
          for (const m of this.nivel?.materiales.values() ?? []) m.envMapIntensity = v;
          if (this.nivel) this.nivel.uniformesBarato.uReflejos.value = v;
        },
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
    const t0 = performance.now();
    this.camara.position.set(...cam.pos);
    this.camara.rotation.set(cam.pitch, cam.yaw, cam.alabeo ?? 0);
    this.camara.updateMatrixWorld();
    this.linternaLuz.seguir(this.camara);
    for (const fn of this.porFotograma) fn(this.camara, tiempo);
    const t1 = performance.now();

    const n = this.nivel;
    if (n) {
      const f = n.indiceParpadeo >= 0 ? this.averiadaFija ?? factorAveriada(tiempo) : 1;
      n.uniformes.uParpadeo.value.w = f;
      const pulso = this.baliza ? this.baliza.actualizar(tiempo) : 1;
      if (this.piloto) {
        this.piloto.std.emissiveIntensity = pulso;
        for (const c of this.piloto.barato) c.copy(this.piloto.base).multiplyScalar(pulso);
      }
      if (n.sombreador !== 'alto') {
        // sombreador barato: sondas elegidas por la cámara y linterna analítica
        this.sondasBarato = elegirSondasBarato(n, this.camara.position, this.sondasBarato);
        const b = n.uniformesBarato;
        this.linternaLuz.aUniformes(b.uLinPos.value, b.uLinDir.value, b.uLinColor.value, b.uLinCono.value);
      }
      if (this.atmosfera && this.ajustes.atmosfera) {
        const u = this.atmosfera.u;
        u.uTiempo.value = tiempo;
        u.uLinOn.value = this.linternaLuz.activa ? 1 : 0;
        u.uLinPos.value.copy(this.linternaLuz.luz.position);
        u.uLinDir.value.subVectors(this.linternaLuz.luz.target.position, this.linternaLuz.luz.position).normalize();
      }
      this.atmosfera?.pulso(pulso);
    }
    const t2 = performance.now();

    const r = this.renderer;
    const ul = this.ultima;
    r.info.reset();
    r.toneMappingExposure = this.exposicion;
    let t3: number, t4: number;
    if (this.ajustes.post) {
      r.setRenderTarget(this.post.escena);
      r.render(this.escena, this.camara);
      ul.llamadasEscena = r.info.render.calls;
      ul.triangulosEscena = r.info.render.triangles;
      t3 = performance.now();
      this.dibujarSuperpuesta();
      t4 = performance.now();
      // la exposición la aplica el tone mapping de la pasada final (toneMappingExposure)
      this.post.terminar(r, tiempo);
    } else {
      r.setRenderTarget(null);
      r.render(this.escena, this.camara);
      ul.llamadasEscena = r.info.render.calls;
      ul.triangulosEscena = r.info.render.triangles;
      t3 = performance.now();
      this.dibujarSuperpuesta();
      t4 = performance.now();
    }
    ul.llamadas = r.info.render.calls;
    ul.triangulos = r.info.render.triangles;
    const t5 = performance.now();
    const ti = this.tiempos;
    ti.externos = t1 - t0;
    ti.nivel = t2 - t1;
    ti.escena = t3 - t2;
    ti.arma = t4 - t3;
    ti.post = t5 - t4;
  }

  /** Datos del último `render`. */
  info(): InfoRender {
    return this.ultima;
  }
}
