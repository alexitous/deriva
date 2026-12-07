// Colosos con su modelo real (KM-C2): todas las partes en una malla instanciada (`fundido.ts`), marcha
// bípeda pesada con cinemática inversa de piernas (`bipedo.ts`, pies clavados y planta paralela al
// suelo), torso que se balancea sobre la pierna de apoyo, cabeza que sigue al jugador, golpe de maza
// contra el suelo con anticipación larga sincronizado con la simulación, embestida inclinado hacia
// delante, núcleo de la espalda azul que pasa a naranja con poca vida y destella con el daño en el
// punto débil, y muerte de rodillas y desplomándose, con chispas y el núcleo que se apaga.
// Cada pisada y cada golpe se publican como sacudida (`alSacudir`, `sacudidaEn`): la cámara la aplica
// quien quiera; aquí no se toca.
import * as THREE from 'three';
import type { DatosNivel, Vec3 } from '../../nivel/tipos';
import type { EventoPartida } from '../../sim/partida';
import type { Vista } from '../vista';
import { limitar, suavizar } from '../arma/muelle';
import { brilloOjo, ojoMuerte, testigo, azar01, ruido } from './animacion';
import { VistaDronesBase, type ConfigTipo, type EstadoTipo, type MedidasPies, type VisualBase } from './base';
import { excursionPierna, prepararPiernas, resolverApoyo, tobilloPlano, type Pierna, type V3 } from './bipedo';
import type { DatosColoso } from './datos';
import type { EfectosDrones } from './efectos';
import type { Jerarquia } from './jerarquia';
import { Marcha } from './marcha';
import { DURACION_GOLPE_COLOSO, faseGolpe, GOLPE, suave } from './ritmos';

export const ESCALA_COLOSO = 1;
export const CAPACIDAD_COLOSOS = 2;
const GRAD = Math.PI / 180;
/** Bajada del torso al andar (m): más alcance de piernas. */
const AGACHE = 0.1;
/** Bajada del torso en el golpe (m). */
const AGACHE_GOLPE = 0.15;
const MUERTE = { rodillas: 0.7, caida: 0.7, quieto: 4, hundir: 0.8 };
/** Emisivo del núcleo: color con poca vida (multiplica el azul-blanco del atlas, 0,3 0,66 1). */
const NARANJA = new THREE.Color(3.4, 0.62, 0.06);
const BLANCO = new THREE.Color(1, 1, 1);

const ORDEN = [
  'torso', 'cabeza', 'nucleo', 'testigo',
  'brazo_i_hombro', 'brazo_i_antebrazo', 'brazo_i_maza',
  'brazo_d_hombro', 'brazo_d_antebrazo', 'brazo_d_pinza',
  'pierna_i_muslo', 'pierna_i_tibia', 'pierna_i_pie',
  'pierna_d_muslo', 'pierna_d_tibia', 'pierna_d_pie',
];

const CONFIG: ConfigTipo = {
  tipo: 'coloso',
  nombre: 'colosos',
  capacidad: CAPACIDAD_COLOSOS,
  escala: ESCALA_COLOSO,
  alturaLuz: 1.3,
  radioVisual: 0.75,
  radioMancha: 0.85,
  radioEsfera: 1.4,
  alturaEsfera: 1.1,
  cercanos: CAPACIDAD_COLOSOS,
  distLod: 1e9,
  orden: ORDEN,
  canales: { nucleo: 2, testigo: 1 },
  // dos a la vez como mucho: siempre el modelo completo (2 × 23,8 k triángulos)
  lod: null,
  duracionMuerte: MUERTE.rodillas + MUERTE.caida + MUERTE.quieto + MUERTE.hundir,
};

export interface EventoSacudida {
  tipo: 'pisada' | 'golpe' | 'caida';
  pos: Vec3;
  /** 0-1 en el origen. */
  fuerza: number;
  /** Radio a partir del cual ya no se nota, m. */
  radio: number;
  t: number;
}

interface PoseBrazo { elev: number; abre: number; codo: number; mun: number }

