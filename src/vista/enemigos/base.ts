// Base de las vistas de los drones con modelo fundido (escupidor y coloso): carga del modelo y su
// atlas, una malla instanciada con todas las partes (y otra simplificada para los lejanos), luz de la
// zona y reflejos de sonda (`entorno.ts`), sombras, halos y chispas compartidos (`efectos.ts`),
// sincronización con la simulación (vivos y cadáveres), raíz suavizada y apartada de las paredes,
// destello y sacudida por daño y las medidas de los pies para `window.lab`. Cada tipo pone la
// animación (`animar`) y sus eventos propios. Lee la simulación y nunca la modifica.
// CPU (H5.2, ver `plan.ts`): los lejanos y los que no se ven se animan a menos fotogramas por segundo
// (cada dron guarda las matrices de su última animación), el tinte de la zona se recalcula por
// turnos, y en calidad baja todos van con el simplificado y sin sombras de contacto ni halos.
import * as THREE from 'three';
import type { DatosNivel, Vec3 } from '../../nivel/tipos';
import type { EventoPartida, Partida } from '../../sim/partida';
import type { Dron } from '../../sim/enemigos';
import type { TipoEnemigo } from '../../sim/datos/enemigos';
import { Azar } from '../../sim/azar';
import type { Vista } from '../vista';
import { Muelle, suavizar, limitar, envolver } from '../arma/muelle';
import { cargarModelo } from './carga';
import type { DatosModelo } from './datos';
import { EfectosDrones } from './efectos';
import { EntornoDrones } from './entorno';
import { ModeloFundido, type Canal } from './fundido';
import { Jerarquia } from './jerarquia';
import { ceder, crearLod, type OpcionesLod } from './lod';
import type { Marcha } from './marcha';
import { crearUniformes, materialDron, type UniformesReptador } from './material';
import {
  B_ANIMADOS, B_ANIMAR, B_DRONES, B_EFECTOS, B_ENTORNO, B_INSTANCIAS, B_LOD, B_LUZ, nuevoRitmo, pasoAnimacion, tocaTinte, type RitmoDron,
} from './plan';
import { perfil } from '../../sim/perfil';

export interface ConfigTipo {
  tipo: TipoEnemigo;
  /** Para mensajes y nombres de mallas. */
  nombre: string;
  capacidad: number;
  /** Escala de dibujo del modelo. */
  escala: number;
  /** Altura (m, sin escala) a la que se mide la luz de la zona. */
  alturaLuz: number;
  /** Radio con el que el dibujo se aparta de las paredes, m. */
  radioVisual: number;
  /** Radio de la sombra de contacto, m. */
  radioMancha: number;
  /** Esfera para el recorte por cámara (centro a `alturaEsfera` sobre los pies), m. */
  radioEsfera: number;
  alturaEsfera: number;
  /** Drones con el modelo completo (los más cercanos en cuadro a menos de `distLod` m). */
  cercanos: number;
  distLod: number;
  /** Partes en el orden de las matrices (cada padre antes que sus hijos) y canal de luz de cada una. */
  orden: readonly string[];
  canales: Readonly<Record<string, Canal>>;
  /** Simplificación de los lejanos (null = siempre el completo). */
  lod: OpcionesLod | null;
  /** Segundos que se dibuja el cadáver. */
  duracionMuerte: number;
}

