// Reptadores con el modelo real: las 23 partes del dron fundidas en una sola malla instanciada
// (`fundido.ts`: las matrices de cada parte, calculadas en CPU desde la jerarquía, van en una textura),
// marcha procedural con IK, estados animados, ojo y testigo por instancia, sombras de contacto, halos,
// chispas y el resplandor rojo del ojo más cercano (solo en alto, en la luz puntual que comparte con el
// fogonazo: ver `arma/luzCompartida.ts`). Lee la simulación (drones y eventos) y nunca la modifica.
//
// LOD: con el modelo completo solo se dibujan los `CERCANOS` drones más próximos a menos de
// `DIST_LOD`; los demás usan una versión simplificada en la carga (`lod.ts`). Cada nivel es una
// llamada de dibujo, haya los drones que haya (antes el completo eran 23 `InstancedMesh`).
//
// CPU (H5.2, ver `plan.ts`): los lejanos y los que no se ven se animan a menos fotogramas por segundo,
// el tinte de la luz de la zona se recalcula por turnos, y en calidad baja todos van con el
// simplificado y sin sombras de contacto ni halos. Sin reservas de memoria por fotograma.

import * as THREE from 'three';
import type { DatosNivel, Vec3 } from '../../nivel/tipos';
import type { EventoPartida, Partida } from '../../sim/partida';
import type { Dron } from '../../sim/enemigos';
import { Azar } from '../../sim/azar';
import type { Vista } from '../vista';
import { Muelle, suavizar, limitar, envolver } from '../arma/muelle';
import { cargarReptador } from './carga';
import type { DatosReptador } from './datos';
import { Esqueleto, type AngulosPatas } from './esqueleto';
import { excursionMaxima, holgado, prepararPatas, resolverPata, type AngulosPata, type Pata, type V3 } from './ik';
import { Marcha } from './marcha';
import { crearUniformes, materialReptador, type UniformesReptador } from './material';
import { ceder, crearLod, LOD_POR_DEFECTO } from './lod';
import {
  B_ANIMADOS, B_ANIMAR, B_DRONES, B_EFECTOS, B_ENTORNO, B_IK, B_INSTANCIAS, B_LOD, B_LUZ, B_MATRICES,
  nuevoRitmo, pasoAnimacion, tocaTinte, type RitmoDron,
} from './plan';
import { perfil } from '../../sim/perfil';
import { luzCompartida, type LuzCompartida } from '../arma/luzCompartida';
import { EfectosDrones } from './efectos';
import { EntornoDrones } from './entorno';
import { ModeloFundido, type Canal } from './fundido';
import {
  brilloOjo, DURACION_GOLPE, DURACION_MUERTE, MUERTE, PATA_ENCOGIDA, poseAparicion, poseAturdido, poseCarga,
  poseGolpe, poseMuerte, poseNeutra, poseReposo, testigo, azar01, ruido, type PoseReptador,
} from './animacion';

/** Escala de dibujo: a 0,55 m de cuerpo el modelo se pierde en el pasillo. */
export const ESCALA = 1.35;
/** Drones dibujables a la vez (vivos y cadáveres). */
export const CAPACIDAD = 16;
/** Radio con el que el dibujo se aparta de las paredes (las patas abiertas llegan a ~0,47 m). */
const RADIO_VISUAL = 0.4;
/** Bajada del cuerpo al correr (m del modelo): más agazapado y con más alcance de patas. */
const AGAZAPE = 0.01;
/** El neutro de cada pie, más abierto que el reposo: más palanca para la coxa y más zancada. */
const ABRIR_PIES = 0.06;
const GRAD = Math.PI / 180;
/** Drones que pueden ir con el modelo completo (los más cercanos) y distancia máxima para ello (m). */
export const CERCANOS = 4;
export const DIST_LOD = 5;
/** Luz roja del ojo: color y alcance (m). */
const COLOR_OJO = new THREE.Color(0xff1a08);
const ALCANCE_OJO = 3.2;
/** Partes del modelo (cuerpo, cabeza, brazos, testigo y 6 × 3 de las patas). */
const PARTES = 23;

const porDistancia = (a: { dist: number }, b: { dist: number }) => a.dist - b.dist;

interface Visual {
  id: number;
  dron: Dron | null;
  semilla: number;
  raiz: { x: number; y: number; z: number; yaw: number };
  /** Desplazamiento para apartarse de las paredes (suavizado). */
  aparte: [number, number];
  posPrev: [number, number];
  /** `posPrev` vale (la primera vez no hay posición anterior). */
  hayPrev: boolean;
  vel: [number, number];
  velEscalar: number;
  yawPrev: number;
  giro: number;
  acel: number;
  marcha: Marcha;
  /** Cuándo se anima (H5.2) y las matrices de la última animación (16 números por parte). */
  ritmo: RitmoDron;
  matrices: Float32Array;
  /** Tinte de la luz de la zona recalculado por turnos (el dibujado se le acerca suavemente). */
  tinteObj: THREE.Color;
  enCuadro: boolean;
  dist: number;
  /** Orden por distancia entre los drones en cuadro (0 = el más cercano). */
  puesto: number;
  cabeza: { guinada: number; cabeceo: number };
  sacAlabeo: Muelle;
  sacCabeceo: Muelle;
  sacEmpuje: Muelle;
  destello: number;
  tGolpe: number;
  muerte: { t0: number; lado: number; chispas: number } | null;
  estado: string;
  ang: AngulosPatas[];
  tinte: THREE.Color;
  pose: PoseReptador;
  /** Pies (cinemática directa) del fotograma anterior y si estaban apoyados. */
  piesPrev: THREE.Vector3[];
  apoyadosPrev: boolean[];
  ojoPos: THREE.Vector3;
  ojoDir: THREE.Vector3;
  edad: number;
  /** Último recuento de `sincronizar` en que se vio en la simulación. */
  marca: number;
}

