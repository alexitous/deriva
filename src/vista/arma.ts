// Arma en primera persona: el fusil «Cerbero» dibujado en su propia pasada encima de la escena,
// con su campo de visión fijo, encuadrado como el render de referencia de Blender, iluminado con
// la sonda más cercana teñida por la luz de la zona, y animado por código (balanceo, retraso al
// girar, saltos, carrera, pared, retroceso, fogonazo, recarga, cambio de arma y contador).
//
// Exposición: la pasada del arma reproduce su render de referencia (`tools/armas/fusil.py`, con
// exposición 0 → ×1, el entorno de la sonda y un relleno de área frío). La vista aplica a todo la
// exposición del nivel (×2, la de los renders del nivel): sin compensarla el arma recibía esa
// exposición encima de la luz con la que se ajustó y se veía gris lavado. `uExposicion` deja la
// pasada del arma en la exposición de su referencia, y el relleno de la referencia se añade como
// luz analítica (solo ve el arma; no es una luz de three).
// La pistola y la escopeta aún no tienen modelo: con ellas se muestra el mismo fusil.

import * as THREE from 'three';
import type { DatosNivel, Vec3 } from '../nivel/tipos';
import type { EventoPartida, Partida } from '../sim/partida';
import type { ArmaId } from '../sim/datos/armas';
import { ARMAS } from '../sim/datos/armas';
import { Azar } from '../sim/azar';
import { PASOS_POR_METRO, VEL_ANDAR } from '../jugador/movimiento';
import type { Vista } from './vista';
import { baliza } from './parpadeo';
import { poseCambio, poseRecarga, TIEMPOS_RECARGA, type PoseArma } from './arma/animacion';
import { Contador } from './arma/contador';
import { cargarFusil, type DatosFusil } from './arma/datos';
import { poseBase, proyeccion } from './arma/encuadre';
import { Fogonazo } from './arma/fogonazo';
import { LuzLocal, tinte, type MuestraLuz } from './arma/luz';
import { crearUniformes, materialCristal, materialFusil, type UniformesArma } from './arma/material';
import { contarLuces, luzCompartida, type LuzCompartida } from './arma/luzCompartida';
import { sondasRecortadas } from './arma/sondasRecortadas';
import { envolver, limitar, Muelle, suavizar } from './arma/muelle';

/** Lo que el arma necesita saber del jugador (lo cumple `jugador/jugador.ts`). */
export interface JugadorArma {
  readonly pos: Vec3;
  readonly yaw: number;
  readonly pitch: number;
  readonly vel: number;
  readonly enSuelo: boolean;
  readonly corriendo: boolean;
  readonly agachado: boolean;
}

/** Estado del arma para `window.lab`. */
export interface EstadoArmaVista {
  cargado: boolean;
  error: string | null;
  /** Arma de la simulación (o null sin partida); el modelo siempre es el fusil. */
  arma: ArmaId | null;
  modelo: 'fusil';
  visible: boolean;
  /** Caja del arma en pantalla, en fracciones del lienzo (0,0 arriba a la izquierda). */
  pantalla: { x0: number; y0: number; x1: number; y1: number };
  /** Retroceso actual: desplazamiento (m) y giro (rad) del muelle. */
  retroceso: { pos: number; giro: number };
  fogonazo: boolean;
  /** Fogonazos mostrados desde que se cargó. */
  fogonazos: number;
  /** Intensidad de la luz del fogonazo en la escena (0 apagada o sin ella por calidad). */
  luzFogonazo: number;
  luzFogonazoActiva: boolean;
  /** Luces puntuales de la escena y del arma: presentes y activas ahora (presupuesto: 3). */
  luces: { presentes: number; activas: number; nombres: string[] };
  /** Multiplicador de exposición de la pasada del arma (exposición de la referencia / de la vista). */
  exposicion: number;
  /** Si los reflejos vienen del entorno de la referencia (sonda recortada) y no del HDR del nivel. */
  entornoReferencia: boolean;
  /** Distancia del cargador a su sitio, m, y si se ve. */
  cargador: number;
  cargadorVisible: boolean;
  /** Recorrido de palanca (0-1) y giro del gatillo (0-1). */
  palanca: number;
  gatillo: number;
  fase: 'normal' | 'recarga' | 'cambio';
  /** Progreso de la animación de recarga o de cambio (0-1). */
  progreso: number;
  contador: string;
  contadorRojo: boolean;
  contadorRepintados: number;
  /** Tinte de la luz de la zona (RGB) y su luminancia. */
  tinte: [number, number, number];
  luz: number;
  sonda: number;
  reflejos: boolean;
  /** Retroceso del arma por estar pegada a una pared (0-1), distancia a ella (m) y largo del arma desde los ojos. */
  pared: number;
  distanciaPared: number;
  alcanceBoca: number;
  pulso: number;
  /** Desplazamiento (m) y giro (rad) del arma respecto a su sitio, en ejes de la cámara. */
  pose: { x: number; y: number; z: number; rx: number; ry: number; rz: number };
  triangulos: number;
  bytes: number;
}