export interface VisualBase {
  id: number;
  dron: Dron | null;
  semilla: number;
  raiz: { x: number; y: number; z: number; yaw: number };
  aparte: [number, number];
  posPrev: [number, number];
  /** `posPrev` vale (la primera vez no hay posición anterior). */
  hayPrev: boolean;
  vel: [number, number];
  velEscalar: number;
  yawPrev: number;
  giro: number;
  acel: number;
  destello: number;
  muerte: { t0: number; lado: number } | null;
  estado: string;
  tinte: THREE.Color;
  edad: number;
  marca: number;
  /** Emisivo de cada canal (ojo, testigo, extra) y color del extra. */
  emis: { ojo: number; testigo: number; extra: number };
  emiCol: THREE.Color | null;
  ojoPos: THREE.Vector3;
  ojoDir: THREE.Vector3;
  sacAlabeo: Muelle;
  sacCabeceo: Muelle;
  sacEmpuje: Muelle;
  /** Pies (cinemática directa) del fotograma anterior y si estaban apoyados. */
  piesPrev: THREE.Vector3[];
  apoyadosPrev: boolean[];
  /** Cuándo se anima (H5.2) y las matrices de la última animación (16 números por parte). */
  ritmo: RitmoDron;
  matrices: Float32Array;
  /** Tinte de la luz de la zona recalculado por turnos (el dibujado se le acerca suavemente). */
  tinteObj: THREE.Color;
  enCuadro: boolean;
  dist: number;
  /** Orden por distancia entre los drones en cuadro (0 = el más cercano). */
  puesto: number;
}

/** Medidas de un fotograma (para `window.lab`). */
export interface MedidasPies {
  desl: number;
  err: number;
  apoy: number;
}

export interface EstadoTipo {
  cargado: boolean;
  error: string | null;
  dibujados: number;
  cadaveres: number;
  enCuadro: number;
  /** Partes del modelo y llamadas de dibujo propias (modelo completo + simplificado) en el último fotograma. */
  partes: number;
  llamadas: number;
  deslizamiento: number;
  errorPies: number;
  peorPie: string;
  apoyados: number;
  ms: number;
  msMedia: number;
  lod: { listo: boolean; cerca: number; lejos: number; triangulosCompleto: number; triangulosSimple: number };
  triangulosDibujados: number;
  reflejos: boolean;
  bytes: number;
  triangulos: number;
  escala: number;
  /** Milisegundos de cada paso de la carga (el LOD incluye las esperas al ceder el hilo). */
  carga: Record<string, number>;
}

const Y = new THREE.Vector3(0, 1, 0);
/** Color del halo del ojo por defecto. */
const OJO_ROJO: readonly number[] = [1, 0.012, 0.006];
const porDistancia = (a: { dist: number }, b: { dist: number }) => a.dist - b.dist;

export abstract class VistaDronesBase<V extends VisualBase, D extends DatosModelo> {
  readonly grupo = new THREE.Group();
  error: string | null = null;
  protected datos: D | null = null;
  protected jer: Jerarquia | null = null;
  protected completo: ModeloFundido | null = null;
  protected simple: ModeloFundido | null = null;
  protected readonly uniformes: UniformesReptador = crearUniformes();
  protected readonly entorno: EntornoDrones;
  protected readonly mats: THREE.Matrix4[] = [];
  protected readonly visuales = new Map<number, V>();
  protected partida: Partida | null = null;
  protected tiempo = 0;
  protected readonly azar: Azar;
  protected readonly v = new THREE.Vector3();
  protected readonly c = new THREE.Color();
  protected readonly mRaiz = new THREE.Matrix4();
  protected readonly mInv = new THREE.Matrix4();
  protected peor = '';
  /** Datos del peor pie del último fotograma (el texto `peor` se compone al pedir el estado). */
  private readonly peorDatos = { id: 0, estado: '', pie: 0, v: 0, giro: 0 };
  private hayPeor = false;
  private pendientes: EventoPartida[] = [];
  private tAnterior: number | null = null;
  private marca = 0;
  private bytes = 0;
  private enCuadro = 0;
  private cuenta = { cerca: 0, lejos: 0 };
  private ultimo = { desl: 0, err: 0, apoy: 0, ms: 0, msMedia: 0 };
  private readonly frustum = new THREE.Frustum();
  private readonly esfera: THREE.Sphere;
  private readonly candidatos: V[] = [];
  private cuadro = 0;
  /** Matriz de una parte leída de las guardadas de un dron (temporal). */
  protected readonly mParte = new THREE.Matrix4();
  private readonly cercanos = new Set<V>();
  private readonly posTmp: Vec3 = [0, 0, 0];