interface VisualColoso extends VisualBase {
  marcha: Marcha;
  cabeza: { guinada: number; cabeceo: number };
  tGolpe: number;
  tChoque: number;
  /** Destello del núcleo por daño en la espalda. */
  flashNucleo: number;
  /** 0 = azul, 1 = naranja. */
  naranja: number;
  /** Ángulos de las piernas del último fotograma (para la muerte). */
  piernas: { cadera: number; rodilla: number; separacion: number; tobillo: number }[];
  golpeado: boolean;
  caido: boolean;
  /** Torso suavizado (bajada y cabeceo). */
  torsoY: number;
  torsoCab: number;
  brazos: [PoseBrazo, PoseBrazo];
}

export interface EstadoColosos extends EstadoTipo {
  /** Zancada máxima de la marcha (m). */
  zancadaMax: number;
  drones: {
    id: number; estado: string; pos: Vec3; yaw: number; ojo: number; muerto: boolean; tMuerte: number;
    nucleo: { brillo: number; color: [number, number, number]; naranja: number }; vida: number;
    maza: Vec3; cabeza: number; torso: number;
  }[];
  pisadas: number;
  golpes: number;
  ultimaSacudida: EventoSacudida | null;
  /** Ángulos del golpe calculados en la carga (hombro y codo con la maza en el suelo), grados. */
  golpe: { hombro: number; codo: number; altura: number };
}

export class VistaColosos extends VistaDronesBase<VisualColoso, DatosColoso> {
  /** Avisa de cada pisada, golpe o caída (para sacudir la cámara si se quiere). */
  alSacudir: ((e: EventoSacudida) => void) | null = null;
  private piernas: Pierna[] = [];
  private neutros: [number, number][] = [];
  private zancadaMax = 0.8;
  private pivCabeza = new THREE.Vector3();
  private yTorso = 1.02;
  private golpe = { hombro: 0, codo: 0, altura: 0 };
  private bajadaRodillas = 0.4;
  private readonly sacudidas: EventoSacudida[] = [];
  private pisadas = 0;
  private golpes = 0;
  private readonly mTorso = new THREE.Matrix4();
  private readonly e = new THREE.Euler(0, 0, 0, 'YXZ');
  private readonly pie = new THREE.Vector3();
  private readonly w = new THREE.Vector3();
  private readonly q2 = new THREE.Quaternion();
  private readonly cn = new THREE.Color();

  constructor(vista: Vista, nivel: DatosNivel, efectos: EfectosDrones) {
    super(vista, nivel, efectos, CONFIG);
  }

  protected alCargar(datos: DatosColoso, jer: Jerarquia): void {
    this.piernas = prepararPiernas(datos);
    this.yTorso = datos.partes.torso.pivote[1];
    this.pivCabeza.set(...datos.partes.cabeza.pivote);
    this.neutros = datos.piernas.map((p) => [p.pie_reposo[0], p.pie_reposo[2]]);
    let s = Infinity;
    this.piernas.forEach((p, i) => {
      const t = datos.piernas[i].tobillo;
      s = Math.min(s, excursionPierna(p, [t[0], t[1] - this.yTorso, t[2]], AGACHE + 0.02));
    });
    this.zancadaMax = 2 * s * 0.72;
    this.calcularGolpe(jer);
    this.calcularRodillas(jer);
    this.iPiernas = ['i', 'd'].map((l) => [jer.i(`pierna_${l}_muslo`), jer.i(`pierna_${l}_tibia`), jer.i(`pierna_${l}_pie`)]);
  }

  /** Matrices de una pose de prueba con la raíz en el origen (para medir en la carga). */
  private poseFija(jer: Jerarquia, torsoY: number, cab: number, f: (jer: Jerarquia) => void): THREE.Matrix4[] {
    const mats = jer.partes.map(() => new THREE.Matrix4());
    jer.reiniciar();
    jer.desp[0].set(0, torsoY, 0);
    jer.rot[0].setFromAxisAngle(X, cab);
    f(jer);
    jer.componer(new THREE.Matrix4(), mats);
    return mats;
  }