/** Alejamiento extra respecto a la cámara de referencia (m): en el móvil el arma no debe tapar tanto. */
const ALEJAR = 0.04;
const BAJAR = 0.012;
/** Intensidad emisiva base: la del JSON quema con el bloom de la escena. */
const EMISIVO_BASE = 1.0;
/** Luz del fogonazo en la escena (candelas, alcance) y sobre el propio arma. */
const LUZ_ESCENA = 35;
const ALCANCE_ESCENA = 8;
const LUZ_ARMA = 6;
/** Exposición del render de referencia del arma (`DERIVA_EXPOSICION` = 0 en `fusil.py` → 2⁰). */
// En el juego se usa ×1,5: con ×1 el fusil quedaba en silueta negra junto al nivel (ajuste a ojo).
const EXPOSICION_REF = 1.5;
/**
 * Relleno del render de referencia: área de 10 W a (−0,5, −0,3, 0,6) en coordenadas de construcción
 * de Blender, apuntando al arma. Menos el punto `mano` y en ejes del juego (x, z, −y), como `OJO_REF`.
 * Intensidad hacia el arma de un emisor de área lambertiano: P / π (W/sr), con su color.
 */
const RELLENO_POS = new THREE.Vector3(-0.5, 0.61275, 0.2745);
const RELLENO = new THREE.Color(0.8, 0.88, 1.0).multiplyScalar(10 / Math.PI);
const DURACION_LUZ = 0.06;
const COLOR_FOGONAZO = new THREE.Color(0.2, 0.45, 1.0);
/** Por debajo de este escalón la calidad es baja: sin luz de fogonazo ni reflejos por sonda. */
const NIVEL_BAJO = 'bajo';

export class VistaArma {
  readonly escena = new THREE.Scene();
  readonly camara = new THREE.PerspectiveCamera(46, 16 / 9, 0.01, 4);
  error: string | null = null;

  private datos: DatosFusil | null = null;
  private uniformes: UniformesArma | null = null;
  private materiales: THREE.MeshStandardMaterial[] = [];
  private readonly soporte = new THREE.Group();
  private readonly anim = new THREE.Group();
  private readonly modelo = new THREE.Group();
  private mano = new THREE.Vector3();
  private cargadorNodo: THREE.Object3D | null = null;
  private palancaNodo: THREE.Object3D | null = null;
  private gatilloNodo: THREE.Object3D | null = null;
  private bocaNodo: THREE.Object3D | null = null;
  private readonly reposo = { cargador: new THREE.Vector3(), palanca: new THREE.Vector3() };
  private readonly extraccion = new THREE.Vector3();
  private readonly ejePalanca = new THREE.Vector3();
  private readonly ejeGatillo = new THREE.Vector3(1, 0, 0);
  /** Distancia de los ojos a la boca a lo largo de la visual, m. */
  private alcanceBoca = 0.7;
  private triangulos = 0;
  private bytes = 0;

  private contador: Contador | null = null;
  private fogonazo: Fogonazo | null = null;
  /** Luz puntual de la escena que el fogonazo comparte con el ojo del dron más cercano. */
  private readonly compartida: LuzCompartida;
  private luzFogonazo = 0;
  /** Relleno en el espacio de la cámara del arma (fijo respecto a la pose de reposo). */
  private readonly rellenoCam = new THREE.Vector3();
  private readonly hemi = new THREE.HemisphereLight(0xffffff, 0x000000, 1);
  private luz: LuzLocal | null = null;
  private refSondas: MuestraLuz[] = [];
  private readonly tinteObjetivo = new THREE.Color(1, 1, 1);
  private sonda = -1;
  private bajo: boolean | null = null;
  private readonly rayoPared = new THREE.Raycaster();

  // Estado de la animación.
  private readonly azar = new Azar(0xa2a5);
  private partida: Partida | null = null;
  private tAnterior: number | null = null;
  private tiempo = 0;
  private yawPrev: number | null = null;
  private pitchPrev = 0;
  private posPrev: Vec3 | null = null;
  private vy = 0;
  private enSueloPrev = true;
  private fase = 0;
  private intensidad = 0;
  private carrera = 0;
  private agachado = 0;
  private pared = 0;
  private readonly lagY = Muelle.conFrecuencia(13, 0.7);
  private readonly lagX = Muelle.conFrecuencia(13, 0.7);
  private readonly vert = Muelle.conFrecuencia(11, 0.45);
  private readonly kickZ = Muelle.conFrecuencia(24, 0.55);
  private readonly kickY = Muelle.conFrecuencia(20, 0.6);
  private readonly kickRX = Muelle.conFrecuencia(13, 0.62);
  private readonly kickRY = Muelle.conFrecuencia(12, 0.6);
  private readonly kickRZ = Muelle.conFrecuencia(15, 0.5);
  private readonly sacudida = Muelle.conFrecuencia(26, 0.4);
  private readonly palancaDisparo = Muelle.conFrecuencia(45, 0.9);
  private gatillo = 0;
  private tDisparo = -1;
  private pulso = 0;
  private recargando = false;
  private pRecarga = 0;
  private t0Recarga = 0;
  private durRecarga = 2;
  private cambio: { t0: number; dur: number } | null = null;
  private pCambio = 0;
  private armaActual: ArmaId | null = null;
  private ultimo: PoseArma & { cargador: number; cargadorVisible: boolean; palanca: number } = {
    x: 0, y: 0, z: 0, rx: 0, ry: 0, rz: 0, cargador: 0, cargadorVisible: true, palanca: 0,
  };

  private readonly v = new THREE.Vector3();
  private readonly e = new THREE.Euler(0, 0, 0, 'YXZ');