/** Estado para `window.lab`. */
export interface EstadoReptadores {
  cargado: boolean;
  error: string | null;
  /** Drones dibujados (vivos + cadáveres) y cuántos de ellos son cadáveres. */
  dibujados: number;
  cadaveres: number;
  /** Drones dentro del campo de visión (los únicos que se mandan a la GPU). */
  enCuadro: number;
  /** Mallas instanciadas (partes) y llamadas de dibujo propias en el último fotograma. */
  partes: number;
  llamadas: number;
  /** Mayor desplazamiento de un pie apoyado entre dos fotogramas (m), en el último `actualizar`. */
  deslizamiento: number;
  /** Mayor distancia entre el pie dibujado y su punto de apoyo (m): IK que no llega. */
  errorPies: number;
  /** Qué pie era (dron, estado, pata, velocidad, giro). */
  peorPie: string;
  /** Pies apoyados en el último fotograma (de todos los drones). */
  apoyados: number;
  /** Milisegundos de CPU de `actualizar`: último y media móvil. */
  ms: number;
  msMedia: number;
  luzRoja: { activa: boolean; intensidad: number };
  /** Niveles de detalle: drones con el modelo completo y con el simplificado en el último fotograma. */
  lod: { listo: boolean; cerca: number; lejos: number; triangulosCompleto: number; triangulosSimple: number; llamadasSimple: number };
  /** Triángulos de los drones mandados a la GPU en el último fotograma. */
  triangulosDibujados: number;
  reflejos: boolean;
  bytes: number;
  triangulos: number;
  /** Milisegundos de cada paso de la carga (el LOD incluye las esperas al ceder el hilo). */
  carga: Record<string, number>;
  drones: { id: number; estado: string; pos: Vec3; yaw: number; ojo: number; muerto: boolean; tMuerte: number; ojoPos: Vec3; tinte: [number, number, number] }[];
}

export class VistaReptadores {
  readonly grupo = new THREE.Group();
  error: string | null = null;

  private datos: DatosReptador | null = null;
  private esqueleto: Esqueleto | null = null;
  private patas: Pata[] = [];
  private neutros: [number, number][] = [];
  private zancadaMax = 0.2;
  /** Modelo completo: las 23 partes en una malla instanciada (una llamada). */
  private completo: ModeloFundido | null = null;
  private uniformes: UniformesReptador = crearUniformes();
  private readonly mats: THREE.Matrix4[] = [];
  private cuadro = 0;
  /** Sombras, halos y chispas (compartidos con los demás tipos de dron si se pasan al construir). */
  readonly efectos: EfectosDrones;
  private readonly compartida: LuzCompartida;
  private intensidadRoja = 0;
  // LOD: malla única de los drones lejanos (todas las partes simplificadas, matrices por textura)
  private lod: ModeloFundido | null = null;
  private cuentaLod = { cerca: 0, lejos: 0 };
  private readonly entorno: EntornoDrones;
  private readonly cercanos = new Set<Visual>();
  private readonly candidatos: Visual[] = [];
  private readonly visuales = new Map<number, Visual>();
  private pendientes: EventoPartida[] = [];
  private partida: Partida | null = null;
  private tAnterior: number | null = null;
  private tiempo = 0;
  private bytes = 0;
  private triangulos = 0;
  private readonly azar = new Azar(0x7e47);
  private ultimo = { deslizamiento: 0, errorPies: 0, apoyados: 0, ms: 0, msMedia: 0, llamadas: 0 };

  // temporales
  private readonly frustum = new THREE.Frustum();
  private readonly esfera = new THREE.Sphere(new THREE.Vector3(), 0.7 * ESCALA);
  private enCuadro = 0;
  private readonly mRaiz = new THREE.Matrix4();
  private readonly mCuerpo = new THREE.Matrix4();
  private readonly mInv = new THREE.Matrix4();
  private readonly v = new THREE.Vector3();
  private readonly pie = new THREE.Vector3();
  private readonly obj: V3 = [0, 0, 0];

  constructor(private readonly vista: Vista, nivel: DatosNivel, efectos?: EfectosDrones) {
    this.grupo.name = 'reptadores';
    if (efectos) this.efectos = efectos;
    else {
      this.efectos = new EfectosDrones(CAPACIDAD, new Azar(0x5ba7), 240);
      this.grupo.add(this.efectos.grupo);
    }
    this.compartida = luzCompartida(vista);
    this.entorno = new EntornoDrones(vista, nivel, this.uniformes, 0.45, 'Reptadores');
  }

  get cargado(): boolean {
    return this.datos !== null;
  }

  /** Milisegundos de cada paso de la carga (`descarga`, `montar`, `lod`). */
  readonly carga: Record<string, number> = {};

  /** Tiempo de juego del último `actualizar`. */
  get ultimoTiempo(): number {
    return this.tiempo;
  }