  constructor(protected readonly vista: Vista, nivel: DatosNivel, readonly efectos: EfectosDrones, readonly cfg: ConfigTipo) {
    this.grupo.name = cfg.nombre;
    this.entorno = new EntornoDrones(vista, nivel, this.uniformes, cfg.alturaLuz * cfg.escala, cfg.nombre);
    this.esfera = new THREE.Sphere(new THREE.Vector3(), cfg.radioEsfera);
    this.azar = new Azar(0x51a7 ^ cfg.tipo.length * 977);
  }

  get cargado(): boolean {
    return this.datos !== null;
  }

  get ultimoTiempo(): number {
    return this.tiempo;
  }

  /** Milisegundos de cada paso de la carga (`descarga`, `montar`, `lod`), para medir lo que bloquea. */
  readonly carga: Record<string, number> = {};

  /** Descarga el modelo (`base` = carpeta `enemigos/`). Devuelve false si falla (anota el error). */
  async cargar(base: string): Promise<boolean> {
    try {
      let t0 = performance.now();
      const r = await cargarModelo<D>(base, this.cfg.tipo, this.vista.gl);
      this.carga.descarga = performance.now() - t0;
      t0 = performance.now();
      const jer = new Jerarquia(r.datos, this.cfg.orden);
      r.escena.updateMatrixWorld(true);
      const geos = jer.partes.map((p) => {
        const nodo = r.escena.getObjectByName(p.nombre) as THREE.Mesh | undefined;
        if (!nodo?.isMesh) throw new Error(`${r.datos.modelo}: falta la malla ${p.nombre}`);
        (nodo.material as THREE.Material).dispose();
        return nodo.geometry;
      });
      const canales = jer.partes.map((p) => this.cfg.canales[p.nombre] ?? 0);
      const intensidad = r.datos.materiales[this.cfg.tipo].intensidad_emisiva;
      const material = (nombre: string) => (matrices: { value: THREE.DataTexture | null }) =>
        materialDron(intensidad, r.texturas, this.uniformes, { matrices, nombre });
      this.completo = new ModeloFundido(geos, canales, this.cfg.capacidad, material(this.cfg.tipo), `${this.cfg.tipo}_completo`);
      this.grupo.add(this.completo.malla);
      this.carga.montar = performance.now() - t0;
      if (this.cfg.lod) {
        // el LOD se genera por trozos, cediendo el hilo (ver `crearLod`)
        await ceder();
        t0 = performance.now();
        const lod = await crearLod(geos, this.cfg.lod);
        this.carga.lod = performance.now() - t0;
        this.simple = new ModeloFundido(lod.partes.map((x) => x.geometria), canales, this.cfg.capacidad, material(`${this.cfg.tipo}_lod`), `${this.cfg.tipo}_lod`);
        this.grupo.add(this.simple.malla);
      }
      for (const _ of jer.partes) this.mats.push(new THREE.Matrix4());
      for (const m of [this.completo, this.simple]) {
        if (!m) continue;
        this.entorno.materiales.push(m.material);
        this.entorno.mallas.push(m.malla);
      }
      this.jer = jer;
      this.bytes = r.bytes;
      this.alCargar(r.datos, jer);
      this.datos = r.datos;
      return true;
    } catch (e) {
      this.error = e instanceof Error ? e.message : String(e);
      console.error(`No se pudo cargar el ${this.cfg.tipo}:`, e);
      return false;
    }
  }

