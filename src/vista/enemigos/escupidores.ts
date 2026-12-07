// Escupidores con su modelo real (KS-12): todas las partes en una malla instanciada (`fundido.ts`),
// marcha a cuatro patas con la cinemática inversa del reptador (pies clavados en el suelo), torreta que
// sigue al jugador en guiñada y cañón que cabecea hacia él, depósito que pulsa al cargar el disparo,
// retroceso del cañón y líquido que baja al disparar y se rellena durante la recarga. Los proyectiles se
// dibujan saliendo de la boca real (`ajustarProyectil`). Se dibuja a escala 1,25.
import * as THREE from 'three';
import type { DatosNivel, Vec3 } from '../../nivel/tipos';
import type { EventoPartida } from '../../sim/partida';
import type { Vista } from '../vista';
import { limitar, suavizar, envolver } from '../arma/muelle';
import { brilloOjo, ojoMuerte, testigo, azar01, ruido } from './animacion';
import { VistaDronesBase, type ConfigTipo, type EstadoTipo, type MedidasPies, type VisualBase } from './base';
import type { DatosEscupidor } from './datos';
import type { EfectosDrones } from './efectos';
import type { AngulosPatas } from './esqueleto';
import { excursionMaxima, holgado, prepararPatas, resolverPata, type AngulosPata, type Pata, type V3 } from './ik';
import type { Jerarquia } from './jerarquia';
import { LOD_POR_DEFECTO } from './lod';
import { Marcha } from './marcha';
import { pulsoDeposito, retroceso, suave } from './ritmos';

export const ESCALA_ESCUPIDOR = 1.25;
export const CAPACIDAD_ESCUPIDORES = 6;
const GRAD = Math.PI / 180;
/** El neutro de cada pie, algo más abierto que el reposo. */
const ABRIR_PIES = 0.09;
/** Bajada del cuerpo al plantarse para disparar y al andar (m del modelo). Los zancos no dejan más:
 * con el cuerpo 6 cm más abajo o más arriba los pies ya no alcanzan su apoyo. */
const PLANTA = 0.032;
const AGACHE = 0.015;
/** Tras disparar: lo que baja el líquido del depósito y lo que tarda en rellenarse entero, s. */
const GASTO = 0.5;
const RELLENO = 1.6;
/** Segundos en que la posición dibujada del proyectil converge de la boca a la de la simulación. */
const CONVERGE = 0.3;
const MUERTE = { caida: 0.6, quieto: 3.5, hundir: 0.6 };

const ORDEN = [
  'cuerpo', 'torreta', 'canon', 'deposito', 'deposito_liquido', 'testigo',
  ...[0, 1, 2, 3].flatMap((i) => [`pata${i}_coxa`, `pata${i}_femur`, `pata${i}_tibia`]),
];

const CONFIG: ConfigTipo = {
  tipo: 'escupidor',
  nombre: 'escupidores',
  capacidad: CAPACIDAD_ESCUPIDORES,
  escala: ESCALA_ESCUPIDOR,
  alturaLuz: 0.55,
  radioVisual: 0.42,
  radioMancha: 0.45,
  radioEsfera: 0.75,
  alturaEsfera: 0.5,
  cercanos: 2,
  distLod: 6,
  orden: ORDEN,
  canales: { testigo: 1, deposito_liquido: 2 },
  lod: LOD_POR_DEFECTO,
  duracionMuerte: MUERTE.caida + MUERTE.quieto + MUERTE.hundir,
};

interface VisualEscupidor extends VisualBase {
  marcha: Marcha;
  ang: AngulosPatas[];
  torreta: { guinada: number; cabeceo: number };
  tDisparo: number;
  /** Líquido del depósito (1 = lleno). */
  nivel: number;
  boca: THREE.Vector3;
  bocaDir: THREE.Vector3;
  /** Patas al morir (ángulos de partida). */
  angMuerte: AngulosPatas[] | null;
}