  /** Descarga el modelo (`base` = carpeta `enemigos/`). Devuelve false si falla (anota el error). */
  async cargar(base: string): Promise<boolean> {
    try {
      let t0 = performance.now();
      const r = await cargarReptador(base, this.vista.gl);
      this.carga.descarga = performance.now() - t0;
      t0 = performance.now();
      this.montar(r.datos, r.escena, r.texturas);
      this.carga.montar = performance.now() - t0;
      // el LOD se genera por trozos, cediendo el hilo (ver `crearLod`)
      await ceder();
      t0 = performance.now();
      await this.montarLod(r.datos, r.escena, r.texturas);
      this.carga.lod = performance.now() - t0;
      this.bytes = r.bytes;
      this.entorno.materiales.push(this.completo!.material, this.lod!.material);
      this.entorno.mallas.push(this.completo!.malla, this.lod!.malla);
      return true;
    } catch (e) {
      this.error = e instanceof Error ? e.message : String(e);
      console.error('No se pudo cargar el reptador:', e);
      return false;
    }
  }

  private montar(datos: DatosReptador, escena: THREE.Group, tex: Parameters<typeof materialReptador>[1]): void {
    this.patas = prepararPatas(datos);
    const esq = new Esqueleto(datos, this.patas);
    escena.updateMatrixWorld(true);
    let tri = 0;
    const geos: THREE.BufferGeometry[] = [];
    for (const p of esq.partes) {
      const nodo = escena.getObjectByName(p.nombre) as THREE.Mesh | undefined;
      if (!nodo?.isMesh) throw new Error(`reptador.glb: falta la malla ${p.nombre}`);
      const g = nodo.geometry;
      (nodo.material as THREE.Material).dispose();
      geos.push(g);
      tri += (g.index ? g.index.count : g.getAttribute('position').count) / 3;
      this.mats.push(new THREE.Matrix4());
    }
    const canales = esq.partes.map((p): Canal => (p.tipo === 'testigo' ? 1 : 0));
    this.completo = new ModeloFundido(geos, canales, CAPACIDAD,
      (matrices) => materialReptador(datos, tex, this.uniformes, { matrices, nombre: 'reptador' }), 'reptador_completo');
    this.grupo.add(this.completo.malla);
    this.triangulos = tri;
    // Neutro de cada pie: en su dirección, algo más abierto que el reposo (más zancada posible), y la
    // zancada máxima que permiten los rangos con el cuerpo agazapado al correr.
    // (con un centímetro más de margen por el balanceo y las poses)
    const yCuerpo = datos.partes.cuerpo.pivote[1] - AGAZAPE - 0.01;
    let sMin = Infinity;
    this.neutros = this.patas.map((pt, i) => {
      const rp = datos.patas[i].pie_reposo;
      const r0 = Math.hypot(rp[0] - pt.coxa[0], rp[2] - pt.coxa[2]);
      const r = r0 + ABRIR_PIES;
      const x = pt.coxa[0] + pt.dir[0] * r, z = pt.coxa[2] + pt.dir[2] * r;
      const s = excursionMaxima(pt, [x, -yCuerpo, z], [0, 0, -1], 4 * GRAD);
      sMin = Math.min(sMin, s);
      return [x, z];
    });
    // margen: el pie llega a pasarse algo de media zancada (un fotograma a 5 m/s son 8 cm)
    this.zancadaMax = 2 * sMin * 0.72 * ESCALA;
    this.esqueleto = esq;
    this.datos = datos;
  }

  /** Versión simplificada de las 23 partes fundida en una malla, con su material y su textura de matrices. */
  private async montarLod(datos: DatosReptador, escena: THREE.Group, tex: Parameters<typeof materialReptador>[1]): Promise<void> {
    const esq = this.esqueleto!;
    const geos = esq.partes.map((p) => (escena.getObjectByName(p.nombre) as THREE.Mesh).geometry);
    const lod = await crearLod(geos, LOD_POR_DEFECTO);
    const canales = esq.partes.map((p): Canal => (p.tipo === 'testigo' ? 1 : 0));
    this.lod = new ModeloFundido(lod.partes.map((x) => x.geometria), canales, CAPACIDAD,
      (matrices) => materialReptador(datos, tex, this.uniformes, { matrices }), 'reptador_lod');
    this.grupo.add(this.lod.malla);
  }

  // ───────────────────────────── eventos ─────────────────────────────

  /** Eventos del fotograma (se aplican en el próximo `actualizar`). */
  recibir(partida: Partida | null, eventos: readonly { tipo: string }[]): void {
    if (partida !== this.partida) {
      this.limpiar();
      this.partida = partida;
    }
    for (const e of eventos) this.pendientes.push(e as EventoPartida);
    if (this.pendientes.length > 512) this.pendientes.splice(0, this.pendientes.length - 512);
  }

  /** Borra drones, cadáveres y chispas (al reiniciar). */
  limpiar(): void {
    this.visuales.clear();
    this.angMuerte.clear();
    this.pendientes = [];
    this.efectos.chispas.limpiar();
  }

  private procesar(): void {
    const ev = this.pendientes;
    this.pendientes = [];
    for (const e of ev) {
      switch (e.tipo) {
        case 'herido': {
          const vis = this.visuales.get(e.id);
          if (!vis || vis.muerte) break;
          const k = limitar(e.dano / 20, 0.4, 2);
          vis.destello = Math.min(1.5, vis.destello + 0.7 + 0.3 * k);
          // empujón hacia atrás (los tiros llegan del jugador) y un alabeo al azar
          vis.sacCabeceo.golpe(0.1 * k);
          vis.sacEmpuje.golpe(0.025 * k);
          vis.sacAlabeo.golpe(this.azar.entre(-0.12, 0.12) * k);
          if (e.aturdido) vis.sacAlabeo.golpe((this.azar.sig() < 0.5 ? -1 : 1) * 0.1);
          break;
        }
        case 'ataque_golpe': {
          const vis = this.visuales.get(e.id);
          if (vis && !vis.muerte) vis.tGolpe = this.tiempo;
          break;
        }
        case 'muerte': {
          if (e.enemigo !== 'reptador') break;
          let vis = this.visuales.get(e.id);
          if (!vis) {
            // murió sin haberse dibujado vivo (pasos sin dibujar): el cadáver sale de donde esté
            const d = this.partida?.gestor.drones.find((x) => x.id === e.id && x.tipo === 'reptador');
            vis = this.crear(d ?? null, e.id, d ? d.pos : [e.pos[0], e.pos[1] - 0.225, e.pos[2]], d?.yaw ?? 0);
          }
          if (!vis.muerte) this.morir(vis);
          break;
        }
      }
    }
  }