  /** Prepara la animación con los datos del modelo (IK, marcha…). */
  protected abstract alCargar(datos: D, jer: Jerarquia): void;
  /** Visual nuevo a partir del común. */
  protected abstract nuevoVisual(base: VisualBase, d: Dron | null): V;
  /**
   * Pose, marcha, IK y matrices de un dron (en `this.mats`), con `vis.ojoPos`, `vis.ojoDir` y
   * `vis.emis` al día. Mide los pies en `st`.
   */
  protected abstract animar(vis: V, dt: number, cam: THREE.Camera, st: MedidasPies): void;
  /** Eventos propios del tipo (disparo, golpe…). */
  protected evento(_e: EventoPartida): void {}
  /** Al recibir daño (después del destello y la sacudida comunes). */
  protected alHerir(_vis: V, _e: Extract<EventoPartida, { tipo: 'herido' }>): void {}
  /** Al morir (después de lo común). */
  protected alMorir(_vis: V): void {}
  /** Halos extra (además del ojo). */
  protected halosExtra(_vis: V, _cam: THREE.Camera): void {}

  // ───────────────────────────── eventos ─────────────────────────────

  recibir(partida: Partida | null, eventos: readonly { tipo: string }[]): void {
    if (partida !== this.partida) {
      this.limpiar();
      this.partida = partida;
    }
    for (const e of eventos) this.pendientes.push(e as EventoPartida);
    if (this.pendientes.length > 512) this.pendientes.splice(0, this.pendientes.length - 512);
  }

  limpiar(): void {
    this.visuales.clear();
    this.pendientes = [];
  }

  private procesar(): void {
    const ev = this.pendientes;
    this.pendientes = [];
    for (const e of ev) {
      switch (e.tipo) {
        case 'herido': {
          const vis = this.visuales.get(e.id);
          if (!vis || vis.muerte) break;
          const k = limitar(e.dano / (this.cfg.tipo === 'coloso' ? 60 : 20), 0.4, 2);
          vis.destello = Math.min(1.5, vis.destello + 0.6 + 0.3 * k);
          vis.sacCabeceo.golpe(0.06 * k);
          vis.sacEmpuje.golpe(0.02 * k);
          vis.sacAlabeo.golpe(this.azar.entre(-0.08, 0.08) * k);
          this.alHerir(vis, e);
          break;
        }
        case 'muerte': {
          if (e.enemigo !== this.cfg.tipo) break;
          let vis = this.visuales.get(e.id);
          if (!vis) {
            const d = this.partida?.gestor.drones.find((x) => x.id === e.id && x.tipo === this.cfg.tipo);
            vis = this.crear(d ?? null, e.id, d ? d.pos : [e.pos[0], 0, e.pos[2]], d?.yaw ?? 0);
          }
          if (!vis.muerte) this.morir(vis);
          break;
        }
        default:
          this.evento(e);
      }
    }
  }

  private morir(vis: V): void {
    vis.muerte = { t0: this.tiempo, lado: (vis.semilla * 3.1) % 2 < 1 ? -1 : 1 };
    vis.dron = null;
    vis.destello = 1.2;
    this.alMorir(vis);
  }

  // ───────────────────────────── por fotograma ─────────────────────────────