  constructor(private readonly vista: Vista, private readonly nivel: DatosNivel, private readonly jugador: JugadorArma) {
    this.escena.name = 'arma';
    this.soporte.add(this.anim);
    this.anim.add(this.modelo);
    this.escena.add(this.soporte, this.hemi);
    this.camara.matrixAutoUpdate = true;
    this.rayoPared.far = 2;
    // (se crea aquí, antes de registrar el `actualizar` del arma: su gancho de inicio va primero)
    this.compartida = luzCompartida(vista);
  }

  /** Descarga el modelo y sus texturas (`base` = carpeta `armas/`). No lanza: anota el error. */
  async cargar(base: string): Promise<void> {
    try {
      const f = await cargarFusil(base, this.vista.gl);
      this.montar(f.datos, f.escena, f.texturas);
      this.bytes = f.bytes;
      this.prepararLuz();
      this.vista.superponer({ escena: this.escena, camara: this.camara });
      this.aplicarCalidad(true);
      this.vista.precompilar();
    } catch (e) {
      this.error = e instanceof Error ? e.message : String(e);
      console.error('No se pudo cargar el arma:', e);
    }
  }

  get cargado(): boolean {
    return this.datos !== null;
  }

  // ───────────────────────────── montaje ─────────────────────────────

  private montar(datos: DatosFusil, gltf: THREE.Group, tex: Parameters<typeof materialFusil>[1]): void {
    const u = crearUniformes(datos);
    this.contador = new Contador(datos.pantalla.color_emision);
    u.uContador.value = this.contador.textura;
    const mf = materialFusil(datos, tex, u);
    mf.emissiveIntensity = datos.materiales.fusil.intensidad_emisiva * EMISIVO_BASE;
    const mc = materialCristal(datos, u);
    this.materiales = [mf, mc];
    let tri = 0;
    gltf.traverse((o) => {
      const m = o as THREE.Mesh;
      if (!m.isMesh) return;
      const nombre = (m.material as THREE.Material).name;
      (m.material as THREE.Material).dispose();
      m.material = nombre === 'cristal' ? mc : mf;
      if (nombre === 'cristal') m.renderOrder = 2;
      m.frustumCulled = false; // siempre en cuadro; la proyección es propia
      const idx = m.geometry.index;
      tri += (idx ? idx.count : m.geometry.getAttribute('position').count) / 3;
    });
    this.triangulos = tri;
    const raiz = gltf.getObjectByName('fusil') ?? gltf;
    const p = datos.partes;
    this.cargadorNodo = raiz.getObjectByName(p.cargador.nodo) ?? null;
    this.palancaNodo = raiz.getObjectByName(p.palanca.nodo) ?? null;
    this.gatilloNodo = raiz.getObjectByName(p.gatillo.nodo) ?? null;
    this.bocaNodo = raiz.getObjectByName('boca') ?? null;
    if (this.cargadorNodo) this.reposo.cargador.copy(this.cargadorNodo.position);
    if (this.palancaNodo) this.reposo.palanca.copy(this.palancaNodo.position);
    this.extraccion.set(...p.cargador.extraccion).normalize();
    this.ejePalanca.set(...p.palanca.eje).normalize();
    this.ejeGatillo.set(...p.gatillo.eje).normalize();

    this.fogonazo = new Fogonazo(new Azar(0xf1a5), 1.35);
    if (this.bocaNodo) this.bocaNodo.add(this.fogonazo.malla);
    else this.modelo.add(this.fogonazo.malla);

    const base = poseBase(ALEJAR, BAJAR);
    this.rellenoCam.copy(RELLENO_POS).applyMatrix4(base);
    const esc = new THREE.Vector3();
    base.decompose(this.mano, this.modelo.quaternion, esc);
    this.alcanceBoca = -new THREE.Vector3(...datos.puntos.boca).applyMatrix4(base).z;
    this.modelo.add(gltf);
    this.uniformes = u;
    this.datos = datos;
  }

  private mallasNivel: THREE.Object3D[] = [];
  /** Nivel para el que se preparó la luz (el arma puede cargar antes que el nivel). */
  private nivelPreparado: unknown = null;
  /** Entorno de la referencia por sonda (ver `sondasRecortadas`); vacío hasta que se genera. */
  private recortadas: (THREE.Texture | null)[] = [];

  /** Mapa de reflejos de la sonda `i`: el recortado de la referencia, o el del nivel mientras tanto. */
  private mapaSonda(i: number): THREE.Texture | null {
    return this.recortadas[i] ?? this.vista.nivelCargado?.sondas[i]?.mapa ?? null;
  }

