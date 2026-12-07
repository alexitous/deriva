// Arma en primera persona: el fusil «Cerbero» dibujado en su propia pasada encima de la escena,
// con su campo de visión fijo, encuadrado como el render de referencia de Blender, iluminado por la
// luz del sitio en el que está el jugador, y animado por código (balanceo, retraso al girar, saltos,
// carrera, pared, retroceso, fogonazo, recarga, cambio de arma y contador).
//
// Luz (H1.10): la misma que la del nivel y con la misma exposición y tone mapping (la pasada del
// arma se dibuja en el mismo búfer lineal que la escena, antes de la pasada final).
// - Difusa: el cubo ambiente del sitio (`arma/ambiente.ts`, `arma/luz.ts`): rebotes del lightmap ×
//   albedo de las superficies alrededor + luminarias como emisores de área con su sombra + la
//   averiada con su parpadeo + el foco giratorio de la baliza + el rebote de la linterna en lo que
//   alumbra. La parte fija se suaviza en el tiempo; el parpadeo y la baliza van al instante, como en
//   el nivel.
// - Especular: las sondas del nivel (HDR en alta) con su paralaje y su normalización con la luz
//   local, fundiendo las dos de más peso como el nivel (`arma/material.ts`).
// - Lectura en la oscuridad total: `RADIANCIA_MINIMA`, un entorno que nunca es negro del todo.
// La linterna va montada en el arma: no la ilumina directamente, solo con su rebote.
// La pistola y la escopeta aún no tienen modelo: con ellas se muestra el mismo fusil.

import * as THREE from 'three';
import type { DatosNivel, Vec3 } from '../nivel/tipos';
import type { EventoPartida, Partida } from '../sim/partida';
import type { ArmaId } from '../sim/datos/armas';
import { ARMAS } from '../sim/datos/armas';
import { Azar } from '../sim/azar';
import { PASOS_POR_METRO, VEL_ANDAR } from '../jugador/movimiento';
import type { Vista } from './vista';
import { baliza, factorAveriada } from './parpadeo';
import { poseCambio, poseRecarga, TIEMPOS_RECARGA, type PoseArma } from './arma/animacion';
import { Contador } from './arma/contador';
import { cargarFusil, type DatosFusil } from './arma/datos';
import { poseBase, proyeccion } from './arma/encuadre';
import { Fogonazo } from './arma/fogonazo';
import { albedoTextura, LuzLocal } from './arma/luz';
import { impactoVacio, RejillaRayos, type Impacto } from './arma/rayos';
import {
  acercarCubo, cuboVacio, foco, luminancia, luminanciasCubo, mediaCubo, sumarDireccional, type Cubo, type RGB,
} from './arma/ambiente';
import { crearUniformes, materialCristal, materialFusil, type UniformesArma } from './arma/material';
import { contarLuces, luzCompartida, type LuzCompartida } from './arma/luzCompartida';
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
  /** Multiplicador de exposición propio de la pasada del arma: 1 (la misma que la escena). */
  exposicion: number;
  /** Si los reflejos vienen de las sondas del nivel (las mismas que ve la escena). */
  entornoNivel: boolean;
  /** Cubo ambiente: luminancia de la irradiancia hacia +x, −x, +y, −y, +z, −z. */
  irradiancia: number[];
  /** Cubo estimado / cubo de la sonda en el punto de captura de cada sonda (luminancia media). */
  calibracion: number[];
  /** Rayos de muestreo lanzados y su coste total (ms). */
  rayos: number;
  msLuz: number;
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
  /** Irradiancia media alrededor del arma (RGB) y su luminancia. */
  tinte: [number, number, number];
  luz: number;
  /** Sonda principal de los reflejos y peso de la segunda. */
  sonda: number;
  pesoSonda: number;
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
  /**
   * Carga (H5.2): paso en curso (`listo` al acabar), intentos, si se usó el camino de reserva y
   * milisegundos de cada paso (`json`, `descarga`, `montar`, `precompilar`, `luz`).
   */
  carga: { fase: string; intentos: number; reserva: boolean; pasos: Record<string, number> };
}