  actualizar(cam: THREE.PerspectiveCamera, tiempo: number): void {
    const t0 = perfil.ahora();
    const dt = this.tAnterior === null ? 0 : limitar(tiempo - this.tAnterior, 0, 0.1);
    this.tAnterior = tiempo;
    this.tiempo = tiempo;
    if (!this.jer || !this.completo) return;
    let t = perfil.ahora();
    this.entorno.fotograma(cam, tiempo);
    B_ENTORNO.sumar(t);
    this.procesar();
    this.sincronizar();
    const ef = this.efectos;
    ef.fotograma(tiempo, dt);
    const st = this.st;
    st.desl = 0; st.err = 0; st.apoy = 0;
    this.peor = '';
    this.hayPeor = false;
    // En calidad baja: todos con el simplificado, sin sombras de contacto ni halos.
    const bajo = this.vista.calidad() === 'bajo';
    t = perfil.ahora();
    cam.updateMatrixWorld();
    this.frustum.setFromProjectionMatrix(this.mInv.multiplyMatrices(cam.projectionMatrix, cam.matrixWorldInverse));
    const cfg = this.cfg;
    // En cuadro (con la posición de la simulación: la raíz de los que no se animan va atrasada) y
    // modelo completo para los `cercanos` más próximos a menos de `distLod`; el resto, el simplificado.
    this.cercanos.clear();
    this.candidatos.length = 0;
    for (const vis of this.visuales.values()) {
      vis.enCuadro = this.enCamara(vis);
      vis.dist = this.esfera.center.distanceTo(cam.position);
      vis.puesto = 1e9;
      if (vis.enCuadro) this.candidatos.push(vis);
    }
    // en cuadro, por distancia: su puesto marca el ritmo de la animación (`plan.ts`)
    this.candidatos.sort(porDistancia);
    const maxCerca = bajo && this.simple ? 0 : this.simple ? cfg.cercanos : cfg.capacidad;
    for (let k = 0, cerca = 0; k < this.candidatos.length; k++) {
      const vis = this.candidatos[k];
      // puesto entre todos los drones (de los tres tipos); los cadáveres, entre los de este tipo
      vis.puesto = vis.dron ? ef.puesto(vis.dron.id, cam, this.partida?.gestor.drones ?? [], tiempo) : k;
      if (cerca < maxCerca && (vis.dist < cfg.distLod || !this.simple)) { this.cercanos.add(vis); cerca++; }
    }
    B_LOD.sumar(t);
    this.completo.empezar();
    this.simple?.empezar();
    const n = this.visuales.size;
    const cuadro = ++this.cuadro;
    const fTinte = dt > 0 ? 1 - Math.exp(-12 * dt) : 1;
    let k = 0, animados = 0;
    const partes = this.jer.partes.length;
    for (const vis of this.visuales.values()) {
      const paso = pasoAnimacion(vis.ritmo, dt, vis.enCuadro, vis.dist, vis.puesto);
      if (paso >= 0) {
        t = perfil.ahora();
        this.animar(vis, paso, cam, st);
        for (let j = 0; j < partes; j++) vis.matrices.set(this.mats[j].elements, j * 16);
        B_ANIMAR.sumar(t);
        animados++;
      }
      if (tocaTinte(k++, n, cuadro)) {
        t = perfil.ahora();
        this.entorno.tinte(vis.raiz.x, vis.raiz.y, vis.raiz.z, vis.tinteObj);
        B_LUZ.sumar(t);
      }
      vis.tinte.lerp(vis.tinteObj, fTinte);
      vis.destello *= Math.exp(-dt / 0.07);
      if (!vis.enCuadro) continue;
      t = perfil.ahora();
      const m = this.cercanos.has(vis) || !this.simple ? this.completo : this.simple;
      m.ponerPlano(vis.matrices, vis.tinte, vis.emis.ojo, vis.emis.testigo, vis.emis.extra, vis.emiCol, vis.destello);
      B_INSTANCIAS.sumar(t);
      if (bajo) continue;
      t = perfil.ahora();
      // sombra de contacto (se encoge al hundirse el cadáver)
      ef.manchas.poner(vis.raiz.x, vis.raiz.y, vis.raiz.z, cfg.radioMancha * this.sombra(vis));
      this.haloOjo(vis, cam);
      this.halosExtra(vis, cam);
      B_EFECTOS.sumar(t);
    }
    B_ANIMADOS.anadir(animados);
    t = perfil.ahora();
    this.completo.terminar();
    this.simple?.terminar();
    B_INSTANCIAS.sumar(t);
    this.cuenta.cerca = this.completo.cuantos;
    this.cuenta.lejos = this.simple?.cuantos ?? 0;
    this.enCuadro = this.cuenta.cerca + this.cuenta.lejos;
    t = perfil.ahora();
    ef.terminar();
    B_EFECTOS.sumar(t);
    const ms = perfil.ahora() - t0;
    B_DRONES.anadir(ms);
    const u = this.ultimo;
    u.desl = st.desl; u.err = st.err; u.apoy = st.apoy; u.ms = ms;
    u.msMedia = u.msMedia ? u.msMedia * 0.9 + ms * 0.1 : ms;
  }
  private readonly st: MedidasPies = { desl: 0, err: 0, apoy: 0 };