  private prepararLuz(): void {
    const n = this.vista.nivelCargado;
    if (!n || n === this.nivelPreparado) return;
    this.nivelPreparado = n;
    sondasRecortadas(this.nivel, import.meta.env.BASE_URL + 'nivel/', this.vista.gl).then((t) => {
      this.recortadas = t;
      this.aplicarCalidad(true);
    }, (e) => console.error('Arma: sin sondas recortadas', e));
    n.grupo.updateMatrixWorld(true);
    // Copias solo para los rayos: misma geometría y posición, material de doble cara (el GLB trae
    // nodos con escala negativa y el rayo de three no invierte el sentido de las caras en ese caso).
    const doble = new THREE.MeshBasicMaterial({ side: THREE.DoubleSide });
    this.mallasNivel = n.mallas.filter((m) => {
      const nombre = (m.material as THREE.Material).name;
      return !nombre.startsWith('luz_') && nombre !== 'pantalla';
    }).map((m) => {
      const c = new THREE.Mesh(m.geometry, doble);
      c.matrixAutoUpdate = false;
      c.matrix.copy(m.matrixWorld);
      c.matrixWorld.copy(m.matrixWorld);
      return c;
    });
    const lm = [...n.materiales.values()].find((m) => m.lightMap?.image)?.lightMap?.image as
      (CanvasImageSource & { width: number; height: number }) | undefined;
    if (!lm) return;
    try {
      this.luz = new LuzLocal(this.mallasNivel, lm, this.nivel.lightmap?.k ?? 1);
      // misma altura relativa que el punto de muestreo del arma (unos 25 cm bajo los ojos)
      this.refSondas = n.sondas.map((s) => this.luz!.muestra(new THREE.Vector3(s.pos[0], s.pos[1] - 0.2, s.pos[2])));
    } catch (e) {
      console.warn('Arma: sin muestreo del lightmap', e);
      this.luz = null;
    }
  }

  private aplicarCalidad(forzar: boolean): void {
    const bajo = this.vista.calidad() === NIVEL_BAJO;
    if (bajo === this.bajo && !forzar) return;
    const cambia = this.bajo !== null && bajo !== this.bajo;
    this.bajo = bajo;
    const mapa = !bajo ? this.mapaSonda(Math.max(0, this.sonda)) : null;
    for (const m of this.materiales) {
      m.envMap = mapa;
      m.needsUpdate = true;
    }
    // Sin reflejos el metal se vería negro: en bajo se aclara con menos metal.
    if (this.materiales[0]) this.materiales[0].metalness = bajo ? 0.45 : 1;
    this.hemi.visible = bajo || !mapa;
    this.compartida.habilitar(!bajo);
    if (cambia) this.vista.precompilar();
  }

  // ───────────────────────────── eventos ─────────────────────────────

  /** Eventos del fotograma (se aplican en el próximo `actualizar`). */
  recibir(partida: Partida | null, eventos: readonly { tipo: string }[]): void {
    if (partida !== this.partida) {
      this.limpiar();
      this.partida = partida;
    }
    let golpes = 0;
    for (const ev of eventos as readonly EventoPartida[]) {
      switch (ev.tipo) {
        case 'disparo':
          // en una tanda larga (pasos sin dibujar) no se acumulan más de tres patadas
          this.disparo(ev.arma, ev.retroceso, golpes++ < 3);
          break;
        case 'cambio_arma':
          this.cambio = { t0: NaN, dur: Math.max(0.05, ev.duracion) };
          this.recargando = false;
          this.pRecarga = 0;
          break;
        case 'recarga_inicio':
          this.recargando = true;
          this.pRecarga = 0;
          this.t0Recarga = NaN;
          this.durRecarga = Math.max(0.1, ev.duracion);
          break;
        case 'sin_municion':
          this.gatillo = 1;
          this.sacudida.golpe(-0.002);
          break;
      }
    }
  }

  private disparo(arma: ArmaId, r: { patada: number; subida: number }, golpe: boolean): void {
    const z = this.azar;
    const fuerza = arma === 'escopeta' ? 1.6 : arma === 'pistola' ? 0.75 : 1;
    if (golpe) {
      const patada = Math.min(0.07, r.patada);
      const sub = Math.min(0.09, r.subida * 2.2);
      this.kickZ.golpe(patada * z.entre(0.85, 1.15));
      this.kickY.golpe(patada * 0.12 * z.entre(0.6, 1.2));
      this.kickRX.golpe(sub * z.entre(0.8, 1.2));
      this.kickRY.golpe(sub * z.entre(-0.45, 0.45));
      this.kickRZ.golpe(sub * z.entre(-0.7, 0.7));
      this.palancaDisparo.golpe(0.35);
    }
    this.tDisparo = NaN; // se fija con el tiempo del próximo fotograma
    this.pulso = 1;
    this.fogonazo?.disparar(fuerza * z.entre(0.9, 1.1));
  }

  /** Vuelve al reposo (al reiniciar o cambiar de partida). */
  limpiar(): void {
    for (const m of [this.lagX, this.lagY, this.vert, this.kickZ, this.kickY, this.kickRX, this.kickRY, this.kickRZ, this.sacudida, this.palancaDisparo]) m.reiniciar();
    this.recargando = false;
    this.pRecarga = 0;
    this.cambio = null;
    this.pCambio = 0;
    this.pulso = 0;
    this.gatillo = 0;
    this.tDisparo = -1;
    this.fogonazo?.apagar();
    this.posPrev = null;
    this.yawPrev = null;
  }

  // ───────────────────────────── por fotograma ─────────────────────────────