export interface EstadoEscupidores extends EstadoTipo {
  /** Zancada máxima de la marcha (m). */
  zancadaMax: number;
  drones: { id: number; estado: string; pos: Vec3; yaw: number; ojo: number; deposito: number; nivel: number; retroceso: number; torreta: number; canon: number; boca: Vec3; muerto: boolean }[];
  /** Último proyectil dibujado: distancia entre su primer punto dibujado y la boca del cañón (m). */
  proyectil: { id: number; distBoca: number; distSim: number } | null;
  disparos: number;
}

export class VistaEscupidores extends VistaDronesBase<VisualEscupidor, DatosEscupidor> {
  private patas: Pata[] = [];
  private neutros: [number, number][] = [];
  private zancadaMax = 0.2;
  private pivTorreta = new THREE.Vector3();
  private pivCanon = new THREE.Vector3();
  private retro = { dist: 0.028, ida: 0.05, vuelta: 0.3 };
  private vaciado = { lleno: 1, vacio: 0.08 };
  private readonly proyectiles = new Map<number, { off: THREE.Vector3; t0: number; dibujado: boolean; vis: VisualEscupidor }>();
  private ultimoProyectil: EstadoEscupidores['proyectil'] = null;
  private disparos = 0;
  private readonly mCuerpo = new THREE.Matrix4();
  private readonly e = new THREE.Euler(0, 0, 0, 'YXZ');
  private readonly pie = new THREE.Vector3();
  private readonly obj: V3 = [0, 0, 0];
  private readonly w = new THREE.Vector3();

  constructor(vista: Vista, nivel: DatosNivel, efectos: EfectosDrones) {
    super(vista, nivel, efectos, CONFIG);
  }

  protected alCargar(datos: DatosEscupidor, jer: Jerarquia): void {
    this.patas = prepararPatas(datos);
    this.ix = {
      torreta: jer.i('torreta'), canon: jer.i('canon'), deposito: jer.i('deposito'), liquido: jer.i('deposito_liquido'),
      coxas: this.patas.map((pt) => ORDEN.indexOf(`pata${pt.indice}_coxa`)),
      pies: this.patas.map((pt) => `pata${pt.indice}_pie`),
    };
    const yCuerpo = datos.partes.cuerpo.pivote[1] - PLANTA;
    let sMin = Infinity;
    this.neutros = this.patas.map((pt, i) => {
      const rp = datos.patas[i].pie_reposo;
      const r = Math.hypot(rp[0] - pt.coxa[0], rp[2] - pt.coxa[2]) + ABRIR_PIES;
      const x = pt.coxa[0] + pt.dir[0] * r, z = pt.coxa[2] + pt.dir[2] * r;
      sMin = Math.min(sMin, excursionMaxima(pt, [x, -yCuerpo, z], [0, 0, -1], 4 * GRAD));
      return [x, z];
    });
    this.zancadaMax = 2 * sMin * 0.75 * ESCALA_ESCUPIDOR;
    this.pivTorreta.set(...datos.partes.torreta.pivote);
    this.pivCanon.set(...datos.partes.canon.pivote);
    const r = datos.partes.canon.retroceso;
    if (r) this.retro = { dist: r.distancia, ida: r.ida_s, vuelta: r.vuelta_s };
    const v = datos.partes.deposito_liquido.escala_vaciado;
    if (v) this.vaciado = { lleno: v.lleno, vacio: v.vacio };
  }

  protected nuevoVisual(base: VisualBase): VisualEscupidor {
    const marcha = new Marcha({
      neutros: this.neutros, escala: ESCALA_ESCUPIDOR, zancadaMax: this.zancadaMax, grupos: [[0, 3], [1, 2]],
      // zancos largos: pasos más largos y algo más lentos que los del reptador
      ritmo: { base: 0.08, porVel: 0.08, vueloMin: 0.06, vueloMax: 0.26, altoMin: 0.04, altoMax: 0.08 },
    });
    const vis: VisualEscupidor = {
      ...base,
      marcha,
      ang: this.patas.map(() => ({ guinada: 0, femur: 0, tibia: 0 })),
      torreta: { guinada: 0, cabeceo: 0 },
      tDisparo: -10,
      nivel: 1,
      boca: new THREE.Vector3(base.raiz.x, base.raiz.y + 0.875, base.raiz.z),
      bocaDir: new THREE.Vector3(0, 0, -1),
      angMuerte: null,
    };
    marcha.colocar(vis.raiz);
    return vis;
  }