  /** En cuadro: esfera en la posición de la simulación (o en la raíz dibujada, si ya no hay dron). */
  private enCamara(vis: V): boolean {
    const d = vis.dron;
    if (d) this.esfera.center.set(d.pos[0] + vis.aparte[0], d.pos[1] + this.cfg.alturaEsfera, d.pos[2] + vis.aparte[1]);
    else this.esfera.center.set(vis.raiz.x, vis.raiz.y + this.cfg.alturaEsfera, vis.raiz.z);
    return this.frustum.intersectsSphere(this.esfera);
  }

  /** Un punto del JSON en el mundo con las matrices guardadas del dron (las de su última animación). */
  protected puntoDron(vis: V, nombre: string, out: THREE.Vector3): THREE.Vector3 {
    const pt = this.jer!.infoPunto(nombre);
    return out.copy(pt.pos).applyMatrix4(this.mParte.fromArray(vis.matrices, pt.parte * 16));
  }

  /** Matriz de mundo guardada de la parte `i` del dron (de su última animación). */
  protected matrizDron(vis: V, i: number): THREE.Matrix4 {
    return this.mParte.fromArray(vis.matrices, i * 16);
  }

  /** Factor de la sombra (1 = viva; baja al hundirse el cadáver). */
  protected sombra(_vis: V): number {
    return 1;
  }

  /** Resplandor del ojo, solo si mira hacia la cámara. */
  protected haloOjo(vis: V, cam: THREE.Camera, color: readonly number[] = OJO_ROJO, tam = 0.045): void {
    this.v.copy(cam.position).sub(vis.ojoPos);
    const dist = this.v.length();
    const cara = vis.ojoDir.dot(this.v.divideScalar(Math.max(dist, 1e-4)));
    const f = THREE.MathUtils.smoothstep(cara, -0.15, 0.6) * vis.emis.ojo * 0.85;
    this.efectos.halos.poner(vis.ojoPos, color[0] * f, color[1] * f + 0.004 * f, color[2] * f, tam * this.cfg.escala);
  }

  private sincronizar(): void {
    const marca = ++this.marca;
    for (const d of this.partida?.gestor.drones ?? []) {
      if (d.tipo !== this.cfg.tipo || d.estado === 'inactivo') continue;
      let vis = this.visuales.get(d.id);
      if (!vis) {
        if (d.estado === 'morir') continue;
        vis = this.crear(d, d.id, d.pos, d.yaw);
      }
      vis.marca = marca;
      if (!vis.muerte) {
        vis.dron = d;
        if (d.estado === 'morir') this.morir(vis);
      }
    }
    for (const vis of this.visuales.values()) {
      const id = vis.id;
      const visto = vis.marca === marca;
      if ((!vis.muerte && !visto) || (vis.muerte && this.tiempo - vis.muerte.t0 > this.cfg.duracionMuerte)) this.visuales.delete(id);
    }
    while (this.visuales.size > this.cfg.capacidad) {
      let viejo: V | null = null;
      for (const v of this.visuales.values()) if (v.muerte && (!viejo || v.muerte.t0 < viejo.muerte!.t0)) viejo = v;
      if (!viejo) break;
      this.visuales.delete(viejo.id);
    }
  }