  /** Por fotograma, con la cámara principal ya colocada. `tiempo` en segundos de juego. */
  actualizar(cam: THREE.PerspectiveCamera, tiempo: number): void {
    const dt = this.tAnterior === null ? 0 : limitar(tiempo - this.tAnterior, 0, 0.1);
    this.tAnterior = tiempo;
    this.tiempo = tiempo;
    if (!this.datos || !this.uniformes) return;
    if (Number.isNaN(this.tDisparo)) this.tDisparo = tiempo;
    if (this.cambio && Number.isNaN(this.cambio.t0)) {
      // El evento no lleva hora: si la simulación ya terminó de sacar el arma (pasos sin dibujar),
      // no se anima un cambio que ya pasó.
      const a = this.partida?.arsenal.actual;
      if (a && a.estado !== 'cambiando') this.cambio = null;
      else this.cambio.t0 = tiempo;
    }
    if (this.vista.nivelCargado !== this.nivelPreparado) {
      this.prepararLuz();
      this.aplicarCalidad(true);
    }
    this.aplicarCalidad(false);

    // Cámara del arma: en el origen (la escena del arma está centrada en los ojos) y con la
    // orientación de la cámara principal, para que los reflejos y la luz queden en ejes del mundo.
    proyeccion(this.camara.projectionMatrix, cam.aspect);
    this.camara.projectionMatrixInverse.copy(this.camara.projectionMatrix).invert();
    this.camara.position.set(0, 0, 0);
    this.camara.quaternion.copy(cam.quaternion);
    this.soporte.quaternion.copy(cam.quaternion);

    this.leerSimulacion();
    this.mover(dt, cam);
    this.componer(dt);
    this.escena.updateMatrixWorld(true);
    this.camara.updateMatrixWorld(true);
    this.luces(cam);
    this.iluminar(dt, cam);
    this.fogonazo?.cuadro();
    this.pulso *= Math.exp(-16 * dt);
    const u = this.uniformes;
    u.uPulso.value = 1 + 2.2 * this.pulso;
    const c = this.contador!;
    const parpadeo = c.rojo ? (Math.sin(tiempo * Math.PI * 2 * 2.5) > 0 ? 1 : 0.12) : 1;
    u.uBrilloContador.value = 1.6 * parpadeo;
  }

  private leerSimulacion(): void {
    const a = this.partida?.arsenal.actual ?? null;
    this.armaActual = a?.datos.id ?? null;
    const antes = this.pRecarga;
    if (a && a.estado === 'recargando') {
      // sincronizada con la simulación (el progreso sale de su temporizador)
      // hora de inicio deducida del progreso de la simulación (el evento llega sin hora)
      const t0 = this.tiempo - a.progresoRecarga * a.datos.tiempoRecarga;
      this.t0Recarga = !this.recargando || Number.isNaN(this.t0Recarga) ? t0 : Math.min(this.t0Recarga, t0);
      this.recargando = true;
      this.durRecarga = a.datos.tiempoRecarga;
      this.pRecarga = Math.max(a.progresoRecarga, Math.min(0.999, (this.tiempo - this.t0Recarga) / this.durRecarga));
    } else if (this.recargando) {
      // la simulación ya terminó: se completa la animación con el mismo reloj
      this.pRecarga = Number.isNaN(this.t0Recarga) ? 1 : Math.max(this.pRecarga, (this.tiempo - this.t0Recarga) / this.durRecarga);
      if (this.pRecarga >= 1 || !a) {
        this.recargando = false;
        this.pRecarga = 0;
      }
    }
    if (this.recargando) {
      const T = TIEMPOS_RECARGA;
      const cruza = (x: number) => antes < x && this.pRecarga >= x;
      if (cruza(T.dentro)) { this.sacudida.golpe(0.012); this.kickRX.golpe(0.025); }
      if (cruza(T.palancaDelante)) { this.sacudida.golpe(0.006); this.kickZ.golpe(-0.006); this.kickRZ.golpe(0.02); }
    }
    if (this.cambio) {
      this.pCambio = (this.tiempo - this.cambio.t0) / this.cambio.dur;
      if (this.pCambio >= 1) { this.cambio = null; this.pCambio = 0; }
    }
    // Contador: munición del arma actual (sin partida, el cargador lleno del fusil).
    const fuera = this.recargando && this.pRecarga > TIEMPOS_RECARGA.fuera && this.pRecarga < TIEMPOS_RECARGA.dentro;
    if (a) this.contador!.mostrar(a.cargador, a.capacidad, a.datos.reservaInfinita, fuera);
    else this.contador!.mostrar(ARMAS.fusil.cargador, ARMAS.fusil.cargador, false, false);
  }