/** Alejamiento extra respecto a la cámara de referencia (m): en el móvil el arma no debe tapar tanto. */
const ALEJAR = 0.04;
const BAJAR = 0.012;
/**
 * Intensidad emisiva respecto a la del JSON (3): el azul más vivo del atlas (0,04, 0,33, 1,0) queda en
 * radiancia 1,2, que con la exposición 2 y AgX se ve azul saturado y apenas pasa del umbral del bloom
 * (0,9). Con la del JSON era 3,0 y se quemaba a blanco.
 */
const EMISIVO_BASE = 0.4;
/** Luz del fogonazo en la escena (candelas, alcance) y sobre el propio arma. */
const LUZ_ESCENA = 35;
const ALCANCE_ESCENA = 8;
const LUZ_ARMA = 6;
/**
 * Radiancia mínima del entorno del arma (lineal, unidades del lightmap). Es el único realce que no
 * sale de la escena: en el rincón más negro el fusil recibe como si le rodearan superficies de
 * radiancia 0,05 (≈ un panel gris a un 2 % de la luz de la sala, frío como las pantallas). En el
 * metal, el Fresnel la convierte en un filo en los bordes y la silueta se lee; en el difuso negro
 * (albedo ≈ 0,04) no se nota. A plena luz es un 2 % de lo que recibe.
 */
const RADIANCIA_MINIMA = new THREE.Color(0.042, 0.05, 0.06);
/**
 * Fracción de la suciedad de huecos del atlas que se deja en el metal. El horneado ensucia todo lo que
 * tiene oclusión (el 60 % del metal, con AO medio 0,58) y lo deja a rugosidad 0,75 y metal 0,35: con
 * la luz real de las luminarias ese metal sucio es un velo gris satinado. Con un tercio vuelve a la
 * rugosidad de diseño del pavonado (0,42; 0,26 en los cantos gastados) salvo en los huecos.
 */
const SUCIEDAD_METAL = 0.35;
/** Brillo de los quads del fogonazo (el que tenían con la exposición propia antigua, ×0,75). */
const BRILLO_FOGONAZO = 0.75;
/** Tiempo de respuesta de la luz fija del sitio al moverse, s. */
const RESPUESTA_LUZ = 0.15;
/** Punto de muestreo de la luz, en ejes de la cámara (sobre el cajón de mecanismos). */
const PUNTO_LUZ = new THREE.Vector3(0.1, -0.25, -0.3);
/**
 * Linterna (copia de `luces.ts`): intensidad en candelas, desfase desde los ojos y ángulo sólido
 * efectivo del haz (∫ galleta × penumbra dΩ ≈ 0,2 sr para un cono de 0,5 rad con penumbra completa).
 * Su rebote: E = albedo · I · Ω / (π d²), desde la dirección en que mira el jugador.
 */