  protected override evento(e: EventoPartida): void {
    if (e.tipo !== 'proyectil_disparo') return;
    const vis = this.visuales.get(e.origen);
    if (!vis || vis.muerte) return;
    vis.tDisparo = this.tiempo;
    vis.nivel = Math.max(0, vis.nivel - GASTO);
    vis.sacEmpuje.golpe(0.03);
    vis.sacCabeceo.golpe(0.05);
    this.disparos++;
    // el proyectil se dibuja desde la boca y converge a su posición real en CONVERGE s (desde que se dibuja)
    this.proyectiles.set(e.id, { off: new THREE.Vector3(), t0: this.tiempo, dibujado: false, vis });
    if (this.proyectiles.size > 32) this.proyectiles.delete(this.proyectiles.keys().next().value!);
    // fogonazo de sellante en la boca
    this.efectos.chispas.rafaga(vis.boca, 6, 1.6, vis.raiz.y);
  }

  /**
   * Posición dibujada del proyectil `id` (sim en `pos`, en `out`): sale de la boca real del cañón y
   * converge a la de la simulación (donde choca) en unas décimas. Devuelve false si no es de un escupidor.
   */
  ajustarProyectil(id: number, pos: Vec3, out: Vec3): boolean {
    const p = this.proyectiles.get(id);
    if (!p) return false;
    if (!p.dibujado) {
      // primer dibujo: sale justo de la boca, aunque la simulación ya lo haya movido algo
      p.t0 = this.tiempo;
      p.off.set(p.vis.boca.x - pos[0], p.vis.boca.y - pos[1], p.vis.boca.z - pos[2]);
    }
    const k = 1 - suave((this.tiempo - p.t0) / CONVERGE);
    out[0] = pos[0] + p.off.x * k;
    out[1] = pos[1] + p.off.y * k;
    out[2] = pos[2] + p.off.z * k;
    if (!p.dibujado) {
      p.dibujado = true;
      const b = p.vis.boca;
      const distBoca = Math.hypot(out[0] - b.x, out[1] - b.y, out[2] - b.z);
      this.ultimoProyectil = { id, distBoca, distSim: Math.hypot(p.off.x, p.off.y, p.off.z) };
    }
    if (k <= 0) this.proyectiles.delete(id);
    return true;
  }

  override limpiar(): void {
    super.limpiar();
    this.proyectiles.clear();
  }

  protected override alMorir(vis: VisualEscupidor): void {
    this.chispasLocal(vis, 0, 0.62, 0.05, 22, 3);
  }

  protected override sombra(vis: VisualEscupidor): number {
    if (!vis.muerte) return 1;
    const th = this.tiempo - vis.muerte.t0 - MUERTE.caida - MUERTE.quieto;
    return 1 - limitar(th / MUERTE.hundir, 0, 1);
  }

  protected override halosExtra(vis: VisualEscupidor): void {
    // farol ámbar del depósito: se ve por encima de todo, también de espaldas
    this.puntoDron(vis, 'deposito_luz', this.w);
    const f = 0.05 * vis.emis.extra;
    this.efectos.halos.poner(this.w, 0.9 * f, 0.22 * f, 0.01 * f, 0.07 * ESCALA_ESCUPIDOR);
  }