  private mover(dt: number, cam: THREE.PerspectiveCamera): void {
    const j = this.jugador;
    const p = j.pos;
    if (this.posPrev && dt > 0) {
      const dx = p[0] - this.posPrev[0], dy = p[1] - this.posPrev[1], dz = p[2] - this.posPrev[2];
      const d = Math.hypot(dx, dz);
      if (d < 1.5 && Math.abs(dy) < 1.5) {
        if (j.enSuelo) this.fase += d * PASOS_POR_METRO * Math.PI * 2;
        this.vy = suavizar(this.vy, dy / dt, dt, 25);
      } else this.vy = 0; // teletransporte
    }
    this.posPrev = [p[0], p[1], p[2]];
    // Aterrizaje: el arma cae con el golpe y rebota.
    if (j.enSuelo && !this.enSueloPrev && this.vyAire < -1.5) {
      this.vert.golpe(-limitar(-this.vyAire * 0.005, 0, 0.04));
      this.kickRX.golpe(-limitar(-this.vyAire * 0.004, 0, 0.03));
    }
    this.vyAire = j.enSuelo ? 0 : Math.min(this.vyAire, this.vy);
    this.enSueloPrev = j.enSuelo;
    this.intensidad = suavizar(this.intensidad, j.enSuelo ? Math.min(1.7, j.vel / VEL_ANDAR) : 0, dt, 8);
    this.carrera = suavizar(this.carrera, j.corriendo && j.vel > 1 ? 1 : 0, dt, 7);
    this.agachado = suavizar(this.agachado, j.agachado ? 1 : 0, dt, 8);
    // En el aire el arma se queda atrás: sube al caer y baja al subir.
    this.vert.paso(dt, j.enSuelo ? 0 : limitar(-this.vy * 0.004, -0.025, 0.025));

    // Retraso al girar: el arma conserva parte de su orientación anterior y el muelle la trae.
    if (this.yawPrev !== null) {
      const dyaw = envolver(j.yaw - this.yawPrev), dpitch = j.pitch - this.pitchPrev;
      if (Math.abs(dyaw) < 0.6) this.lagY.x = limitar(this.lagY.x - dyaw * 0.45, -0.1, 0.1);
      if (Math.abs(dpitch) < 0.6) this.lagX.x = limitar(this.lagX.x - dpitch * 0.45, -0.08, 0.08);
    }
    this.yawPrev = j.yaw;
    this.pitchPrev = j.pitch;
    this.lagY.paso(dt);
    this.lagX.paso(dt);
    for (const m of [this.kickZ, this.kickY, this.kickRX, this.kickRY, this.kickRZ, this.sacudida, this.palancaDisparo]) m.paso(dt);

    // Pared delante: el arma se recoge en vez de meterse en ella.
    let objetivo = 0;
    if (this.mallasNivel.length) {
      cam.getWorldDirection(this.v);
      this.rayoPared.set(cam.position, this.v);
      this.rayoPared.far = this.alcanceBoca + 0.25;
      const hit = this.rayoPared.intersectObjects(this.mallasNivel, false)[0];
      this.distPared = hit ? hit.distance : Infinity;
      if (hit) objetivo = limitar((this.alcanceBoca + 0.15 - hit.distance) / 0.5, 0, 1);
    }
    this.pared = suavizar(this.pared, objetivo, dt, 10);
  }
  private vyAire = 0;
  private distPared = Infinity;

  private componer(dt: number): void {
    const P = { x: 0, y: 0, z: 0, rx: 0, ry: 0, rz: 0 };
    const t = this.tiempo;
    // Balanceo ligado a la zancada (la cámara ya se balancea; el arma añade su propio vaivén).
    const s = Math.sin(this.fase), ia = this.intensidad * (1 + 0.4 * this.carrera);
    P.x += 0.008 * s * ia;
    P.y += (-0.010 * Math.abs(s) + 0.005) * ia;
    P.rz += 0.016 * s * ia;
    P.rx += 0.008 * Math.cos(2 * this.fase) * ia;
    // Respiración en reposo.
    const quieto = 1 - Math.min(1, this.intensidad);
    P.y += 0.0016 * Math.sin(t * 1.7) * quieto;
    P.rx += 0.003 * Math.sin(t * 1.7 + 0.6) * quieto;
    // Carrera: el arma baja y se cruza.
    const c = this.carrera;
    P.x += 0.015 * c; P.y += -0.05 * c; P.z += 0.02 * c;
    P.rx += -0.3 * c; P.ry += 0.45 * c; P.rz += 0.25 * c;
    // Agachado: un leve canteo.
    P.rz += -0.05 * this.agachado; P.x += -0.006 * this.agachado;
    // Retraso al girar.
    P.ry += this.lagY.x; P.rx += this.lagX.x;
    P.x += -this.lagY.x * 0.12; P.y += this.lagX.x * 0.1;
    // Salto y aterrizaje.
    P.y += this.vert.x; P.rx += this.vert.x * 0.8;
    // Retroceso.
    P.z += this.kickZ.x; P.y += this.kickY.x + this.sacudida.x;
    P.rx += this.kickRX.x; P.ry += this.kickRY.x; P.rz += this.kickRZ.x;
    // Pared.
    const w = this.pared;
    // Pegada a la pared: se recoge un poco, baja y apunta arriba y hacia fuera.
    P.z += 0.06 * w; P.y += -0.07 * w; P.x += 0.015 * w;
    P.rx += 0.5 * w; P.ry += -0.2 * w; P.rz += -0.2 * w;

    let cargador = 0, visible = true, palanca = 0;
    if (this.recargando) {
      const r = poseRecarga(this.pRecarga, this.datos!.partes.cargador.recorrido_m);
      P.x += r.x; P.y += r.y; P.z += r.z; P.rx += r.rx; P.ry += r.ry; P.rz += r.rz;
      cargador = r.cargador; visible = r.cargadorVisible; palanca = r.palanca;
    }
    if (this.cambio) {
      const r = poseCambio(this.pCambio);
      P.x += r.x; P.y += r.y; P.z += r.z; P.rx += r.rx; P.ry += r.ry; P.rz += r.rz;
    }

    this.anim.position.set(this.mano.x + P.x, this.mano.y + P.y, this.mano.z + P.z);
    this.e.set(P.rx, P.ry, P.rz, 'YXZ');
    this.anim.quaternion.setFromEuler(this.e);

    const d = this.datos!.partes;
    if (this.cargadorNodo) {
      this.cargadorNodo.position.copy(this.reposo.cargador).addScaledVector(this.extraccion, cargador);
      this.cargadorNodo.visible = visible;
    }
    palanca = Math.max(palanca, limitar(this.palancaDisparo.x, 0, 1));
    if (this.palancaNodo) this.palancaNodo.position.copy(this.reposo.palanca).addScaledVector(this.ejePalanca, d.palanca.recorrido_m * palanca);
    const apretado = t - this.tDisparo < 0.07 && this.tDisparo >= 0 ? 1 : 0;
    this.gatillo = apretado ? 1 : suavizar(this.gatillo, 0, dt, 18);
    if (this.gatilloNodo) this.gatilloNodo.quaternion.setFromAxisAngle(this.ejeGatillo, THREE.MathUtils.degToRad(d.gatillo.giro_grados) * this.gatillo);
    this.ultimo = { ...P, cargador, cargadorVisible: visible, palanca };
  }