  /**
   * Hombro y codo del golpe: con el torso agachado e inclinado, la postura más adelantada que deja la
   * cara de la maza en el suelo (la cadena estirada no llega desde 1,72 m: hay que agacharse).
   */
  private calcularGolpe(jer: Jerarquia): void {
    let mejor = { hombro: 0, codo: 0, altura: Infinity, z: 0 };
    const ih = jer.i('brazo_i_hombro'), ia = jer.i('brazo_i_antebrazo');
    for (let codo = 0; codo <= 40; codo += 5) {
      for (let h = -45; h <= 60; h += 1) {
        const m = this.poseFija(jer, -AGACHE_GOLPE, -10 * GRAD, (j) => {
          j.rot[ih].setFromAxisAngle(X, h * GRAD);
          j.rot[ia].setFromAxisAngle(X, codo * GRAD);
        });
        jer.punto('punta_maza', m, this.v);
        const ok = this.v.y <= 0.04 && this.v.y >= -0.02;
        // la más adelantada de las que tocan el suelo; si ninguna toca, la más baja
        if ((ok && (mejor.altura > 0.04 || this.v.z < mejor.z)) || (!ok && mejor.altura > 0.04 && this.v.y < mejor.altura)) {
          mejor = { hombro: h, codo, altura: this.v.y, z: this.v.z };
        }
      }
    }
    this.golpe = { hombro: mejor.hombro * GRAD, codo: mejor.codo * GRAD, altura: mejor.altura };
  }

  /** Bajada del torso para quedar de rodillas (rodillas y punteras en el suelo). */
  private calcularRodillas(jer: Jerarquia): void {
    const m = this.poseFija(jer, 0, 0, (j) => this.posePiernasRodillas(j, 1));
    let min = Infinity;
    for (const n of ['pierna_i_tibia', 'pierna_d_tibia']) min = Math.min(min, this.v.setFromMatrixPosition(m[jer.i(n)]).y - 0.09);
    for (const n of ['pie_i', 'pie_d']) min = Math.min(min, jer.punto(n, m, this.v).y);
    this.bajadaRodillas = Math.max(0, min);
  }

  private posePiernasRodillas(j: Jerarquia, k: number): void {
    for (const lado of ['i', 'd']) {
      j.rot[j.i(`pierna_${lado}_muslo`)].setFromAxisAngle(X, 60 * GRAD * k);
      j.rot[j.i(`pierna_${lado}_tibia`)].setFromAxisAngle(X, -50 * GRAD * k);
      j.rot[j.i(`pierna_${lado}_pie`)].setFromAxisAngle(X, -10 * GRAD * k);
    }
  }

  protected nuevoVisual(base: VisualBase): VisualColoso {
    const marcha = new Marcha({
      neutros: this.neutros, escala: ESCALA_COLOSO, zancadaMax: this.zancadaMax, grupos: [[0], [1]],
      // pasos largos y lentos, pies que se levantan mucho
      ritmo: { base: 0.4, porVel: 0.25, vueloMin: 0.16, vueloMax: 0.55, altoMin: 0.08, altoMax: 0.15, adelanto: 0.45, pesoLateral: 2.2 },
    });
    const brazo = (): PoseBrazo => ({ elev: 0, abre: 0, codo: 0, mun: 0 });
    const vis: VisualColoso = {
      ...base,
      marcha,
      cabeza: { guinada: 0, cabeceo: 0 },
      tGolpe: -10,
      tChoque: -10,
      flashNucleo: 0,
      naranja: 0,
      piernas: [0, 1].map(() => ({ cadera: 0, rodilla: 0, separacion: 0, tobillo: 0 })),
      golpeado: true,
      caido: false,
      torsoY: 0,
      torsoCab: 0,
      brazos: [brazo(), brazo()],
    };
    marcha.colocar(vis.raiz);
    return vis;
  }

  protected override evento(e: EventoPartida): void {
    if (e.tipo === 'ataque_golpe' && e.modo === 'area') {
      const vis = this.visuales.get(e.id);
      if (vis && !vis.muerte) { vis.tGolpe = this.tiempo; vis.golpeado = false; }
    } else if (e.tipo === 'embestida_choque') {
      const vis = this.visuales.get(e.id);
      if (vis && !vis.muerte) {
        vis.tChoque = this.tiempo;
        vis.sacCabeceo.golpe(0.12);
        this.sacudir('golpe', [vis.raiz.x, vis.raiz.y, vis.raiz.z], 0.8, 10);
        this.chispasLocal(vis, 0, 1.4, -0.7, 18, 3);
      }
    }
  }

  protected override alHerir(vis: VisualColoso, e: Extract<EventoPartida, { tipo: 'herido' }>): void {
    if (e.espalda) vis.flashNucleo = 1.4;
  }

  protected override alMorir(vis: VisualColoso): void {
    vis.golpeado = false;
    vis.caido = false;
    this.chispasLocal(vis, 0, 1.5, 0.35, 30, 3.5);
  }