  private morir(vis: Visual): void {
    vis.muerte = { t0: this.tiempo, lado: azar01(vis.semilla * 3.1) < 0.5 ? -1 : 1, chispas: 0 };
    vis.dron = null;
    vis.destello = 1.2;
    this.v.set(vis.raiz.x, vis.raiz.y + 0.3 * ESCALA, vis.raiz.z);
    this.efectos.chispas.rafaga(this.v, 26, 3.2, vis.raiz.y);
  }

  // ───────────────────────────── por fotograma ─────────────────────────────

  private marca = 0;

  /** Por fotograma, con la cámara ya colocada. `tiempo` en segundos de juego. */
  actualizar(cam: THREE.PerspectiveCamera, tiempo: number): void {
    const t0 = perfil.ahora();
    const dt = this.tAnterior === null ? 0 : limitar(tiempo - this.tAnterior, 0, 0.1);
    this.tAnterior = tiempo;
    this.tiempo = tiempo;
    if (!this.esqueleto || !this.datos || !this.completo) return;
    let t = perfil.ahora();
    this.entorno.fotograma(cam, tiempo);
    B_ENTORNO.sumar(t);
    this.procesar();
    this.sincronizar();
    const ef = this.efectos;
    ef.fotograma(tiempo, dt);
    const st = { desl: 0, err: 0, apoy: 0 };
    this.peor = '';
    this.hayPeor = false;
    let cercano: Visual | null = null, dCerca = 7;
    const ojoCol = this.datos.materiales.reptador.emisores.ojo;
    // En calidad baja: todos con el simplificado, sin sombras de contacto ni halos.
    const bajo = this.vista.calidad() === 'bajo';
    t = perfil.ahora();
    cam.updateMatrixWorld();
    this.frustum.setFromProjectionMatrix(this.mInv.multiplyMatrices(cam.projectionMatrix, cam.matrixWorldInverse));
    // En cuadro (con la posición de la simulación: la raíz de los que no se animan va atrasada) y
    // modelo completo para los CERCANOS más próximos a menos de DIST_LOD; el resto, el simplificado.
    this.cercanos.clear();
    this.candidatos.length = 0;
    for (const vis of this.visuales.values()) {
      const d = vis.dron;
      if (d) this.esfera.center.set(d.pos[0] + vis.aparte[0], d.pos[1] + 0.25 * ESCALA, d.pos[2] + vis.aparte[1]);
      else this.esfera.center.set(vis.raiz.x, vis.raiz.y + 0.25 * ESCALA, vis.raiz.z);
      vis.enCuadro = this.frustum.intersectsSphere(this.esfera);
      vis.dist = this.esfera.center.distanceTo(cam.position);
      vis.puesto = 1e9;
      if (vis.enCuadro) this.candidatos.push(vis);
    }
    // en cuadro, por distancia: su puesto marca el ritmo de la animación (`plan.ts`)
    this.candidatos.sort(porDistancia);
    const maxCerca = bajo && this.lod ? 0 : this.lod ? CERCANOS : CAPACIDAD;
    for (let k = 0, cerca = 0; k < this.candidatos.length; k++) {
      const vis = this.candidatos[k];
      // puesto entre todos los drones (de los tres tipos); los cadáveres, entre los de este tipo
      vis.puesto = vis.dron ? ef.puesto(vis.dron.id, cam, this.partida?.gestor.drones ?? [], tiempo) : k;
      if (cerca < maxCerca && (vis.dist < DIST_LOD || !this.lod)) { this.cercanos.add(vis); cerca++; }
    }
    B_LOD.sumar(t);
    let i = 0, iLod = 0, k = 0, animados = 0;
    const n = this.visuales.size;
    const cuadro = ++this.cuadro;
    const fTinte = dt > 0 ? 1 - Math.exp(-12 * dt) : 1;
    this.completo.empezar();
    this.lod?.empezar();
    for (const vis of this.visuales.values()) {
      // Animación (a su ritmo: ver `plan.ts`) y luz de la zona (por turnos).
      const paso = pasoAnimacion(vis.ritmo, dt, vis.enCuadro, vis.dist, vis.puesto);
      if (paso >= 0) {
        t = perfil.ahora();
        this.animar(vis, paso, cam, st);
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
      if (vis.muerte === null && this.v.copy(vis.ojoPos).distanceTo(cam.position) < dCerca) { dCerca = this.v.distanceTo(cam.position); cercano = vis; }
      // fuera de cuadro no se dibuja (se sigue animando, más despacio)
      if (i + iLod >= CAPACIDAD || !vis.enCuadro) continue;
      t = perfil.ahora();
      const tn = vis.tinte;
      if (this.cercanos.has(vis) || !this.lod) {
        this.completo.ponerPlano(vis.matrices, tn, vis.pose.ojo, vis.pose.testigo, 1, null, vis.destello);
        i++;
      } else {
        this.lod.ponerPlano(vis.matrices, tn, vis.pose.ojo, vis.pose.testigo, 1, null, vis.destello);
        iLod++;
      }
      B_INSTANCIAS.sumar(t);
      if (bajo) continue;
      t = perfil.ahora();
      // sombra de contacto (se encoge al hundirse el cadáver)
      const hund = vis.muerte ? limitar((tiempo - vis.muerte.t0 - MUERTE.caida - MUERTE.quieto) / MUERTE.hundir, 0, 1) : 0;
      ef.manchas.poner(vis.raiz.x, vis.raiz.y, vis.raiz.z, 0.36 * ESCALA * (1 - hund));
      // halo del ojo, solo si mira hacia la cámara
      this.v.copy(cam.position).sub(vis.ojoPos);
      const dist = this.v.length();
      const cara = vis.ojoDir.dot(this.v.divideScalar(Math.max(dist, 1e-4)));
      const f = THREE.MathUtils.smoothstep(cara, -0.15, 0.6) * vis.pose.ojo * this.factorHalo;
      ef.halos.poner(vis.ojoPos, ojoCol[0] * f, ojoCol[1] * f + 0.004 * f, ojoCol[2] * f, 0.035 * ESCALA);
      B_EFECTOS.sumar(t);
    }
    B_ANIMADOS.anadir(animados);
    this.enCuadro = i + iLod;
    this.cuentaLod.cerca = i;
    this.cuentaLod.lejos = iLod;
    t = perfil.ahora();
    this.completo.terminar();
    this.lod?.terminar();
    B_INSTANCIAS.sumar(t);
    t = perfil.ahora();
    ef.terminar();
    B_EFECTOS.sumar(t);
    // Resplandor rojo del ojo del dron más cercano (solo en calidad alta), en la luz compartida: si el
    // fogonazo la tiene en este fotograma, se queda sin ella (la escena nunca pasa de 3 luces).
    this.intensidadRoja = 0;
    if (cercano && this.vista.calidad() === 'alto') {
      // por delante del ojo: tiñe el suelo y las paredes sin quemar las patas del propio dron
      this.v.copy(cercano.ojoPos).addScaledVector(cercano.ojoDir, 0.35 * ESCALA);
      const kr = this.factorLuzRoja * cercano.pose.ojo;
      if (this.compartida.pedir('reptador', this.v, COLOR_OJO, kr, ALCANCE_OJO)) this.intensidadRoja = kr;
    }
    const ms = perfil.ahora() - t0;
    B_DRONES.anadir(ms);
    const llamadas = (i > 0 ? 1 : 0) + (iLod > 0 ? 1 : 0) + (!bajo && i + iLod > 0 ? 2 : 0) + (ef.chispas.cuantas > 0 ? 1 : 0);
    const u = this.ultimo;
    u.deslizamiento = st.desl; u.errorPies = st.err; u.apoyados = st.apoy; u.ms = ms;
    u.msMedia = u.msMedia ? u.msMedia * 0.9 + ms * 0.1 : ms; u.llamadas = llamadas;
  }

  /** Crea, actualiza y retira los visuales a partir de los drones de la simulación. */
  private sincronizar(): void {
    const marca = ++this.marca;
    for (const d of this.partida?.gestor.drones ?? []) {
      if (d.tipo !== 'reptador' || d.estado === 'inactivo') continue;
      let vis = this.visuales.get(d.id);
      if (!vis) {
        if (d.estado === 'morir') continue; // murió sin llegar a dibujarse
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
      if ((!vis.muerte && !visto) || (vis.muerte && this.tiempo - vis.muerte.t0 > DURACION_MUERTE)) {
        this.visuales.delete(id);
        this.angMuerte.delete(id);
      }
    }
    // Sin sitio: fuera los cadáveres más viejos.
    while (this.visuales.size > CAPACIDAD) {
      let viejo: Visual | null = null;
      for (const v of this.visuales.values()) if (v.muerte && (!viejo || v.muerte.t0 < viejo.muerte!.t0)) viejo = v;
      if (!viejo) break;
      this.visuales.delete(viejo.id);
      this.angMuerte.delete(viejo.id);
    }
  }

  private crear(d: Dron | null, id: number, pos: Vec3, yaw: number): Visual {
    const marcha = new Marcha({ neutros: this.neutros, escala: ESCALA, zancadaMax: this.zancadaMax, grupos: [[0, 3, 4], [1, 2, 5]] });
    const vis: Visual = {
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
      marcha,
      cabeza: { guinada: 0, cabeceo: 0 },
      sacAlabeo: Muelle.conFrecuencia(22, 0.35),
      sacCabeceo: Muelle.conFrecuencia(20, 0.4),
      sacEmpuje: Muelle.conFrecuencia(18, 0.5),
      destello: 0,
      tGolpe: -10,
      muerte: null,
      estado: d?.estado ?? 'morir',
      ang: this.patas.map(() => ({ guinada: 0, femur: 0, tibia: 0 })),
      tinte: new THREE.Color(1, 1, 1),
      pose: poseNeutra(),
      piesPrev: this.patas.map(() => new THREE.Vector3()),
      apoyadosPrev: this.patas.map(() => false),
      ojoPos: new THREE.Vector3(pos[0], pos[1] + 0.3, pos[2]),
      ojoDir: new THREE.Vector3(0, 0, -1),
      edad: 0,
      marca: this.marca,
      ritmo: nuevoRitmo(id),
      matrices: new Float32Array(PARTES * 16),
      tinteObj: new THREE.Color(1, 1, 1),
      enCuadro: false,
      dist: 0,
      puesto: 0,
    };
    marcha.colocar(vis.raiz);
    this.entorno.tinte(vis.raiz.x, vis.raiz.y, vis.raiz.z, vis.tinte);
    vis.tinteObj.copy(vis.tinte);
    this.visuales.set(id, vis);
    return vis;
  }

  private readonly posTmp: Vec3 = [0, 0, 0];
  private readonly angMuerte = new Map<number, AngulosPatas[]>();

  /** Pose, marcha, IK y matrices de un dron (en `this.mats`). */
  private animar(vis: Visual, dt: number, cam: THREE.Camera, st: { desl: number; err: number; apoy: number }): void {
    const esq = this.esqueleto!;
    const t = this.tiempo;
    const d = vis.dron;
    const pose = vis.pose;
    reiniciarPose(pose);
    vis.edad += dt;
    let mira = false;

    if (!vis.muerte && d) {
      // Raíz: la posición de la simulación, apartada de las paredes con el radio del dibujo.
      const p = this.posTmp;
      p[0] = d.pos[0]; p[1] = d.pos[1]; p[2] = d.pos[2];
      d.nav?.resolverCirculo(p, RADIO_VISUAL, d.pos[1]);
      vis.aparte[0] = suavizar(vis.aparte[0], p[0] - d.pos[0], dt, 10);
      vis.aparte[1] = suavizar(vis.aparte[1], p[2] - d.pos[2], dt, 10);
      const x = d.pos[0] + vis.aparte[0], z = d.pos[2] + vis.aparte[1];
      const r = vis.raiz;
      if (vis.hayPrev && dt > 0) {
        const vx = (x - vis.posPrev[0]) / dt, vz = (z - vis.posPrev[1]) / dt;
        if (Math.hypot(vx, vz) > 20) {
          // teletransporte: nada de zancadas de varios metros
          r.x = x; r.z = z; r.y = d.pos[1];
          vis.marcha.colocar(r);
        } else {
          vis.vel[0] = suavizar(vis.vel[0], vx, dt, 30);
          vis.vel[1] = suavizar(vis.vel[1], vz, dt, 30);
        }
      }
      vis.posPrev[0] = x; vis.posPrev[1] = z; vis.hayPrev = true;
      r.x = x; r.y = d.pos[1]; r.z = z;
      // Gira hacia donde mira la simulación, sin saltos.
      // (con la velocidad de giro limitada: los pies tienen que poder seguirle)
      r.yaw += limitar(envolver(d.yaw - r.yaw) * (dt > 0 ? 1 - Math.exp(-14 * dt) : 1), -7 * dt, 7 * dt);
      const v = Math.hypot(vis.vel[0], vis.vel[1]);
      if (dt > 0) {
        vis.giro = suavizar(vis.giro, envolver(r.yaw - vis.yawPrev) / dt, dt, 12);
        vis.acel = suavizar(vis.acel, (v - vis.velEscalar) / dt, dt, 10);
      }
      vis.yawPrev = r.yaw;
      vis.velEscalar = v;
      vis.marcha.paso(dt, r, vis.vel, d.pos[1]);
      if (d.estado !== vis.estado) vis.estado = d.estado;

      // Estado.
      pose.ojo = brilloOjo(t, vis.semilla);
      pose.testigo = testigo(t, vis.semilla, d.estado === 'aturdido');
      switch (d.estado) {
        case 'aparecer': {
          const k = d.t / d.datos.tiempoAparicion;
          if (k < 1) poseAparicion(k, t, vis.semilla, pose);
          else poseReposo(t, vis.semilla, pose);
          break;
        }
        case 'aturdido':
          poseAturdido(t, vis.semilla, pose);
          break;
        case 'atacar':
          poseCarga(d.carga, t, pose);
          mira = true;
          break;
        default:
          mira = true;
          // brazos con un temblor de servos
          pose.brazoI.elevacion = (6 + 3 * ruido(t * 3, vis.semilla)) * GRAD;
          pose.brazoD.elevacion = (6 + 3 * ruido(t * 3, vis.semilla + 9)) * GRAD;
      }
      if (t - vis.tGolpe < DURACION_GOLPE) poseGolpe(t - vis.tGolpe, pose);
      // Marcha: agazapado al correr, sube y baja con cada trípode, se ladea en las curvas.
      const run = limitar(v / 4, 0, 1);
      pose.cuerpo.y -= AGAZAPE * run;
      const m = vis.marcha;
      if (m.grupoEnVuelo >= 0) {
        const hump = Math.sin(Math.PI * m.progreso);
        // (a toda velocidad la cadencia pasa de 10 Hz: el vaivén se reduce para no temblar)
        pose.cuerpo.y += (0.005 - 0.002 * run) * hump;
        pose.cuerpo.alabeo += (m.grupoEnVuelo === 0 ? 1 : -1) * (2 - 1.2 * run) * GRAD * hump;
      }
      pose.cuerpo.alabeo += limitar(-vis.giro * v * 0.025, -0.14, 0.14);
      pose.cuerpo.cabeceo += limitar(-vis.acel * 0.004, -0.1, 0.1);
    } else if (vis.muerte) {
      const tm = t - vis.muerte.t0;
      poseMuerte(tm, vis.semilla, vis.muerte.lado, pose);
      // chispazos cada vez más espaciados mientras se apaga
      if (tm < 1.8 && this.azar.sig() < dt * 9 * (1 - tm / 1.8)) {
        this.v.set(this.azar.entre(-0.12, 0.12), this.azar.entre(0.05, 0.2), this.azar.entre(-0.15, 0.2));
        this.v.applyAxisAngle(Y, vis.raiz.yaw).multiplyScalar(ESCALA);
        this.v.x += vis.raiz.x; this.v.y += vis.raiz.y + 0.06; this.v.z += vis.raiz.z;
        this.efectos.chispas.rafaga(this.v, 4 + Math.floor(this.azar.sig() * 5), 2, vis.raiz.y);
        vis.destello = Math.max(vis.destello, 0.25);
      }
    }
    // Sacudida por daño.
    pose.cuerpo.alabeo += vis.sacAlabeo.paso(dt);
    pose.cuerpo.cabeceo += vis.sacCabeceo.paso(dt);
    pose.cuerpo.z += vis.sacEmpuje.paso(dt);

    // Matrices de raíz y cuerpo.
    esq.raiz(vis.raiz.x, vis.raiz.y, vis.raiz.z, vis.raiz.yaw, ESCALA, this.mRaiz);
    esq.cuerpo(this.mRaiz, pose, this.mCuerpo);
    this.mInv.copy(this.mCuerpo).invert();

    // Cabeza: sigue a la cámara (persiguiendo o atacando) o hace lo que diga la pose.
    const objetivo = pose.cabeza;
    if (mira) {
      const piv = esq.partes[esq.indice.get('cabeza')!].pivote;
      this.v.copy(cam.position).applyMatrix4(this.mInv).sub(piv);
      const gu = Math.atan2(-this.v.x, -this.v.z);
      const ca = Math.atan2(this.v.y, Math.hypot(this.v.x, this.v.z));
      objetivo.guinada = limitar(gu, -55 * GRAD, 55 * GRAD) + objetivo.guinada * 0.2;
      objetivo.cabeceo = limitar(ca, -25 * GRAD, 20 * GRAD) + objetivo.cabeceo;
    }
    const tasa = vis.muerte ? 20 : d?.estado === 'aturdido' ? 25 : 9;
    vis.cabeza.guinada = suavizar(vis.cabeza.guinada, limitar(objetivo.guinada, -55 * GRAD, 55 * GRAD), dt, tasa);
    vis.cabeza.cabeceo = suavizar(vis.cabeza.cabeceo, limitar(objetivo.cabeceo, -25 * GRAD, 20 * GRAD), dt, tasa);
    pose.cabeza.guinada = vis.cabeza.guinada;
    pose.cabeza.cabeceo = vis.cabeza.cabeceo;
    pose.brazoI.elevacion = limitar(pose.brazoI.elevacion, -40 * GRAD, 70 * GRAD);
    pose.brazoD.elevacion = limitar(pose.brazoD.elevacion, -40 * GRAD, 70 * GRAD);
    pose.brazoI.abertura = limitar(pose.brazoI.abertura, -15 * GRAD, 25 * GRAD);
    pose.brazoD.abertura = limitar(pose.brazoD.abertura, -15 * GRAD, 25 * GRAD);

    // Patas: IK hacia los pies de la marcha, o encogidas al morir.
    const e = limitar(pose.encogido, 0, 1);
    const tIk = perfil.ahora();
    if (!vis.muerte) {
      const a = this.angIk;
      for (let i = 0; i < this.patas.length; i++) {
        const pp = vis.marcha.pies[i].pos;
        this.pie.set(pp[0], pp[1], pp[2]).applyMatrix4(this.mInv);
        this.obj[0] = this.pie.x; this.obj[1] = this.pie.y; this.obj[2] = this.pie.z;
        resolverPata(this.patas[i], this.obj, 0, a);
        // si el pie apoyado se está quedando sin alcance (pose, giro brusco), que dé un paso
        if (vis.marcha.pies[i].apoyado && e < 0.01 && (!a.alcanzado || !holgado(this.patas[i], a, 4 * GRAD))) vis.marcha.pedirPaso(i);
        const g = vis.ang[i];
        g.guinada = a.guinada * (1 - e);
        g.femur = a.femur + (PATA_ENCOGIDA.femur - a.femur) * e;
        g.tibia = a.tibia + (PATA_ENCOGIDA.tibia - a.tibia) * e;
      }
    } else {
      let base = this.angMuerte.get(vis.id);
      if (!base) { base = vis.ang.map((a) => ({ ...a })); this.angMuerte.set(vis.id, base); }
      for (let i = 0; i < this.patas.length; i++) {
        const b = base[i], g = vis.ang[i];
        const temblor = vis.semilla + i;
        g.guinada = b.guinada * (1 - e) + (azar01(temblor) - 0.5) * 0.2 * e;
        g.femur = b.femur + (PATA_ENCOGIDA.femur - b.femur) * e;
        g.tibia = b.tibia + (PATA_ENCOGIDA.tibia - b.tibia) * e;
      }
    }
    B_IK.sumar(tIk);
    const tM = perfil.ahora();
    esq.componerPose(this.mCuerpo, pose, vis.ang, this.mats);
    for (let j = 0; j < PARTES; j++) vis.matrices.set(this.mats[j].elements, j * 16);
    B_MATRICES.sumar(tM);

    // Comprobación de los pies (para `window.lab`): un pie apoyado no debe moverse.
    for (let i = 0; i < this.patas.length; i++) {
      esq.pie(i, this.mats, this.pie);
      const apoyado = !vis.muerte && vis.marcha.pies[i].apoyado && e < 0.01;
      if (apoyado) {
        st.apoy++;
        const pp = vis.marcha.pies[i].pos;
        const err = Math.hypot(this.pie.x - pp[0], this.pie.y - pp[1], this.pie.z - pp[2]);
        // (el texto del peor pie se compone solo cuando se pide, en `estado`)
        if (err > st.err) { st.err = err; const q = this.peorDatos; q.id = vis.id; q.estado = vis.estado; q.pata = i; q.v = vis.velEscalar; q.giro = vis.giro; q.golpe = this.tiempo - vis.tGolpe; this.hayPeor = true; }
        if (vis.apoyadosPrev[i]) st.desl = Math.max(st.desl, this.pie.distanceTo(vis.piesPrev[i]));
      }
      vis.piesPrev[i].copy(this.pie);
      vis.apoyadosPrev[i] = apoyado;
    }
    esq.ojoMundo(this.mats, vis.ojoPos, vis.ojoDir);
  }
  private readonly angIk: AngulosPata = { guinada: 0, femur: 0, tibia: 0, alcanzado: true };

  // ───────────────────────────── lab ─────────────────────────────

  /**
   * Ajuste fino para comparar capturas: `especular`, `difuso`, `especularDirecto`, `saturacion`,
   * `oclusion`, `emisivo`, `luzRoja`, `halo`. Devuelve el valor.
   */
  ajuste(nombre: string, valor?: number): number | null {
    const u = this.uniformes;
    const tabla: Record<string, [() => number, (v: number) => void]> = {
      especular: [() => u.uEspecular.value, (v) => { u.uEspecular.value = v; }],
      difuso: [() => u.uDifuso.value, (v) => { u.uDifuso.value = v; }],
      especularDirecto: [() => u.uEspecularDirecto.value, (v) => { u.uEspecularDirecto.value = v; }],
      saturacion: [() => u.uSaturacion.value, (v) => { u.uSaturacion.value = v; }],
      oclusion: [() => u.uOclusion.value, (v) => { u.uOclusion.value = v; }],
      emisivo: [() => u.uEmisivo.value, (v) => { u.uEmisivo.value = v; }],
      luzRoja: [() => this.factorLuzRoja, (v) => { this.factorLuzRoja = v; }],
      halo: [() => this.factorHalo, (v) => { this.factorHalo = v; }],
    };
    const e = tabla[nombre];
    if (!e) return null;
    if (valor !== undefined) e[1](valor);
    return e[0]();
  }
  private factorLuzRoja = 0.3;
  /** Descripción del pie peor colocado del último fotograma (para depurar). */
  private peor = '';
  private readonly peorDatos = { id: 0, estado: '', pata: 0, v: 0, giro: 0, golpe: 0 };
  private hayPeor = false;

  private factorHalo = 0.85;

  estado(): EstadoReptadores {
    const drones: EstadoReptadores['drones'] = [];
    let cad = 0;
    for (const v of this.visuales.values()) {
      if (v.muerte) cad++;
      drones.push({
        id: v.id,
        estado: v.muerte ? 'muerto' : v.estado,
        pos: [v.raiz.x, v.raiz.y, v.raiz.z],
        yaw: v.raiz.yaw,
        ojo: v.pose.ojo,
        muerto: !!v.muerte,
        tMuerte: v.muerte ? this.tiempo - v.muerte.t0 : 0,
        ojoPos: [v.ojoPos.x, v.ojoPos.y, v.ojoPos.z],
        tinte: [v.tinte.r, v.tinte.g, v.tinte.b],
      });
    }
    const u = this.ultimo;
    return {
      cargado: this.cargado,
      error: this.error,
      dibujados: Math.min(CAPACIDAD, this.visuales.size),
      enCuadro: this.enCuadro,
      cadaveres: cad,
      partes: this.esqueleto?.partes.length ?? 0,
      llamadas: u.llamadas,
      deslizamiento: u.deslizamiento,
      errorPies: u.errorPies,
      peorPie: this.hayPeor
        ? `${this.peorDatos.id}:${this.peorDatos.estado}:pata${this.peorDatos.pata}:v=${this.peorDatos.v.toFixed(1)}:giro=${this.peorDatos.giro.toFixed(1)}:golpe=${this.peorDatos.golpe.toFixed(2)}`
        : this.peor,
      apoyados: u.apoyados,
      ms: u.ms,
      msMedia: u.msMedia,
      luzRoja: { activa: this.vista.calidad() === 'alto' && this.compartida.disponible, intensidad: this.intensidadRoja },
      lod: {
        listo: !!this.lod, cerca: this.cuentaLod.cerca, lejos: this.cuentaLod.lejos,
        triangulosCompleto: this.triangulos, triangulosSimple: this.lod?.triangulos ?? 0, llamadasSimple: this.cuentaLod.lejos > 0 ? 1 : 0,
      },
      triangulosDibujados: this.cuentaLod.cerca * this.triangulos + this.cuentaLod.lejos * (this.lod?.triangulos ?? 0),
      reflejos: this.entorno.reflejos,
      bytes: this.bytes,
      triangulos: this.triangulos,
      drones,
      carga: { ...this.carga },
    };
  }
}

const Y = new THREE.Vector3(0, 1, 0);

function reiniciarPose(p: PoseReptador): void {
  const c = p.cuerpo;
  c.x = c.y = c.z = c.cabeceo = c.alabeo = c.guinada = 0;
  p.cabeza.guinada = p.cabeza.cabeceo = 0;
  p.brazoI.elevacion = p.brazoI.abertura = 0;
  p.brazoD.elevacion = p.brazoD.abertura = 0;
  p.encogido = 0;
  p.ojo = 1;
  p.testigo = 1;
}