  private luces(cam: THREE.PerspectiveCamera): void {
    const k = this.tDisparo >= 0 ? limitar(1 - (this.tiempo - this.tDisparo) / DURACION_LUZ, 0, 1) : 0;
    if (this.bocaNodo) this.bocaNodo.getWorldPosition(this.v);
    else this.v.set(0, 0, -0.6).applyQuaternion(cam.quaternion);
    // En el arma, una luz analítica justo en la boca (espacio de su cámara); en la escena, la luz
    // compartida en la boca real (ojos + desfase).
    const u = this.uniformes!;
    const activa = !this.bajo && k > 0;
    u.uFogonazoPos.value.copy(this.v).applyMatrix4(this.camara.matrixWorldInverse);
    u.uFogonazo.value.copy(COLOR_FOGONAZO).multiplyScalar(activa ? LUZ_ARMA * k : 0);
    this.v.add(cam.position);
    this.luzFogonazo = this.compartida.pedir('fogonazo', this.v, COLOR_FOGONAZO, activa ? LUZ_ESCENA * k : 0, ALCANCE_ESCENA) ? LUZ_ESCENA * k : 0;
    // Exposición propia de la pasada (también el fogonazo, que no pasa por el material del arma).
    const e = EXPOSICION_REF / Math.max(1e-3, this.vista.exposicion);
    u.uExposicion.value = e;
    this.fogonazo?.exposicion(e);
  }

  private iluminar(dt: number, cam: THREE.PerspectiveCamera): void {
    const u = this.uniformes!;
    const sondas = this.vista.nivelCargado?.sondas ?? [];
    const p = this.v.set(0.1, -0.25, -0.3).applyQuaternion(cam.quaternion).add(cam.position);
    // Sonda más cercana (la que contiene el punto, o la de captura más próxima).
    let mejor = -1, dMejor = Infinity;
    sondas.forEach((s, i) => {
      const dentro = p.x >= s.caja.min[0] && p.x <= s.caja.max[0] && p.z >= s.caja.min[2] && p.z <= s.caja.max[2];
      const d = (dentro ? 0 : 100) + Math.hypot(p.x - s.pos[0], p.z - s.pos[2]);
      if (d < dMejor) { dMejor = d; mejor = i; }
    });
    if (mejor !== this.sonda) {
      this.sonda = mejor;
      if (!this.bajo && mejor >= 0) for (const m of this.materiales) m.envMap = this.mapaSonda(mejor);
    }
    const f = dt > 0 ? 1 - Math.exp(-6 * dt) : 1;
    if (this.luz && mejor >= 0 && this.refSondas[mejor]) {
      const m = this.luz.muestra(p);
      tinte(m.media, this.refSondas[mejor].media, this.tinteObjetivo);
      // La baliza gira y pulsa: su luz roja no está en el lightmap (es dinámica).
      const emerg = this.nivel.luces.find((l) => l.tipo === 'emergencia');
      if (emerg) {
        const d2 = (p.x - emerg.pos[0]) ** 2 + (p.y - emerg.pos[1]) ** 2 + (p.z - emerg.pos[2]) ** 2;
        const k = d2 < 90 ? (0.35 * baliza(this.tiempo).pulso) / (1 + d2 * 0.12) * (1 - d2 / 90) : 0;
        this.tinteObjetivo.r += k * emerg.color[0];
        this.tinteObjetivo.g += k * emerg.color[1];
        this.tinteObjetivo.b += k * emerg.color[2];
      }
      this.hemi.color.lerp(new THREE.Color(m.arriba.r * Math.PI, m.arriba.g * Math.PI, m.arriba.b * Math.PI), f);
      this.hemi.groundColor.lerp(new THREE.Color(m.abajo.r * Math.PI, m.abajo.g * Math.PI, m.abajo.b * Math.PI), f);
    } else {
      this.tinteObjetivo.setRGB(1, 1, 1);
      this.hemi.color.setRGB(0.6, 0.65, 0.7);
      this.hemi.groundColor.setRGB(0.15, 0.15, 0.16);
    }
    if (this.bajo) u.uTinte.value.setRGB(1, 1, 1);
    else u.uTinte.value.lerp(this.tinteObjetivo, f);
    // El relleno de la referencia sigue la luz de la zona (en la penumbra no hay de dónde salga).
    u.uRellenoPos.value.copy(this.rellenoCam);
    u.uRelleno.value.copy(RELLENO).multiply(this.bajo ? this.hemiTinte() : u.uTinte.value);
  }