  private crear(d: Dron | null, id: number, pos: Vec3, yaw: number): V {
    const base: VisualBase = {
      id,
      dron: d,
      semilla: (id * 7.31) % 97,
      raiz: { x: pos[0], y: pos[1], z: pos[2], yaw },
      aparte: [0, 0],
      posPrev: [0, 0],
      hayPrev: false,
      vel: [0, 0],
      velEscalar: 0,
      yawPrev: yaw,
      giro: 0,
      acel: 0,
      destello: 0,
      muerte: null,
      estado: d?.estado ?? 'morir',
      tinte: new THREE.Color(1, 1, 1),
      edad: 0,
      marca: this.marca,
      emis: { ojo: 1, testigo: 1, extra: 1 },
      emiCol: null,
      ojoPos: new THREE.Vector3(pos[0], pos[1] + this.cfg.alturaEsfera, pos[2]),
      ojoDir: new THREE.Vector3(0, 0, -1),
      sacAlabeo: Muelle.conFrecuencia(14, 0.35),
      sacCabeceo: Muelle.conFrecuencia(12, 0.4),
      sacEmpuje: Muelle.conFrecuencia(12, 0.5),
      piesPrev: [],
      apoyadosPrev: [],
      ritmo: nuevoRitmo(id),
      matrices: new Float32Array((this.jer?.partes.length ?? 0) * 16),
      tinteObj: new THREE.Color(1, 1, 1),
      enCuadro: false,
      dist: 0,
      puesto: 0,
    };
    const vis = this.nuevoVisual(base, d);
    this.entorno.tinte(vis.raiz.x, vis.raiz.y, vis.raiz.z, vis.tinte);
    vis.tinteObj.copy(vis.tinte);
    this.visuales.set(id, vis);
    return vis;
  }

  /**
   * Raíz desde la simulación: posición apartada de las paredes con el radio del dibujo, velocidad
   * suavizada, giro limitado a `giroMax` rad/s (los pies tienen que poder seguirle) y la marcha.
   */
  protected moverRaiz(vis: V, d: Dron, dt: number, marcha: Marcha | null, giroMax: number): void {
    const p = this.posTmp;
    p[0] = d.pos[0]; p[1] = d.pos[1]; p[2] = d.pos[2];
    d.nav?.resolverCirculo(p, this.cfg.radioVisual, d.pos[1]);
    vis.aparte[0] = suavizar(vis.aparte[0], p[0] - d.pos[0], dt, 10);
    vis.aparte[1] = suavizar(vis.aparte[1], p[2] - d.pos[2], dt, 10);
    const x = d.pos[0] + vis.aparte[0], z = d.pos[2] + vis.aparte[1];
    const r = vis.raiz;
    if (vis.hayPrev && dt > 0) {
      const vx = (x - vis.posPrev[0]) / dt, vz = (z - vis.posPrev[1]) / dt;
      if (Math.hypot(vx, vz) > 25) {
        r.x = x; r.z = z; r.y = d.pos[1];
        marcha?.colocar(r);
      } else {
        vis.vel[0] = suavizar(vis.vel[0], vx, dt, 30);
        vis.vel[1] = suavizar(vis.vel[1], vz, dt, 30);
      }
    }
    vis.posPrev[0] = x; vis.posPrev[1] = z; vis.hayPrev = true;
    r.x = x; r.y = d.pos[1]; r.z = z;
    r.yaw += limitar(envolver(d.yaw - r.yaw) * (dt > 0 ? 1 - Math.exp(-14 * dt) : 1), -giroMax * dt, giroMax * dt);
    const v = Math.hypot(vis.vel[0], vis.vel[1]);
    if (dt > 0) {
      vis.giro = suavizar(vis.giro, envolver(r.yaw - vis.yawPrev) / dt, dt, 12);
      vis.acel = suavizar(vis.acel, (v - vis.velEscalar) / dt, dt, 10);
    }
    vis.yawPrev = r.yaw;
    vis.velEscalar = v;
    marcha?.paso(dt, r, vis.vel, d.pos[1]);
    vis.estado = d.estado;
  }