  private sacudir(tipo: EventoSacudida['tipo'], pos: Vec3, fuerza: number, radio: number): void {
    const e: EventoSacudida = { tipo, pos, fuerza, radio, t: this.tiempo };
    this.sacudidas.push(e);
    if (this.sacudidas.length > 16) this.sacudidas.shift();
    if (tipo === 'pisada') this.pisadas++;
    else this.golpes++;
    this.alSacudir?.(e);
  }

  /**
   * Sacudida (0-1) que notaría una cámara en `pos` ahora: suma de las pisadas y golpes recientes,
   * con caída lineal con la distancia y exponencial con el tiempo (≈ 0,25 s).
   */
  sacudidaEn(pos: Vec3): number {
    let s = 0;
    for (const e of this.sacudidas) {
      const dt = this.tiempo - e.t;
      if (dt < 0 || dt > 1) continue;
      const d = Math.hypot(pos[0] - e.pos[0], pos[1] - e.pos[1], pos[2] - e.pos[2]);
      s += e.fuerza * Math.max(0, 1 - d / e.radio) * Math.exp(-dt / 0.25);
    }
    return Math.min(1, s);
  }

  /** Sacudidas recientes (las saca de la cola). */
  vaciarSacudidas(): EventoSacudida[] {
    return this.sacudidas.splice(0);
  }

  protected override sombra(vis: VisualColoso): number {
    if (!vis.muerte) return 1;
    const th = this.tiempo - vis.muerte.t0 - MUERTE.rodillas - MUERTE.caida - MUERTE.quieto;
    return 1 - limitar(th / MUERTE.hundir, 0, 1);
  }

  protected override halosExtra(vis: VisualColoso, cam: THREE.Camera): void {
    // resplandor del núcleo, solo desde detrás (está abierto hacia +z)
    const jer = this.jer!;
    this.puntoDron(vis, 'nucleo_centro', this.w);
    this.v.set(0, 0, 1).transformDirection(this.matrizDron(vis, jer.i('torso')));
    const hacia = this.pie.copy(cam.position).sub(this.w).normalize();
    const f = THREE.MathUtils.smoothstep(this.v.dot(hacia), -0.1, 0.6) * vis.emis.extra * 0.06;
    const col = this.cn.setRGB(0.3, 0.66, 1).multiply(vis.emiCol ?? BLANCO);
    this.efectos.halos.poner(this.w, col.r * f, col.g * f, col.b * f, 0.16);
  }