  /** Tinte equivalente en calidad baja (sin muestreo por sonda): el brillo de la luz hemisférica. */
  private hemiTinte(): THREE.Color {
    const l = (0.2126 * this.hemi.color.r + 0.7152 * this.hemi.color.g + 0.0722 * this.hemi.color.b) / Math.PI;
    return this.tmpColor.setRGB(1, 1, 1).multiplyScalar(limitar(l / 0.25, 0.1, 1.5));
  }
  private readonly tmpColor = new THREE.Color();

  /**
   * Boca del arma en el mundo vista desde la cámara principal (`out`): el punto de la escena que cae
   * en pantalla sobre la boca dibujada (el arma tiene su propio campo de visión) y a su misma
   * profundidad. Para que las trazadoras salgan de ella. Devuelve false sin modelo.
   */
  bocaEnMundo(cam: THREE.PerspectiveCamera, out: THREE.Vector3): boolean {
    if (!this.bocaNodo || !this.datos) return false;
    this.bocaNodo.getWorldPosition(out).applyMatrix4(this.camara.matrixWorldInverse);
    const z = out.z;
    if (!(z < -0.01)) return false;
    out.applyMatrix4(this.camara.projectionMatrix); // NDC en la pasada del arma
    const ndcZ = this.v.set(0, 0, z).applyMatrix4(cam.projectionMatrix).z;
    out.z = ndcZ;
    out.applyMatrix4(cam.projectionMatrixInverse).applyMatrix4(cam.matrixWorld);
    return Number.isFinite(out.x + out.y + out.z);
  }

  // ───────────────────────────── lab ─────────────────────────────

  estado(): EstadoArmaVista {
    const d = this.datos;
    const u = this.uniformes;
    const pantalla = { x0: 0, y0: 0, x1: 0, y1: 0 };
    const raiz = this.modelo.children[0];
    if (d && raiz) {
      let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
      const v = new THREE.Vector3();
      for (let i = 0; i < 8; i++) {
        v.set(i & 1 ? d.caja.max[0] : d.caja.min[0], i & 2 ? d.caja.max[1] : d.caja.min[1], i & 4 ? d.caja.max[2] : d.caja.min[2]);
        const fusil = raiz.getObjectByName('fusil') ?? raiz;
        v.applyMatrix4(fusil.matrixWorld).applyMatrix4(this.camara.matrixWorldInverse);
        if (v.z > -0.06) v.z = -0.06; // la culata queda detrás de los ojos: se lleva al plano cercano
        v.applyMatrix4(this.camara.projectionMatrix);
        const sx = (v.x + 1) / 2, sy = (1 - v.y) / 2;
        x0 = Math.min(x0, sx); x1 = Math.max(x1, sx); y0 = Math.min(y0, sy); y1 = Math.max(y1, sy);
      }
      const c = (x: number) => limitar(x, -1, 2);
      Object.assign(pantalla, { x0: c(x0), y0: c(y0), x1: c(x1), y1: c(y1) });
    }
    const t = u?.uTinte.value ?? new THREE.Color(1, 1, 1);
    const fase = this.recargando ? 'recarga' : this.cambio ? 'cambio' : 'normal';
    return {
      cargado: !!d,
      error: this.error,
      arma: this.armaActual,
      modelo: 'fusil',
      visible: !!d && this.vista.info().llamadasArma > 0,
      pantalla,
      retroceso: {
        pos: Math.hypot(this.kickZ.x, this.kickY.x),
        giro: Math.hypot(this.kickRX.x, this.kickRY.x, this.kickRZ.x),
      },
      fogonazo: !!this.fogonazo?.malla.visible,
      fogonazos: this.fogonazo?.cuenta ?? 0,
      luzFogonazo: this.luzFogonazo,
      luzFogonazoActiva: this.compartida.disponible,
      luces: contarLuces(this.compartida.luz.parent, this.escena),
      exposicion: u?.uExposicion.value ?? 1,
      entornoReferencia: !!this.materiales[0]?.envMap && this.recortadas.includes(this.materiales[0].envMap),
      cargador: this.ultimo.cargador,
      cargadorVisible: this.ultimo.cargadorVisible,
      palanca: this.ultimo.palanca,
      gatillo: this.gatillo,
      fase,
      progreso: fase === 'recarga' ? this.pRecarga : fase === 'cambio' ? this.pCambio : 0,
      contador: this.contador?.texto ?? '',
      contadorRojo: this.contador?.rojo ?? false,
      contadorRepintados: this.contador?.repintados ?? 0,
      tinte: [t.r, t.g, t.b],
      luz: 0.2126 * t.r + 0.7152 * t.g + 0.0722 * t.b,
      sonda: this.sonda,
      reflejos: !!this.materiales[0]?.envMap,
      pared: this.pared,
      distanciaPared: this.distPared,
      alcanceBoca: this.alcanceBoca,
      pulso: u?.uPulso.value ?? 1,
      pose: { x: this.ultimo.x, y: this.ultimo.y, z: this.ultimo.z, rx: this.ultimo.rx, ry: this.ultimo.ry, rz: this.ultimo.rz },
      triangulos: this.triangulos,
      bytes: this.bytes,
    };
  }
}