const LINTERNA_CD = 110;
const LINTERNA_OMEGA = 0.2;
const COLOR_LINTERNA: RGB = [1, 0xf0 / 255, 0xdc / 255].map((c) => c ** 2.2) as RGB;
/** Baliza (copia de `luces.ts`): foco de 5 cd, alcance 5,5 m, 0,7 rad y penumbra 0,8, girando. */
const BALIZA = { intensidad: 5, alcance: 5.5, angulo: 0.7, penumbra: 0.8, adelanto: 0.12 };
const DURACION_LUZ = 0.06;
/** Trabajo seguido como mucho al preparar la luz del sitio en la carga, ms (luego cede el hilo). */
const TROZO_MS = 8;
/** Tiempo máximo de un intento de carga del arma; si se pasa, se reintenta por el camino de reserva. */
const LIMITE_CARGA_MS = 25000;
/** Rayos de la luz del sitio por fotograma al entrar en una celda nueva (el resto, en los siguientes). */
const RAYOS_POR_CUADRO = 8;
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
  private luz: LuzLocal | null = null;
  /** Cubo ambiente: parte fija suavizada, su objetivo y el total que va al sombreador. */
  private readonly cuboFijo = cuboVacio();
  private readonly cuboObjetivo = cuboVacio();
  private readonly cubo = cuboVacio();
  private cuboListo = false;
  private calibracion: number[] = [];
  private sonda = -1;
  private pesoSonda = 0;
  /** Último impacto de la visual contra el nivel (pared delante y rebote de la linterna). */
  private impacto: Impacto | null = null;
  private readonly impactoVisual = impactoVacio();
  private bajo: boolean | null = null;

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
    this.escena.add(this.soporte);
    this.camara.matrixAutoUpdate = true;
    // (se crea aquí, antes de registrar el `actualizar` del arma: su gancho de inicio va primero)
    this.compartida = luzCompartida(vista);
  }

  /** Carga: paso en curso, intentos, camino de reserva y milisegundos de cada paso. */
  readonly carga = { fase: 'sin empezar', intentos: 0, reserva: false, pasos: {} as Record<string, number> };
  /** La luz del sitio se prepara después de mostrar el arma (en tiempo muerto, no en un fotograma). */
  private luzAplazada = false;

  /**
   * Descarga el modelo y sus texturas (`base` = carpeta `armas/`). No lanza: anota el error.
   * Si un intento falla o no termina en `LIMITE_CARGA_MS`, se repite por el camino de reserva
   * (imágenes decodificadas con `<img>`, GLB descargado entero). El arma se ve en cuanto está montada;
   * la luz del sitio (rayos contra el nivel y lightmap) se prepara justo después, fuera del fotograma.
   */
  async cargar(base: string): Promise<void> {
    const c = this.carga;
    const pasos = c.pasos;
    const ceder = () => new Promise<void>((r) => setTimeout(r, 0));
    // Primer intento por el camino normal; si falla o no ha acabado en `LIMITE_CARGA_MS`, se lanza el
    // de reserva sin abandonar el primero: vale el que termine antes.
    const intento = (reserva: boolean) => {
      c.intentos++;
      return cargarFusil(base, this.vista.gl, {
        reserva,
        fase: (nombre, ms) => { c.fase = nombre; if (ms > 0) pasos[reserva ? `${nombre} (reserva)` : nombre] = ms; },
      });
    };
    let f: Awaited<ReturnType<typeof cargarFusil>> | null = null;
    const errores: string[] = [];
    const texto = (e: unknown) => (e instanceof Error ? e.message : String(e));
    const primero = intento(false);
    let reloj: ReturnType<typeof setTimeout> | undefined;
    try {
      f = await Promise.race([primero, new Promise<never>((_, mal) => {
        reloj = setTimeout(() => mal(new Error(`tiempo agotado (${LIMITE_CARGA_MS / 1000} s) en «${c.fase}»`)), LIMITE_CARGA_MS);
      })]);
    } catch (e) {
      errores.push(texto(e));
      console.warn('Arma: el primer intento de carga no ha terminado; se prueba el camino de reserva', e);
      c.reserva = true;
      const segundo = intento(true);
      // el primero puede acabar aún: vale cualquiera que lo consiga
      f = await new Promise<typeof f>((ok) => {
        let pendientes = 2;
        const mal = (err: unknown) => { errores.push(texto(err)); if (--pendientes === 0) ok(null); };
        primero.then(ok, mal);
        segundo.then(ok, mal);
      });
    } finally {
      clearTimeout(reloj);
    }
    if (!f) {
      c.fase = 'error';
      this.error = [...new Set(errores)].join(' · ');
      console.error('No se pudo cargar el arma:', this.error);
      return;
    }
    try {
      this.luzAplazada = true;
      let t0 = performance.now();
      c.fase = 'montar';
      this.montar(f.datos, f.escena, f.texturas);
      pasos.montar = performance.now() - t0;
      this.bytes = f.bytes;
      this.vista.superponer({ escena: this.escena, camara: this.camara });
      this.aplicarCalidad(true);
      t0 = performance.now();
      c.fase = 'precompilar';
      this.vista.precompilar();
      pasos.precompilar = performance.now() - t0;
      this.error = null;
      // la luz del sitio, por pasos y cediendo el hilo entre ellos
      c.fase = 'luz';
      await ceder();
      await this.prepararLuz(ceder);
    } catch (e) {
      this.error = texto(e);
      console.error('No se pudo montar el arma:', e);
    }
    this.luzAplazada = false;
    if (this.datos) this.aplicarCalidad(true);
    c.fase = this.datos ? 'listo' : 'error';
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

    this.fogonazo.exposicion(BRILLO_FOGONAZO);
    u.uSuciedadMetal.value = SUCIEDAD_METAL;
    const base = poseBase(ALEJAR, BAJAR);
    const esc = new THREE.Vector3();
    base.decompose(this.mano, this.modelo.quaternion, esc);
    this.alcanceBoca = -new THREE.Vector3(...datos.puntos.boca).applyMatrix4(base).z;
    this.modelo.add(gltf);
    this.uniformes = u;
    this.datos = datos;
  }

  /** Triángulos del nivel para los rayos (pared delante, luz del sitio, linterna). */
  private rejilla: RejillaRayos | null = null;
  /** Nivel para el que se preparó la luz (el arma puede cargar antes que el nivel). */
  private nivelPreparado: unknown = null;

  /** Mapa de reflejos de la sonda `i` del nivel (el mismo que usa la escena). */
  private mapaSonda(i: number): THREE.Texture | null {
    return this.vista.nivelCargado?.sondas[i]?.mapa ?? null;
  }

  /**
   * Luz del sitio: triángulos del nivel para los rayos, albedo de cada material, lightmap legible y
   * calibración con las sondas. Con `pausa`, cede el hilo entre paso y paso (en la carga: ninguno
   * bloquea el hilo tanto como todos juntos) y apunta lo que tarda cada uno en `carga.pasos`; sin ella
   * (el nivel ha cambiado), se hace de una vez.
   */
  private async prepararLuz(pausa?: () => Promise<void>): Promise<void> {
    const n = this.vista.nivelCargado;
    if (!n || n === this.nivelPreparado) return;
    this.nivelPreparado = n;
    const pasos = this.carga.pasos;
    let t0 = performance.now();
    const fin = (nombre: string) => { pasos[nombre] = performance.now() - t0; };
    n.grupo.updateMatrixWorld(true);
    // Sin las luminarias (su luz va aparte, analítica) ni las pantallas.
    const mallas = n.mallas.filter((m) => {
      const nombre = (m.material as THREE.Material).name;
      return !nombre.startsWith('luz_') && nombre !== 'pantalla';
    });
    // (los atributos pueden venir cuantizados o normalizados: se leen con getComponent, que los decodifica)
    const plano = (at: THREE.BufferAttribute | THREE.InterleavedBufferAttribute | undefined, n: number): Float32Array | null => {
      if (!at) return null;
      const out = new Float32Array(at.count * n);
      for (let i = 0; i < at.count; i++) for (let c = 0; c < n; c++) out[i * n + c] = at.getComponent(i, c);
      return out;
    };
    // (con `pausa`, cede el hilo cada TROZO_MS de trabajo seguido; el tiempo apuntado no cuenta las esperas)
    let trozo = performance.now(), activo = 0;
    const cortar = async () => {
      if (!pausa || performance.now() - trozo < TROZO_MS) return;
      activo += performance.now() - t0;
      await pausa();
      t0 = trozo = performance.now();
    };
    const geos: ConstructorParameters<typeof RejillaRayos>[0][number][] = [];
    for (const m of mallas) {
      await cortar();
      const g = m.geometry;
      geos.push({
        posiciones: plano(g.getAttribute('position'), 3)!,
        indices: g.index?.array ?? null,
        matriz: m.matrixWorld.elements,
        uv1: plano(g.getAttribute('uv1'), 2),
        color: plano(g.getAttribute('color'), 3),
        tamColor: 3,
      });
    }
    pasos['luz.geometria'] = activo + performance.now() - t0;
    if (pausa) await pausa();
    t0 = performance.now();
    this.rejilla = new RejillaRayos(geos);
    fin('luz.rejilla');
    if (pausa) await pausa();
    t0 = performance.now();
    // albedo medio de cada material (media de su textura de color × su color), para la luz que rebota
    const porMaterial = new Map<THREE.Material, RGB | null>();
    const albedos: (RGB | null)[] = [];
    trozo = performance.now(); activo = 0;
    for (const m of mallas) {
      const mat = m.material as THREE.MeshStandardMaterial;
      if (!porMaterial.has(mat)) {
        await cortar();
        const img = mat.map?.image as (CanvasImageSource & { width: number; height: number }) | undefined;
        const a = img && img.width ? albedoTextura(img) : null;
        porMaterial.set(mat, a && [a[0] * mat.color.r, a[1] * mat.color.g, a[2] * mat.color.b]);
      }
      albedos.push(porMaterial.get(mat) ?? null);
    }
    pasos['luz.albedos'] = activo + performance.now() - t0;
    const lm = [...n.materiales.values()].find((m) => m.lightMap?.image)?.lightMap?.image as
      (CanvasImageSource & { width: number; height: number }) | undefined;
    if (!lm) return;
    if (pausa) await pausa();
    try {
      t0 = performance.now();
      const luz = new LuzLocal(this.rejilla, albedos, lm, this.nivel.lightmap?.k ?? 1, this.nivel.luces);
      fin('luz.lightmap');
      // Comprobación: cubo estimado frente al medido en el panorama de cada sonda (en su punto de captura).
      const calibracion: number[] = [];
      let ms = 0;
      for (const s of n.sondas) {
        if (pausa) await pausa();
        t0 = performance.now();
        const m = luz.muestra(new THREE.Vector3(...s.pos));
        const l = [m.indirecta, m.directa, m.averiada].map(luminanciasCubo);
        const a = [0, 1, 2, 3, 4, 5].reduce((x, i) => x + l[0][i] + l[1][i] + l[2][i], 0);
        const b = s.cubo.reduce((x, y) => x + y, 0);
        calibracion.push(b > 0 ? a / b : 0);
        ms += performance.now() - t0;
      }
      pasos['luz.calibracion'] = ms;
      this.calibracion = calibracion;
      this.luz = luz;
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
    // la luz se suaviza con el tiempo real (tras un salto del reloj ya ha llegado); la animación, con
    // pasos de 0,1 s como mucho
    this.dtLuz = this.tAnterior === null ? Infinity : Math.max(0, tiempo - this.tAnterior);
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
    if (!this.luzAplazada && this.vista.nivelCargado !== this.nivelPreparado) {
      void this.prepararLuz();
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
    this.iluminar(cam);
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
    if (!this.posPrev) this.posPrev = [0, 0, 0];
    this.posPrev[0] = p[0]; this.posPrev[1] = p[1]; this.posPrev[2] = p[2];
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
    for (const m of this.muellesRetroceso) m.paso(dt);

    // Pared delante: el arma se recoge en vez de meterse en ella.
    let objetivo = 0;
    this.impacto = null;
    if (this.rejilla) {
      cam.getWorldDirection(this.v);
      // con la linterna encendida el rayo llega hasta donde alumbra (su rebote ilumina el arma)
      const far = this.vista.linterna() ? 22 : this.alcanceBoca + 0.25;
      const p = cam.position;
      const hit = this.rejilla.rayo(p.x, p.y, p.z, this.v.x, this.v.y, this.v.z, far, this.impactoVisual);
      this.impacto = hit;
      this.distPared = hit && hit.t <= this.alcanceBoca + 0.25 ? hit.t : Infinity;
      if (hit) objetivo = limitar((this.alcanceBoca + 0.15 - hit.t) / 0.5, 0, 1);
    }
    this.pared = suavizar(this.pared, objetivo, dt, 10);
  }
  private vyAire = 0;
  private distPared = Infinity;
  private readonly muellesRetroceso = [this.kickZ, this.kickY, this.kickRX, this.kickRY, this.kickRZ, this.sacudida, this.palancaDisparo];
  /** Pose del fotograma (se reutiliza). */
  private readonly P = { x: 0, y: 0, z: 0, rx: 0, ry: 0, rz: 0 };

  private componer(dt: number): void {
    const P = this.P;
    P.x = P.y = P.z = P.rx = P.ry = P.rz = 0;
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
    const u = this.ultimo;
    u.x = P.x; u.y = P.y; u.z = P.z; u.rx = P.rx; u.ry = P.ry; u.rz = P.rz;
    u.cargador = cargador; u.cargadorVisible = visible; u.palanca = palanca;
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
  }

  private iluminar(cam: THREE.PerspectiveCamera): void {
    const u = this.uniformes!;
    const n = this.vista.nivelCargado;
    const sondas = n?.sondas ?? [];
    u.uOjo.value.copy(cam.position);
    const p = this.v.copy(PUNTO_LUZ).applyQuaternion(cam.quaternion).add(cam.position);

    // Reflejos: las dos sondas de más peso, con el mismo reparto que el nivel (distancia al punto de
    // captura, muy penalizada fuera de su estancia, fundidas en `uAnchoMezcla` metros).
    const ancho = n?.uniformes.uAnchoMezcla.value ?? 2;
    // (las dos de menos peso, sin reservar memoria)
    const pesos = this.pesos;
    pesos.length = sondas.length;
    let a = -1, b = -1;
    for (let i = 0; i < sondas.length; i++) {
      const sd = sondas[i], c = sd.paralaje;
      const qx = Math.max(c.min[0] - p.x, 0, p.x - c.max[0]);
      const qy = Math.max(c.min[1] - p.y, 0, p.y - c.max[1]);
      const qz = Math.max(c.min[2] - p.z, 0, p.z - c.max[2]);
      const w = p.distanceTo(this.tmpV.set(sd.pos[0], sd.pos[1], sd.pos[2])) + 8 * Math.hypot(qx, qy, qz);
      pesos[i] = w;
      if (a < 0 || w < pesos[a]) { b = a; a = i; } else if (b < 0 || w < pesos[b]) b = i;
    }
    if (a !== this.sonda) {
      this.sonda = a;
      if (!this.bajo && a >= 0) for (const m of this.materiales) m.envMap = this.mapaSonda(a);
    }
    let wb = 0;
    if (a >= 0) {
      const wA = 1, wB = b >= 0 ? Math.max(0, 1 - (pesos[b] - pesos[a]) / ancho) : 0;
      wb = wB / (wA + wB);
      const sa = sondas[a], sb = sondas[b] ?? sa;
      u.uSondaPos.value[0].fromArray(sa.pos); u.uSondaPos.value[1].fromArray(sb.pos);
      u.uCajaMin.value[0].fromArray(sa.paralaje.min); u.uCajaMin.value[1].fromArray(sb.paralaje.min);
      u.uCajaMax.value[0].fromArray(sa.paralaje.max); u.uCajaMax.value[1].fromArray(sb.paralaje.max);
      u.uEnvB.value = wb > 0 ? sb.mapa : null;
      const ca = sa.cubo, cb = sb.cubo;
      u.uIrrSondaPos.value.set(ca[0] + (cb[0] - ca[0]) * wb, ca[2] + (cb[2] - ca[2]) * wb, ca[4] + (cb[4] - ca[4]) * wb);
      u.uIrrSondaNeg.value.set(ca[1] + (cb[1] - ca[1]) * wb, ca[3] + (cb[3] - ca[3]) * wb, ca[5] + (cb[5] - ca[5]) * wb);
    }
    this.pesoSonda = wb;
    u.uPesoB.value = this.bajo ? 0 : wb;
    u.uRefNorm.value = n?.uniformes.uRefNorm.value ?? 0.35;

    // Difusa: cubo ambiente del sitio.
    const obj = this.cuboObjetivo;
    obj.fill(0);
    let averiada: Cubo | null = null;
    if (this.luz) {
      // en una celda nueva, los rayos se reparten entre varios fotogramas; tras un salto (teletransporte)
      // o un fotograma largo (el reloj ha avanzado sin dibujar) se mide entera, como antes
      const salto = this.dtLuz > 0.1 || p.distanceToSquared(this.posLuz) > 1;
      const m = this.luz.muestraEscalonada(p, salto ? Infinity : RAYOS_POR_CUADRO);
      this.posLuz.copy(p);
      for (let i = 0; i < 18; i++) obj[i] = m.indirecta[i] + m.directa[i];
      averiada = m.averiada;
      const li = sumaLuminancias(m.indirecta);
      const lt = sumaLuminancias(obj);
      this.fraccionInd += ((lt > 1e-6 ? li / lt : 1) - this.fraccionInd) * (this.cuboListo ? 1 - Math.exp(-this.dtLuz / RESPUESTA_LUZ) : 1);
      u.uFraccionIndirecta.value = this.fraccionInd;
    } else {
      // sin nivel todavía: una luz gris tenue y uniforme
      obj.fill(0.3);
    }
    // Calibración con las sondas: en el punto de captura de cada una, el cubo estimado debe dar la
    // irradiancia que mide su panorama (la estimación queda a un 10 % salvo junto a la baliza, cuyo
    // piloto no emite como un difusor plano). Se corrige con el cociente de las sondas que se funden.
    let kCal = 1;
    if (a >= 0 && this.calibracion.length) {
      const ca = this.calibracion[a] || 1, cb = this.calibracion[b] || ca;
      kCal = 1 / limitar(ca + (cb - ca) * wb, 0.5, 2);
      for (let i = 0; i < 18; i++) obj[i] *= kCal;
    }
    const lin = this.vista.linterna() && this.impacto && this.luz;
    if (lin) {
      // rebote de la linterna en lo que alumbra (llega de frente, desde la dirección de la visual)
      const h = this.impacto!;
      const d = Math.max(0.5, h.t);
      const alb = this.luz!.albedoEn(h, this.tmpRGB);
      const k = (LINTERNA_CD * LINTERNA_OMEGA) / (Math.PI * d * d);
      cam.getWorldDirection(this.tmpV);
      const ld = this.linternaDir, le = this.linternaE;
      ld[0] = this.tmpV.x; ld[1] = this.tmpV.y; ld[2] = this.tmpV.z;
      le[0] = alb[0] * COLOR_LINTERNA[0] * k; le[1] = alb[1] * COLOR_LINTERNA[1] * k; le[2] = alb[2] * COLOR_LINTERNA[2] * k;
      sumarDireccional(obj, ld, le);
    }
    const f = this.cuboListo ? 1 - Math.exp(-this.dtLuz / RESPUESTA_LUZ) : 1;
    acercarCubo(this.cuboFijo, obj, f);
    this.cuboListo = true;
    this.cubo.set(this.cuboFijo);
    // Lo que cambia al instante en la escena también al instante aquí: el parpadeo de la averiada
    // y el foco giratorio de la baliza.
    if (averiada) {
      const fa = this.nivel.lightmap?.averiada ? factorAveriada(this.tiempo) : 1;
      for (let i = 0; i < 18; i++) this.cubo[i] += averiada[i] * fa * kCal;
    }
    const emerg = this.emergencia;
    if (emerg && this.luz) {
      const ang = baliza(this.tiempo).angulo;
      const t = this.tmpBaliza;
      const c = t.c, eje = t.eje, dir = t.dir, e = t.e, pp = t.pp;
      c[0] = emerg.pos[0]; c[1] = emerg.pos[1]; c[2] = emerg.pos[2] + BALIZA.adelanto;
      eje[0] = Math.sin(ang) * 2; eje[1] = 0.25; eje[2] = Math.cos(ang) * 2;
      const le = Math.hypot(eje[0], eje[1], eje[2]);
      eje[0] /= le; eje[1] /= le; eje[2] /= le;
      pp[0] = p.x; pp[1] = p.y; pp[2] = p.z;
      if (foco(pp, c, eje, BALIZA.intensidad, emerg.color, BALIZA.alcance, BALIZA.angulo, BALIZA.penumbra, dir, e)
        && this.luz.visibleDesde(p, c, 'baliza')) sumarDireccional(this.cubo, dir, e);
    }
    for (let i = 0; i < 6; i++) u.uCubo.value[i].set(this.cubo[i * 3], this.cubo[i * 3 + 1], this.cubo[i * 3 + 2]);
    u.uRadMin.value.copy(RADIANCIA_MINIMA);
  }
  private readonly tmpV = new THREE.Vector3();
  private readonly tmpRGB: RGB = [0, 0, 0];
  private readonly pesos: number[] = [];
  /** Punto en el que se midió la luz del sitio en el fotograma anterior. */
  private readonly posLuz = new THREE.Vector3(1e9, 1e9, 1e9);
  private readonly tmpBaliza = { c: [0, 0, 0], eje: [0, 0, 0], dir: [0, 0, 0], e: [0, 0, 0], pp: [0, 0, 0] };
  private readonly linternaDir: [number, number, number] = [0, 0, 0];
  private readonly linternaE: [number, number, number] = [0, 0, 0];
  private get emergencia(): DatosNivel['luces'][number] | null {
    if (this.emergenciaCache === undefined) this.emergenciaCache = this.nivel.luces.find((l) => l.tipo === 'emergencia') ?? null;
    return this.emergenciaCache;
  }
  private emergenciaCache: DatosNivel['luces'][number] | null | undefined = undefined;
  private dtLuz = Infinity;
  private fraccionInd = 1;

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
    const t = mediaCubo(this.cubo);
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
      exposicion: 1,
      entornoNivel: !!this.materiales[0]?.envMap && !!this.vista.nivelCargado?.sondas.some((s) => s.mapa === this.materiales[0].envMap),
      irradiancia: luminanciasCubo(this.cubo),
      calibracion: this.calibracion,
      rayos: this.luz?.rayos ?? 0,
      msLuz: this.luz?.ms ?? 0,
      cargador: this.ultimo.cargador,
      cargadorVisible: this.ultimo.cargadorVisible,
      palanca: this.ultimo.palanca,
      gatillo: this.gatillo,
      fase,
      progreso: fase === 'recarga' ? this.pRecarga : fase === 'cambio' ? this.pCambio : 0,
      contador: this.contador?.texto ?? '',
      contadorRojo: this.contador?.rojo ?? false,
      contadorRepintados: this.contador?.repintados ?? 0,
      tinte: [t[0], t[1], t[2]],
      luz: luminancia(t[0], t[1], t[2]),
      sonda: this.sonda,
      pesoSonda: this.pesoSonda,
      reflejos: !!this.materiales[0]?.envMap,
      pared: this.pared,
      distanciaPared: this.distPared,
      alcanceBoca: this.alcanceBoca,
      pulso: u?.uPulso.value ?? 1,
      pose: { x: this.ultimo.x, y: this.ultimo.y, z: this.ultimo.z, rx: this.ultimo.rx, ry: this.ultimo.ry, rz: this.ultimo.rz },
      triangulos: this.triangulos,
      bytes: this.bytes,
      carga: { ...this.carga, pasos: { ...this.carga.pasos } },
    };
  }
}

/** Suma de las luminancias de las seis caras de un cubo (como `luminanciasCubo(c)` sumado, sin reservar). */
function sumaLuminancias(c: Cubo): number {
  let s = 0;
  for (let i = 0; i < 6; i++) s += luminancia(c[i * 3], c[i * 3 + 1], c[i * 3 + 2]);
  return s;
}