  protected animar(vis: VisualColoso, dt: number, cam: THREE.Camera, st: MedidasPies): void {
    const jer = this.jer!;
    const t = this.tiempo;
    const d = vis.dron;
    jer.reiniciar();
    vis.edad += dt;
    const c = this.c0;
    c.x = c.y = c.z = c.cabeceo = c.alabeo = 0;
    const bI = vis.brazos[0], bD = vis.brazos[1];
    const brazoI = this.brazoI0, brazoD = this.brazoD0;
    brazoI.elev = brazoI.abre = brazoI.codo = brazoI.mun = 0;
    brazoD.elev = brazoD.abre = brazoD.codo = brazoD.mun = 0;
    let ojo = brilloOjo(t, vis.semilla);
    let test = testigo(t, vis.semilla, d?.estado === 'aturdido');
    let mira = false;
    let rodillas = 0, tasaBrazos = 6;
    vis.flashNucleo *= Math.exp(-dt / 0.12);
    // núcleo: azul con vida, naranja con poca
    const vida = d ? d.vida / d.datos.vida : 0;
    if (d && !vis.muerte) vis.naranja = suavizar(vis.naranja, limitar((0.5 - vida) / 0.25, 0, 1), dt, 4);
    const latido = vis.naranja > 0.5 ? 0.35 * Math.max(0, Math.sin(t * (6 + 6 * vis.naranja))) : 0.1 * Math.sin(t * 2.3);
    let nucleo = 1.4 + latido + 4 * vis.flashNucleo;

    if (!vis.muerte && d) {
      // gira despacio al andar; al atacar o embestir encara al jugador deprisa (los pies se recolocan)
      const encara = d.estado === 'atacar' || d.estado === 'embestir_aviso' || d.estado === 'embestir';
      this.moverRaiz(vis, d, dt, vis.marcha, encara ? 3 : 1.2);
      const v = vis.velEscalar;
      const tg = t - vis.tGolpe;
      const g = faseGolpe(d.estado === 'atacar' ? d.carga : 0, tg);
      switch (d.estado) {
        case 'aparecer': {
          const k = suave(d.t / d.datos.tiempoAparicion);
          // se despliega desde agachado (con la maza algo levantada para no hundirla en el suelo)
          c.y -= 0.15 * (1 - k);
          c.cabeceo -= 8 * GRAD * (1 - k);
          brazoI.elev = brazoD.elev = 15 * GRAD * (1 - k);
          ojo = k > 0.3 && (k > 0.75 || azar01(Math.floor(t * 25) + vis.semilla) > 0.5) ? 0.6 + 1.2 * k : 0.05;
          nucleo *= 0.2 + 0.8 * k;
          break;
        }
        case 'embestir_aviso': {
          // se agacha, echa los brazos atrás y baja la cabeza
          const k = suave(d.carga / 0.6);
          c.y -= 0.1 * k;
          c.cabeceo -= 9 * GRAD * k;
          brazoI.elev = brazoD.elev = -28 * GRAD * k;
          brazoI.codo = brazoD.codo = 55 * GRAD * k;
          ojo = 2 + 3 * d.carga;
          mira = true;
          break;
        }
        case 'embestir':
          // carga inclinado hacia delante, maza y pinza por delante
          c.y -= 0.08;
          c.cabeceo -= 14 * GRAD;
          brazoI.elev = brazoD.elev = 32 * GRAD;
          brazoI.codo = brazoD.codo = 40 * GRAD;
          ojo = 4;
          tasaBrazos = 10;
          mira = true;
          break;
        case 'aturdido': {
          const tc = t - vis.tChoque;
          const fuerte = tc >= 0 && tc < 2.4;
          const a = fuerte ? 1 - tc / 2.4 : 0.4;
          c.cabeceo += (fuerte ? 10 * GRAD * suave(tc / 0.3) * a : 0) + 3 * GRAD * Math.sin(t * 17) * a;
          c.alabeo += 4 * GRAD * Math.sin(t * 11 + vis.semilla) * a;
          c.y -= 0.05 * a;
          brazoI.elev = -10 * GRAD; brazoD.elev = -10 * GRAD;
          ojo = azar01(Math.floor(t * 20) + vis.semilla) < 0.35 ? 0.15 : 1.4;
          vis.cabeza.guinada += 0.4 * Math.sin(t * 9) * a * dt * 10;
          break;
        }
        default:
          mira = true;
      }
      if (g.arriba > 0 || g.abajo > 0 || tg < DURACION_GOLPE_COLOSO) {
        // golpe de maza: sube despacio (se echa atrás), tiembla arriba y cae de golpe contra el suelo
        const temb = g.tension * 2 * GRAD * Math.sin(t * 47);
        brazoI.elev = 115 * GRAD * g.arriba + this.golpe.hombro * g.abajo + temb;
        brazoI.codo = 35 * GRAD * g.arriba + this.golpe.codo * g.abajo;
        brazoI.mun = 25 * GRAD * g.arriba;
        brazoI.abre = -8 * GRAD * g.arriba;
        brazoD.elev = 25 * GRAD * g.arriba - 10 * GRAD * g.abajo;
        brazoD.codo = 30 * GRAD * g.arriba;
        c.cabeceo += 9 * GRAD * g.arriba - 10 * GRAD * g.agachado;
        c.y -= AGACHE_GOLPE * g.agachado + 0.03 * g.arriba;
        tasaBrazos = g.abajo > 0 ? 80 : 14;
        ojo = Math.max(ojo, 2 + 3 * g.arriba);
        mira = true;
        if (!vis.golpeado && tg >= GOLPE.bajada) {
          vis.golpeado = true;
          jer.punto('punta_maza', this.mats, this.w);
          this.sacudir('golpe', [this.w.x, vis.raiz.y, this.w.z], 1, 12);
          this.efectos.chispas.rafaga(this.w, 28, 3.5, vis.raiz.y);
          vis.sacCabeceo.golpe(-0.03);
        }
      }
      // Marcha: pasos pesados, el torso cae sobre cada pisada y se balancea sobre la pierna de apoyo.
      const andar = limitar(v / 1.8, 0, 1);
      c.y -= AGACHE * andar;
      const m = vis.marcha;
      if (m.grupoEnVuelo >= 0) {
        const hump = Math.sin(Math.PI * m.progreso);
        const apoyo = m.grupoEnVuelo === 0 ? 1 : -1; // pierna de apoyo: +1 derecha
        c.y += 0.02 * hump - 0.02;
        c.x += 0.015 * apoyo * hump;
        c.alabeo -= 3.5 * GRAD * apoyo * hump;
        // brazos al revés que las piernas
        brazoI.elev += 9 * GRAD * apoyo * hump * andar;
        brazoD.elev -= 9 * GRAD * apoyo * hump * andar;
      }
      for (const i of m.posados) {
        const p = m.pies[i].pos;
        const f = d.estado === 'embestir' ? 0.6 : 0.35;
        this.sacudir('pisada', [p[0], p[1], p[2]], f, 7);
        vis.sacEmpuje.golpe(-0.004);
        vis.sacAlabeo.golpe((i === 0 ? 1 : -1) * 0.006);
      }
      c.cabeceo += limitar(-vis.acel * 0.02, -0.08, 0.08);
      // respiración de servos parado
      c.y += 0.006 * Math.sin(t * 1.4 + vis.semilla);
    } else if (vis.muerte) {
      const tm = t - vis.muerte.t0;
      // de rodillas (0,7 s), se desploma hacia delante (0,7 s), quieto y se hunde
      rodillas = suave(tm / MUERTE.rodillas);
      const k2 = limitar((tm - MUERTE.rodillas) / MUERTE.caida, 0, 1);
      const caida = k2 * k2;
      c.y -= this.bajadaRodillas * (rodillas < 1 ? rodillas * rodillas : 1) + 0.38 * caida;
      c.cabeceo -= 8 * GRAD * rodillas + 42 * GRAD * caida;
      c.alabeo += vis.muerte.lado * 5 * GRAD * caida;
      c.z -= 0.15 * caida;
      brazoI.elev = (-15 + 55 * caida) * GRAD;
      brazoD.elev = (-15 + 50 * caida) * GRAD;
      brazoI.codo = brazoD.codo = 20 * GRAD * (1 - caida);
      brazoI.abre = -12 * GRAD * caida;
      brazoD.abre = 12 * GRAD * caida;
      tasaBrazos = 12;
      const th = tm - MUERTE.rodillas - MUERTE.caida - MUERTE.quieto;
      if (th > 0) c.y -= 0.9 * suave(th / MUERTE.hundir);
      if (rodillas >= 1 && !vis.golpeado) {
        vis.golpeado = true;
        this.sacudir('caida', [vis.raiz.x, vis.raiz.y, vis.raiz.z], 0.6, 9);
      }
      if (k2 >= 1 && !vis.caido) {
        vis.caido = true;
        this.sacudir('caida', [vis.raiz.x, vis.raiz.y, vis.raiz.z], 1, 12);
        this.chispasLocal(vis, 0, 0.3, -0.9, 20, 2.5);
      }
      ojo = ojoMuerte(tm, vis.semilla);
      test = tm < 0.3 ? 2 : 0;
      // el núcleo chisporrotea y se apaga
      nucleo = tm < 1.8 ? (azar01(Math.floor(tm * 22) + vis.semilla) < 0.75 - tm * 0.35 ? 2.2 * (1 - tm / 1.8) : 0.1) : 0;
      if (tm < 2.2 && this.azar.sig() < dt * 10 * (1 - tm / 2.2)) {
        this.chispasLocal(vis, this.azar.entre(-0.4, 0.4), this.azar.entre(0.9, 1.7) - this.bajadaRodillas * rodillas, this.azar.entre(-0.2, 0.4), 4 + Math.floor(this.azar.sig() * 5), 2.4);
        vis.destello = Math.max(vis.destello, 0.25);
      }
    }
    c.alabeo += vis.sacAlabeo.paso(dt);
    c.cabeceo += vis.sacCabeceo.paso(dt);
    c.z += vis.sacEmpuje.paso(dt);
    // el torso pesa: sigue la pose con algo de retraso (salvo en la caída del golpe)
    const rapido = vis.muerte || t - vis.tGolpe < GOLPE.bajada + GOLPE.suelo ? 40 : 16;
    vis.torsoY = suavizar(vis.torsoY, c.y, dt, rapido);
    vis.torsoCab = suavizar(vis.torsoCab, c.cabeceo, dt, rapido);

    // Raíz y torso.
    const r = vis.raiz;
    jer.raiz(r.x, r.y, r.z, r.yaw, ESCALA_COLOSO, this.mRaiz);
    this.e.set(vis.torsoCab, 0, c.alabeo, 'YXZ');
    jer.rot[0].setFromEuler(this.e);
    jer.desp[0].set(c.x, vis.torsoY, c.z);
    this.mTorso.compose(this.v.copy(jer.partes[0].pivote).add(jer.desp[0]), jer.rot[0], this.w.set(1, 1, 1)).premultiply(this.mRaiz);
    this.mInv.copy(this.mTorso).invert();

    // Cabeza: sigue a la cámara.
    let gu = 0, ca = 0;
    if (mira) {
      this.v.copy(cam.position).applyMatrix4(this.mInv).sub(this.pivCabeza);
      gu = Math.atan2(-this.v.x, -this.v.z);
      ca = Math.atan2(this.v.y, Math.hypot(this.v.x, this.v.z));
    } else if (!vis.muerte) {
      gu = 20 * GRAD * ruido(t * 0.4, vis.semilla);
      ca = -6 * GRAD;
    } else {
      ca = -20 * GRAD;
    }
    vis.cabeza.guinada = suavizar(vis.cabeza.guinada, limitar(gu, -45 * GRAD, 45 * GRAD), dt, 5);
    vis.cabeza.cabeceo = suavizar(vis.cabeza.cabeceo, limitar(ca, -20 * GRAD, 15 * GRAD), dt, 5);
    jer.rot[jer.i('cabeza')].setFromAxisAngle(Y, vis.cabeza.guinada).multiply(this.q2.setFromAxisAngle(X, vis.cabeza.cabeceo));

    // Brazos (suavizados: pesan), salvo la caída de la maza, que va a la velocidad del golpe.
    for (let k = 0; k < 2; k++) {
      const b = k === 0 ? bI : bD, o = k === 0 ? brazoI : brazoD;
      b.elev = suavizar(b.elev, limitar(o.elev, -45 * GRAD, 130 * GRAD), dt, tasaBrazos);
      b.codo = suavizar(b.codo, limitar(o.codo, -25 * GRAD, 95 * GRAD), dt, tasaBrazos);
      b.abre = suavizar(b.abre, o.abre, dt, 8);
      b.mun = suavizar(b.mun, limitar(o.mun, -40 * GRAD, 60 * GRAD), dt, 8);
    }
    jer.rot[jer.i('brazo_i_hombro')].setFromAxisAngle(Z, limitar(bI.abre, -35 * GRAD, 10 * GRAD)).multiply(this.q2.setFromAxisAngle(X, bI.elev));
    jer.rot[jer.i('brazo_i_antebrazo')].setFromAxisAngle(X, bI.codo);
    jer.rot[jer.i('brazo_i_maza')].setFromAxisAngle(X, bI.mun);
    jer.rot[jer.i('brazo_d_hombro')].setFromAxisAngle(Z, limitar(bD.abre, -10 * GRAD, 35 * GRAD)).multiply(this.q2.setFromAxisAngle(X, bD.elev));
    jer.rot[jer.i('brazo_d_antebrazo')].setFromAxisAngle(X, bD.codo);
    jer.rot[jer.i('brazo_d_pinza')].setFromAxisAngle(X, bD.mun);

    // Piernas: IK del tobillo sobre el apoyo de la marcha, planta paralela al suelo.
    for (let i = 0; i < 2; i++) {
      const p = this.piernas[i];
      const a = vis.piernas[i];
      if (!vis.muerte) {
        const pp = vis.marcha.pies[i].pos;
        this.pie.set(pp[0], pp[1], pp[2]).applyMatrix4(this.mInv);
        const obj = this.obj;
        obj[0] = this.pie.x; obj[1] = this.pie.y; obj[2] = this.pie.z;
        const s = resolverApoyo(p, obj, vis.torsoCab);
        if (vis.marcha.pies[i].apoyado && (!s.alcanzado || !resolverApoyo(p, obj, vis.torsoCab, 1 * GRAD).alcanzado)) vis.marcha.pedirPaso(i);
        // en el aire la puntera se levanta un poco al despegar y baja antes de posarse
        const pie = vis.marcha.pies[i];
        const punta = pie.apoyado ? 0 : 12 * GRAD * Math.sin(Math.PI * Math.min(1, pie.t / pie.dur));
        a.cadera = s.cadera; a.rodilla = s.rodilla; a.separacion = s.separacion;
        a.tobillo = tobilloPlano(p, vis.torsoCab, s, punta);
      }
      let { cadera, rodilla, separacion, tobillo } = a;
      if (vis.muerte) {
        // de rodillas: de la última pose a la de rodillas (sin IK: los pies dejan de apoyar)
        cadera += (60 * GRAD - cadera) * rodillas;
        rodilla += (-50 * GRAD - rodilla) * rodillas;
        tobillo += (-10 * GRAD - tobillo) * rodillas;
        separacion *= 1 - rodillas;
      }
      const ip = this.iPiernas[i];
      jer.rot[ip[0]].setFromAxisAngle(Z, separacion).multiply(this.q2.setFromAxisAngle(X, cadera));
      jer.rot[ip[1]].setFromAxisAngle(X, rodilla);
      jer.rot[ip[2]].setFromAxisAngle(X, tobillo);
    }
    jer.componer(this.mRaiz, this.mats);

    for (let i = 0; i < 2; i++) {
      jer.punto(i === 0 ? 'pie_i' : 'pie_d', this.mats, this.pie);
      const ap = !vis.muerte && vis.marcha.pies[i].apoyado;
      this.medirPie(vis, i, this.pie, ap ? vis.marcha.pies[i].pos : null, st);
    }
    jer.punto('ojo', this.mats, vis.ojoPos);
    vis.ojoDir.set(0, 0, -1).transformDirection(this.mats[jer.i('cabeza')]);
    vis.emis.ojo = ojo;
    vis.emis.testigo = test;
    vis.emis.extra = Math.max(0, nucleo);
    vis.emiCol = (vis.emiCol ?? new THREE.Color()).copy(BLANCO).lerp(NARANJA, vis.naranja);
  }
  private readonly c0 = { x: 0, y: 0, z: 0, cabeceo: 0, alabeo: 0 };
  private readonly brazoI0: PoseBrazo = { elev: 0, abre: 0, codo: 0, mun: 0 };
  private readonly brazoD0: PoseBrazo = { elev: 0, abre: 0, codo: 0, mun: 0 };
  private readonly obj: V3 = [0, 0, 0];
  /** Índices de muslo, tibia y pie de cada pierna. */
  private iPiernas: [number, number, number][] = [];