  /** Comprueba el pie `i` (posición por cinemática directa) frente a su apoyo de la marcha. */
  protected medirPie(vis: V, i: number, pie: THREE.Vector3, apoyo: readonly number[] | null, st: MedidasPies): void {
    const apoyado = apoyo !== null;
    if (apoyado) {
      st.apoy++;
      const err = Math.hypot(pie.x - apoyo[0], pie.y - apoyo[1], pie.z - apoyo[2]);
      // (el texto del peor pie se compone solo cuando se pide, en `estadoBase`)
      if (err > st.err) { st.err = err; const q = this.peorDatos; q.id = vis.id; q.estado = vis.estado; q.pie = i; q.v = vis.velEscalar; q.giro = vis.giro; this.hayPeor = true; }
      if (vis.apoyadosPrev[i]) st.desl = Math.max(st.desl, pie.distanceTo(vis.piesPrev[i]));
    }
    if (!vis.piesPrev[i]) vis.piesPrev[i] = new THREE.Vector3();
    vis.piesPrev[i].copy(pie);
    vis.apoyadosPrev[i] = apoyado;
  }

  /** Chispas desde un punto local del dron (m del modelo, sin escala) girado con su raíz. */
  protected chispasLocal(vis: V, x: number, y: number, z: number, n: number, vel: number): void {
    this.v.set(x, y, z).applyAxisAngle(Y, vis.raiz.yaw).multiplyScalar(this.cfg.escala);
    this.v.x += vis.raiz.x; this.v.y += vis.raiz.y; this.v.z += vis.raiz.z;
    this.efectos.chispas.rafaga(this.v, n, vel, vis.raiz.y);
  }

  /** Ajuste fino del material (como el del reptador). */
  ajuste(nombre: string, valor?: number): number | null {
    const u = this.uniformes;
    const tabla: Record<string, { value: number }> = {
      especular: u.uEspecular, difuso: u.uDifuso, especularDirecto: u.uEspecularDirecto, saturacion: u.uSaturacion,
      oclusion: u.uOclusion, emisivo: u.uEmisivo,
    };
    const e = tabla[nombre];
    if (!e) return null;
    if (valor !== undefined) e.value = valor;
    return e.value;
  }

  get llamadas(): number {
    return (this.completo?.llamadas ?? 0) + (this.simple?.llamadas ?? 0);
  }

  estadoBase(): EstadoTipo {
    let cad = 0;
    for (const v of this.visuales.values()) if (v.muerte) cad++;
    const u = this.ultimo;
    const tc = this.completo?.triangulos ?? 0, ts = this.simple?.triangulos ?? 0;
    return {
      cargado: this.cargado,
      error: this.error,
      dibujados: Math.min(this.cfg.capacidad, this.visuales.size),
      cadaveres: cad,
      enCuadro: this.enCuadro,
      partes: this.jer?.partes.length ?? 0,
      llamadas: this.llamadas,
      deslizamiento: u.desl,
      errorPies: u.err,
      peorPie: this.hayPeor
        ? `${this.peorDatos.id}:${this.peorDatos.estado}:pie${this.peorDatos.pie}:v=${this.peorDatos.v.toFixed(1)}:giro=${this.peorDatos.giro.toFixed(1)}`
        : this.peor,
      apoyados: u.apoy,
      ms: u.ms,
      msMedia: u.msMedia,
      lod: { listo: !!this.simple, cerca: this.cuenta.cerca, lejos: this.cuenta.lejos, triangulosCompleto: tc, triangulosSimple: ts },
      triangulosDibujados: this.cuenta.cerca * tc + this.cuenta.lejos * ts,
      reflejos: this.entorno.reflejos,
      bytes: this.bytes,
      triangulos: tc,
      escala: this.cfg.escala,
      carga: { ...this.carga },
    };
  }
}