  protected animar(vis: VisualEscupidor, dt: number, cam: THREE.Camera, st: MedidasPies): void {
    const jer = this.jer!;
    const t = this.tiempo;
    const d = vis.dron;
    jer.reiniciar();
    vis.edad += dt;
    const c = this.c0;
    c.x = c.y = c.z = c.cabeceo = c.alabeo = c.guinada = 0;
    let ojo = brilloOjo(t, vis.semilla);
    let test = testigo(t, vis.semilla, d?.estado === 'aturdido');
    let extra = 1.1 + 0.08 * Math.sin(t * 1.7 + vis.semilla);
    let escDeposito = 1;
    let apuntar = false;
    let canonMuerto = 0;
    let caida = 0;
    // líquido: se rellena durante la recarga
    vis.nivel = Math.min(1, vis.nivel + (dt * GASTO) / RELLENO);

    if (!vis.muerte && d) {
      this.moverRaiz(vis, d, dt, vis.marcha, 3);
      switch (d.estado) {
        case 'aparecer': {
          const k = suave(d.t / d.datos.tiempoAparicion);
          c.y -= PLANTA * (1 - k);
          c.alabeo += 3 * GRAD * Math.sin(t * 23) * (1 - k);
          ojo = k > 0.3 && (k > 0.75 || azar01(Math.floor(t * 30) + vis.semilla) > 0.5) ? 0.6 + 1.2 * k : 0.05;
          extra *= 0.3 + 0.7 * k;
          break;
        }
        case 'aturdido':
          c.alabeo += 4 * GRAD * Math.sin(t * 29 + vis.semilla);
          c.cabeceo += 3 * GRAD * Math.sin(t * 21);
          c.y -= 0.015;
          ojo = azar01(Math.floor(t * 24) + vis.semilla) < 0.35 ? 0.15 : 1.4;
          break;
        case 'atacar': {
          // se planta: baja el cuerpo, el depósito pulsa cada vez más rápido y el ojo se enciende
          const k = suave(d.carga / 0.35);
          const pulso = pulsoDeposito(d.carga, t);
          c.y -= (PLANTA - AGACHE) * k;
          c.cabeceo -= 2 * GRAD * k;
          extra = 1.2 + 2.6 * pulso + 0.8 * d.carga;
          escDeposito = 1 + 0.04 * pulso;
          ojo = 2 + 3 * d.carga;
          apuntar = true;
          break;
        }
        default:
          apuntar = true;
      }
      // tras el disparo el depósito destella y se apaga un poco mientras se rellena
      const tr = t - vis.tDisparo;
      if (tr >= 0 && tr < 0.25) extra = Math.max(extra, 4.5 * (1 - tr / 0.25));
      // Marcha: sube y baja con cada par de patas y se ladea en las curvas.
      const v = vis.velEscalar;
      const m = vis.marcha;
      c.y -= AGACHE;
      if (m.grupoEnVuelo >= 0) {
        const hump = Math.sin(Math.PI * m.progreso);
        c.y += 0.008 * hump;
        c.alabeo += (m.grupoEnVuelo === 0 ? 1 : -1) * 1.5 * GRAD * hump;
      }
      c.alabeo += limitar(-vis.giro * v * 0.02, -0.1, 0.1);
      c.cabeceo += limitar(-vis.acel * 0.006, -0.08, 0.08);
    } else if (vis.muerte) {
      const tm = t - vis.muerte.t0;
      const k = limitar(tm / MUERTE.caida, 0, 1);
      // las patas ceden: el cuerpo cae a plomo con un rebote y queda ladeado
      caida = k < 0.8 ? (k / 0.8) ** 2 : 1 - 0.08 * Math.sin(((k - 0.8) / 0.2) * Math.PI);
      c.y -= 0.36 * caida;
      c.alabeo += vis.muerte.lado * (10 + 6 * azar01(vis.semilla)) * GRAD * caida;
      c.cabeceo += -7 * GRAD * caida;
      const th = tm - MUERTE.caida - MUERTE.quieto;
      if (th > 0) c.y -= 0.45 * suave(th / MUERTE.hundir);
      ojo = ojoMuerte(tm, vis.semilla);
      test = tm < 0.3 ? 2 : 0;
      // el depósito parpadea y se apaga
      extra = tm < 1.4 ? (azar01(Math.floor(tm * 20) + vis.semilla) < 0.7 - tm * 0.4 ? 1.4 * (1 - tm / 1.4) : 0.05) : 0;
      canonMuerto = suave(tm / 0.8);
      if (tm < 1.8 && this.azar.sig() < dt * 8 * (1 - tm / 1.8)) {
        this.chispasLocal(vis, this.azar.entre(-0.1, 0.1), this.azar.entre(0.45, 0.75) - 0.36 * caida, this.azar.entre(-0.1, 0.2), 4 + Math.floor(this.azar.sig() * 4), 2);
        vis.destello = Math.max(vis.destello, 0.25);
      }
    }
    c.alabeo += vis.sacAlabeo.paso(dt);
    c.cabeceo += vis.sacCabeceo.paso(dt);
    c.z += vis.sacEmpuje.paso(dt);

    // Raíz y cuerpo.
    const r = vis.raiz;
    jer.raiz(r.x, r.y, r.z, r.yaw, ESCALA_ESCUPIDOR, this.mRaiz);
    this.e.set(c.cabeceo, c.guinada, c.alabeo, 'YXZ');
    jer.rot[0].setFromEuler(this.e);
    jer.desp[0].set(c.x, c.y, c.z);
    const p0 = jer.partes[0].pivote;
    this.mCuerpo.compose(this.v.copy(p0).add(jer.desp[0]), jer.rot[0], this.w.set(1, 1, 1)).premultiply(this.mRaiz);
    this.mInv.copy(this.mCuerpo).invert();

    // Torreta y cañón: hacia el blanco de la simulación (1,2 m sobre los pies del jugador ≈ ojos − 0,45).
    let gu = vis.torreta.guinada * 0.98, ca = 0;
    if (apuntar) {
      this.v.set(cam.position.x, cam.position.y - 0.45, cam.position.z).applyMatrix4(this.mInv).sub(this.pivTorreta);
      gu = Math.atan2(-this.v.x, -this.v.z);
      const h = Math.hypot(this.v.x, this.v.z);
      ca = Math.atan2(this.v.y - this.pivCanon.y, Math.max(0.05, h - 0.1));
    } else if (!vis.muerte) {
      gu = 25 * GRAD * ruido(t * 0.4, vis.semilla);
      ca = 4 * GRAD * ruido(t * 0.6, vis.semilla + 3);
    }
    gu = limitar(gu, -90 * GRAD, 90 * GRAD);
    const caMin = Math.abs(vis.torreta.guinada) > 35 * GRAD ? -5 * GRAD : -20 * GRAD;
    ca = limitar(ca, caMin, 35 * GRAD);
    if (vis.muerte) { gu = vis.torreta.guinada; ca = -18 * GRAD * canonMuerto + vis.torreta.cabeceo * (1 - canonMuerto); }
    // servos: siguen con retardo y velocidad limitada (3 rad/s de guiñada)
    const ng = suavizar(vis.torreta.guinada, gu, dt, 7);
    vis.torreta.guinada += limitar(envolver(ng - vis.torreta.guinada), -3 * dt, 3 * dt);
    vis.torreta.cabeceo = suavizar(vis.torreta.cabeceo, ca, dt, 9);
    const ix = this.ix!;
    jer.rot[ix.torreta].setFromAxisAngle(Y, vis.torreta.guinada);
    const ic = ix.canon;
    jer.rot[ic].setFromAxisAngle(X, vis.torreta.cabeceo);
    // retroceso a lo largo del eje +z propio del cañón
    const re = retroceso(t - vis.tDisparo, this.retro.ida, this.retro.vuelta);
    jer.desp[ic].set(0, 0, this.retro.dist * re).applyQuaternion(jer.rot[ic]);
    jer.esc[ix.deposito].setScalar(escDeposito);
    const ny = this.vaciado.vacio + (this.vaciado.lleno - this.vaciado.vacio) * vis.nivel;
    jer.esc[ix.liquido].set(1, ny, 1);
    extra *= 0.55 + 0.45 * vis.nivel;

    // Patas: IK hacia los pies de la marcha; al morir, los pies resbalan hacia fuera.
    for (let i = 0; i < this.patas.length; i++) {
      const pt = this.patas[i];
      const pp = vis.marcha.pies[i].pos;
      if (vis.muerte) {
        const n = this.neutros[i];
        const abre = 1 + 0.75 * caida;
        // pie en el suelo (espacio del modelo) llevado al espacio del cuerpo con la pose
        this.pie.set(n[0] * abre, 0, n[1] * abre).applyMatrix4(this.mRaiz).applyMatrix4(this.mInv);
      } else {
        this.pie.set(pp[0], pp[1], pp[2]).applyMatrix4(this.mInv);
      }
      this.obj[0] = this.pie.x; this.obj[1] = this.pie.y; this.obj[2] = this.pie.z;
      const a = resolverPata(pt, this.obj, 0, this.angIk);
      if (!vis.muerte && vis.marcha.pies[i].apoyado && (!a.alcanzado || !holgado(pt, a, 4 * GRAD))) vis.marcha.pedirPaso(i);
      const g = vis.ang[i];
      g.guinada = a.guinada; g.femur = a.femur; g.tibia = a.tibia;
      const base = ix.coxas[i];
      jer.rot[base].setFromAxisAngle(Y, g.guinada);
      jer.rot[base + 1].setFromAxisAngle(this.w.set(pt.eje[0], pt.eje[1], pt.eje[2]), g.femur);
      jer.rot[base + 2].setFromAxisAngle(this.w, g.tibia);
    }
    jer.componer(this.mRaiz, this.mats);

    // Pies apoyados: no deben moverse.
    for (let i = 0; i < this.patas.length; i++) {
      jer.punto(ix.pies[i], this.mats, this.pie);
      const ap = !vis.muerte && vis.marcha.pies[i].apoyado;
      this.medirPie(vis, i, this.pie, ap ? vis.marcha.pies[i].pos : null, st);
    }
    jer.punto('ojo', this.mats, vis.ojoPos);
    vis.ojoDir.set(0, 0, -1).transformDirection(this.mats[ix.torreta]);
    jer.punto('boca', this.mats, vis.boca);
    vis.bocaDir.set(0, 0, -1).transformDirection(this.mats[ic]);
    vis.emis.ojo = ojo;
    vis.emis.testigo = test;
    vis.emis.extra = extra;
  }
  private readonly c0 = { x: 0, y: 0, z: 0, cabeceo: 0, alabeo: 0, guinada: 0 };
  private readonly angIk: AngulosPata = { guinada: 0, femur: 0, tibia: 0, alcanzado: true };
  /** Índices de las partes y nombres de los pies (sin buscarlos en cada fotograma). */
  private ix: { torreta: number; canon: number; deposito: number; liquido: number; coxas: number[]; pies: string[] } | null = null;

  estado(): EstadoEscupidores {
    const drones: EstadoEscupidores['drones'] = [];
    for (const v of this.visuales.values()) {
      drones.push({
        id: v.id, estado: v.muerte ? 'muerto' : v.estado, pos: [v.raiz.x, v.raiz.y, v.raiz.z], yaw: v.raiz.yaw, ojo: v.emis.ojo,
        deposito: v.emis.extra, nivel: v.nivel, retroceso: retroceso(this.tiempo - v.tDisparo, this.retro.ida, this.retro.vuelta),
        torreta: v.torreta.guinada, canon: v.torreta.cabeceo, boca: [v.boca.x, v.boca.y, v.boca.z], muerto: !!v.muerte,
      });
    }
    return { ...this.estadoBase(), zancadaMax: this.zancadaMax, drones, proyectil: this.ultimoProyectil, disparos: this.disparos };
  }

  /** Alto del dibujo (m): de los pies a la parte más alta, con la escala (para comprobarla). */
  altoDibujado(): number {
    const d = this.datos;
    return d ? d.dimensiones.alto * ESCALA_ESCUPIDOR : 0;
  }
}

const X = new THREE.Vector3(1, 0, 0);
const Y = new THREE.Vector3(0, 1, 0);