  estado(): EstadoColosos {
    const drones: EstadoColosos['drones'] = [];
    const jer = this.jer;
    for (const v of this.visuales.values()) {
      const c = v.emiCol ?? BLANCO;
      const col: [number, number, number] = [0.3 * c.r, 0.66 * c.g, 1 * c.b];
      drones.push({
        id: v.id, estado: v.muerte ? 'muerto' : v.estado, pos: [v.raiz.x, v.raiz.y, v.raiz.z], yaw: v.raiz.yaw, ojo: v.emis.ojo,
        muerto: !!v.muerte, tMuerte: v.muerte ? this.tiempo - v.muerte.t0 : 0,
        nucleo: { brillo: v.emis.extra, color: col, naranja: v.naranja }, vida: v.dron ? v.dron.vida / v.dron.datos.vida : 0,
        maza: [0, 0, 0], cabeza: v.cabeza.guinada, torso: v.torsoCab,
      });
    }
    // punta de la maza del último dron animado (para comprobar el golpe)
    if (jer && drones.length) {
      jer.punto('punta_maza', this.mats, this.w);
      drones[drones.length - 1].maza = [this.w.x, this.w.y, this.w.z];
    }
    return {
      ...this.estadoBase(), zancadaMax: this.zancadaMax, drones, pisadas: this.pisadas, golpes: this.golpes,
      ultimaSacudida: this.sacudidas[this.sacudidas.length - 1] ?? null,
      golpe: { hombro: this.golpe.hombro / GRAD, codo: this.golpe.codo / GRAD, altura: this.golpe.altura },
    };
  }
}

const X = new THREE.Vector3(1, 0, 0);
const Y = new THREE.Vector3(0, 1, 0);
const Z = new THREE.Vector3(0, 0, 1);
