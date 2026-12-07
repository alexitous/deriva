// Vista provisional del combate: drones como formas simples instanciadas (una malla por tipo),
// chispas en un único `Points`, trazadoras en un único `LineSegments` y un fogonazo.
// Se sustituirá por los modelos definitivos; mientras, cuesta 6 llamadas de dibujo como mucho.

import * as THREE from 'three';
import { subirRango } from './enemigos/fundido';
import { perfil } from '../sim/perfil';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import type { Vec3 } from '../nivel/tipos';
import { Azar } from '../sim/azar';
import type { TipoEnemigo } from '../sim/datos/enemigos';
import type { EventoPartida, Partida } from '../sim/partida';
import type { Dron } from '../sim/enemigos';
import { RECOGIDAS, TORRETA } from '../sim/datos/economia';

const TIPOS: readonly TipoEnemigo[] = ['reptador', 'escupidor', 'coloso'];
const NINGUNO: readonly Dron[] = [];
const B_PROVISIONAL = perfil.bloque('dib.provisional');
const MAX_POR_TIPO = 15;
const MAX_PUNTOS = 320;
const MAX_TRAZAS = 48;
/** Velocidad aparente de las trazadoras, m/s, y largo del trazo, m. */
const VEL_TRAZA = 220;
const LARGO_TRAZA = 2.5;
/** Duración del destello blanco al recibir daño, s. */
const DESTELLO = 0.09;
/** Segundos antes de caducar en los que una recogida empieza a parpadear. */
const AVISO_CADUCA = 6;
/** Colores emisivos (HDR) de las recogidas. */
const COLOR_MUNICION = new THREE.Color(2.6, 1.5, 0.35);
const COLOR_VIDA = new THREE.Color(0.4, 2.6, 0.9);
/** Posición del cañón respecto a la cámara (derecha, arriba, delante), m. */
const BOCA = new THREE.Vector3(0.14, -0.12, -0.55);

/** Textura de iluminación (matcap) generada: metal mate con luz desde arriba a la izquierda. */
function texturaMatcap(): THREE.Texture {
  const n = 128;
  const c = document.createElement('canvas');
  c.width = c.height = n;
  const g = c.getContext('2d')!;
  g.fillStyle = '#000';
  g.fillRect(0, 0, n, n);
  const base = g.createRadialGradient(n * 0.38, n * 0.3, n * 0.02, n * 0.5, n * 0.5, n * 0.5);
  base.addColorStop(0, '#f2f4f6');
  base.addColorStop(0.25, '#a9afb6');
  base.addColorStop(0.7, '#4a4f56');
  base.addColorStop(1, '#16181b');
  g.fillStyle = base;
  g.beginPath();
  g.arc(n / 2, n / 2, n / 2, 0, Math.PI * 2);
  g.fill();
  // Rebote frío desde abajo.
  const reb = g.createRadialGradient(n * 0.6, n * 0.95, 0, n * 0.6, n * 0.95, n * 0.45);
  reb.addColorStop(0, 'rgba(90,120,150,.45)');
  reb.addColorStop(1, 'rgba(90,120,150,0)');
  g.fillStyle = reb;
  g.fillRect(0, 0, n, n);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

/** Textura radial para el fogonazo. */
function texturaFogonazo(): THREE.Texture {
  const n = 64;
  const c = document.createElement('canvas');
  c.width = c.height = n;
  const g = c.getContext('2d')!;
  const r = g.createRadialGradient(n / 2, n / 2, 0, n / 2, n / 2, n / 2);
  r.addColorStop(0, 'rgba(255,250,235,1)');
  r.addColorStop(0.25, 'rgba(255,190,110,.9)');
  r.addColorStop(0.6, 'rgba(255,110,40,.25)');
  r.addColorStop(1, 'rgba(255,80,20,0)');
  g.fillStyle = r;
  g.fillRect(0, 0, n, n);
  // Cuatro puntas.
  g.globalCompositeOperation = 'lighter';
  g.strokeStyle = 'rgba(255,220,160,.55)';
  g.lineWidth = 3;
  g.beginPath();
  g.moveTo(n / 2, 2); g.lineTo(n / 2, n - 2);
  g.moveTo(2, n / 2); g.lineTo(n - 2, n / 2);
  g.stroke();
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

/** Formas provisionales, con los pies en y = 0 y mirando a -Z. */
function geometriaTipo(tipo: TipoEnemigo): THREE.BufferGeometry {
  const partes: THREE.BufferGeometry[] = [];
  const add = (g: THREE.BufferGeometry, x: number, y: number, z: number, rx = 0) => {
    if (rx) g.rotateX(rx);
    g.translate(x, y, z);
    partes.push(g.index ? g.toNonIndexed() : g);
  };
  if (tipo === 'reptador') {
    // Caparazón bajo y aplastado con un sensor delante y cuatro patas.
    add(new THREE.SphereGeometry(1, 14, 8).scale(0.26, 0.15, 0.32), 0, 0.22, 0);
    add(new THREE.BoxGeometry(0.16, 0.06, 0.08), 0, 0.26, -0.3);
    for (const sx of [-1, 1]) for (const sz of [-1, 1]) {
      add(new THREE.CylinderGeometry(0.025, 0.02, 0.3, 5), sx * 0.24, 0.12, sz * 0.14);
    }
  } else if (tipo === 'escupidor') {
    // Esfera facetada flotante con cañón.
    add(new THREE.IcosahedronGeometry(0.3, 0), 0, 0.62, 0);
    add(new THREE.CylinderGeometry(0.05, 0.07, 0.34, 8), 0, 0.62, -0.32, Math.PI / 2);
    add(new THREE.TorusGeometry(0.34, 0.03, 4, 16), 0, 0.62, 0, Math.PI / 2);
    add(new THREE.ConeGeometry(0.08, 0.22, 6), 0, 0.22, 0, Math.PI);
  } else {
    // Coloso: torso grande, cabeza y brazos.
    add(new THREE.BoxGeometry(1.1, 1.0, 0.8), 0, 1.35, 0);
    add(new THREE.BoxGeometry(0.5, 0.3, 0.45), 0, 2.0, -0.1);
    for (const sx of [-1, 1]) {
      add(new THREE.BoxGeometry(0.3, 1.2, 0.35), sx * 0.75, 1.1, -0.05);
      add(new THREE.BoxGeometry(0.32, 0.85, 0.4), sx * 0.3, 0.42, 0);
    }
  }
  for (const p of partes) for (const k of Object.keys(p.attributes)) if (k !== 'position' && k !== 'normal') p.deleteAttribute(k);
  const g = mergeGeometries(partes)!;
  g.computeBoundingSphere();
  return g;
}

/** Recogida: rombo emisivo con un aro horizontal, centrado en el origen. */
function geometriaRecogida(): THREE.BufferGeometry {
  const a = new THREE.OctahedronGeometry(0.15, 0).scale(1, 1.35, 1);
  const b = new THREE.TorusGeometry(0.22, 0.018, 4, 20).rotateX(Math.PI / 2);
  const g = mergeGeometries([a, b].map((x) => { const y = x.index ? x.toNonIndexed() : x; y.deleteAttribute('uv'); return y; }))!;
  g.computeBoundingSphere();
  return g;
}

/** Torreta: trípode bajo, cuerpo y cañón hacia -Z (pies en y = 0). */
function geometriaTorreta(): THREE.BufferGeometry {
  const partes: THREE.BufferGeometry[] = [];
  const add = (g: THREE.BufferGeometry, x: number, y: number, z: number, rx = 0, rz = 0) => {
    if (rx) g.rotateX(rx);
    if (rz) g.rotateZ(rz);
    g.translate(x, y, z);
    partes.push(g.index ? g.toNonIndexed() : g);
  };
  for (let i = 0; i < 3; i++) {
    const ang = (i / 3) * Math.PI * 2;
    const pata = new THREE.CylinderGeometry(0.02, 0.025, 0.5, 5);
    pata.rotateZ(0.5);
    pata.rotateY(ang);
    add(pata, Math.cos(ang) * 0.12, 0.22, -Math.sin(ang) * 0.12);
  }
  add(new THREE.CylinderGeometry(0.06, 0.08, 0.16, 8), 0, 0.46, 0);
  add(new THREE.BoxGeometry(0.22, 0.16, 0.28), 0, TORRETA.alturaCanon, 0);
  add(new THREE.CylinderGeometry(0.025, 0.03, 0.34, 8), 0, TORRETA.alturaCanon, -0.28, Math.PI / 2);
  for (const p of partes) for (const k of Object.keys(p.attributes)) if (k !== 'position' && k !== 'normal') p.deleteAttribute(k);
  const g = mergeGeometries(partes)!;
  g.computeBoundingSphere();
  return g;
}

const COLOR_BASE: Readonly<Record<TipoEnemigo, THREE.Color>> = {
  reptador: new THREE.Color(0.4, 0.42, 0.46),
  escupidor: new THREE.Color(0.34, 0.42, 0.34),
  coloso: new THREE.Color(0.46, 0.38, 0.3),
};
const COLOR_APARECER = new THREE.Color(0.3, 1.6, 2.2);
const COLOR_ATAQUE = new THREE.Color(2.4, 0.35, 0.18);
const COLOR_HERIDO = new THREE.Color(3, 3, 3);
const COLOR_ATURDIDO = new THREE.Color(1.6, 1.4, 0.4);
const COLOR_MUERTO = new THREE.Color(0.08, 0.08, 0.09);

interface Particula {
  pos: Vec3;
  vel: Vec3;
  color: [number, number, number];
  tam: number;
  vida: number;
  vidaMax: number;
  gravedad: number;
}

interface Traza {
  a: THREE.Vector3;
  b: THREE.Vector3;
  t: number;
  largo: number;
  color: [number, number, number];
}

/** Drones, proyectiles y efectos de disparo provisionales. */
export class VistaProvisional {
  readonly grupo = new THREE.Group();
  /** Píxeles CSS por unidad de tangente en vertical (para dibujar la dispersión en la mira). */
  escalaMira = 1;
  /** Tipos que ya dibuja su modelo definitivo (aquí no se dibujan). */
  readonly ocultar = new Set<TipoEnemigo>();
  /** Boca real del arma en el mundo (origen de las trazadoras); false si no se conoce. */
  origenTrazas: ((camara: THREE.PerspectiveCamera, out: THREE.Vector3) => boolean) | null = null;

  private readonly mallas = new Map<TipoEnemigo, THREE.InstancedMesh>();
  private readonly mallaRecogidas: THREE.InstancedMesh;
  private readonly mallaTorretas: THREE.InstancedMesh;
  /** Posición de cada recogida viva (para el destello al tomarla). */
  private readonly posRecogidas = new Map<number, Vec3>();
  private readonly puntos: THREE.Points;
  private readonly trazas: THREE.LineSegments;
  private readonly fogonazo: THREE.Mesh;
  private readonly matPuntos: THREE.ShaderMaterial;
  private readonly particulas: Particula[] = [];
  private readonly listaTrazas: Traza[] = [];
  private readonly destellos = new Map<number, number>();
  private pendientes: EventoPartida[] = [];
  private partida: Partida | null = null;
  private tAnterior: number | null = null;
  private tFogonazo = 0;
  private tamFogonazo = 1;
  private readonly azar = new Azar(0xf00d);
  private readonly m = new THREE.Matrix4();
  private readonly q = new THREE.Quaternion();
  private readonly v = new THREE.Vector3();
  private readonly s = new THREE.Vector3();
  private readonly c = new THREE.Color();
  private readonly eje = new THREE.Vector3(0, 1, 0);

  constructor() {
    const matcap = texturaMatcap();
    for (const t of TIPOS) {
      const mat = new THREE.MeshMatcapMaterial({ matcap, color: 0xffffff });
      const malla = new THREE.InstancedMesh(geometriaTipo(t), mat, MAX_POR_TIPO);
      malla.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
      malla.setColorAt(0, this.c.setRGB(1, 1, 1));
      malla.instanceColor!.setUsage(THREE.DynamicDrawUsage);
      malla.frustumCulled = false; // las instancias se mueven: la esfera de la geometría no vale
      malla.count = 0;
      malla.visible = false;
      malla.name = `dron_${t}`;
      this.mallas.set(t, malla);
      this.grupo.add(malla);
    }

    this.mallaRecogidas = new THREE.InstancedMesh(
      geometriaRecogida(), new THREE.MeshBasicMaterial({ color: 0xffffff, toneMapped: false }), RECOGIDAS.fondo,
    );
    this.mallaTorretas = new THREE.InstancedMesh(geometriaTorreta(), new THREE.MeshMatcapMaterial({ matcap, color: 0xffffff }), TORRETA.maxActivas * 3);
    for (const [m, nombre] of [[this.mallaRecogidas, 'recogidas'], [this.mallaTorretas, 'torretas']] as const) {
      m.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
      m.setColorAt(0, this.c.setRGB(1, 1, 1));
      m.instanceColor!.setUsage(THREE.DynamicDrawUsage);
      m.frustumCulled = false;
      m.count = 0;
      m.visible = false;
      m.name = nombre;
      this.grupo.add(m);
    }

    const gp = new THREE.BufferGeometry();
    gp.setAttribute('position', new THREE.BufferAttribute(new Float32Array(MAX_PUNTOS * 3), 3).setUsage(THREE.DynamicDrawUsage));
    gp.setAttribute('color', new THREE.BufferAttribute(new Float32Array(MAX_PUNTOS * 3), 3).setUsage(THREE.DynamicDrawUsage));
    gp.setAttribute('tam', new THREE.BufferAttribute(new Float32Array(MAX_PUNTOS), 1).setUsage(THREE.DynamicDrawUsage));
    this.matPuntos = new THREE.ShaderMaterial({
      uniforms: { uEscala: { value: 400 } },
      vertexShader: /* glsl */ `
        attribute float tam;
        attribute vec3 color;
        uniform float uEscala;
        varying vec3 vColor;
        void main() {
          vec4 mv = modelViewMatrix * vec4(position, 1.0);
          gl_Position = projectionMatrix * mv;
          gl_PointSize = max(1.5, tam * uEscala / max(0.05, -mv.z));
          vColor = color;
        }`,
      fragmentShader: /* glsl */ `
        varying vec3 vColor;
        void main() {
          float d = length(gl_PointCoord - 0.5) * 2.0;
          float a = clamp(1.0 - d, 0.0, 1.0);
          gl_FragColor = vec4(vColor * a * a, 1.0);
        }`,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      transparent: true,
    });
    this.puntos = new THREE.Points(gp, this.matPuntos);
    this.puntos.frustumCulled = false;
    this.puntos.name = 'efectos_puntos';
    this.puntos.onBeforeRender = (r, _e, cam) => {
      const h = r.getDrawingBufferSize(this.v2).y;
      const fov = (cam as THREE.PerspectiveCamera).fov ?? 60;
      this.matPuntos.uniforms.uEscala.value = h / (2 * Math.tan(THREE.MathUtils.degToRad(fov) / 2));
    };
    this.grupo.add(this.puntos);

    const gt = new THREE.BufferGeometry();
    gt.setAttribute('position', new THREE.BufferAttribute(new Float32Array(MAX_TRAZAS * 6), 3).setUsage(THREE.DynamicDrawUsage));
    gt.setAttribute('color', new THREE.BufferAttribute(new Float32Array(MAX_TRAZAS * 6), 3).setUsage(THREE.DynamicDrawUsage));
    this.trazas = new THREE.LineSegments(gt, new THREE.LineBasicMaterial({
      vertexColors: true, blending: THREE.AdditiveBlending, transparent: true, depthWrite: false,
    }));
    this.trazas.frustumCulled = false;
    this.trazas.name = 'trazadoras';
    this.grupo.add(this.trazas);

    this.fogonazo = new THREE.Mesh(
      new THREE.PlaneGeometry(1, 1),
      new THREE.MeshBasicMaterial({
        map: texturaFogonazo(), blending: THREE.AdditiveBlending, transparent: true, depthWrite: false, depthTest: false,
        color: new THREE.Color(2, 2, 2), fog: false,
      }),
    );
    this.fogonazo.renderOrder = 10;
    this.fogonazo.frustumCulled = false;
    this.fogonazo.visible = false;
    this.fogonazo.name = 'fogonazo';
    this.grupo.add(this.fogonazo);
  }

  private readonly v2 = new THREE.Vector2();

  /** Eventos del fotograma (se procesan en el próximo `actualizar`, con la cámara ya puesta). */
  recibir(partida: Partida | null, eventos: readonly { tipo: string }[]): void {
    if (partida !== this.partida) {
      this.limpiar();
      this.partida = partida;
    }
    for (const e of eventos) this.pendientes.push(e as EventoPartida);
    if (this.pendientes.length > 512) this.pendientes.splice(0, this.pendientes.length - 512);
  }

  /** Borra efectos y destellos (al reiniciar). */
  limpiar(): void {
    this.particulas.length = 0;
    this.listaTrazas.length = 0;
    this.destellos.clear();
    this.posRecogidas.clear();
    this.pendientes = [];
    this.tFogonazo = 0;
  }

  /** Por fotograma: coloca drones y efectos. `tiempo` en segundos de juego. */
  actualizar(camara: THREE.PerspectiveCamera, tiempo: number): void {
    const t0 = perfil.ahora();
    this.actualizarSinMedir(camara, tiempo);
    B_PROVISIONAL.sumar(t0);
  }

  private actualizarSinMedir(camara: THREE.PerspectiveCamera, tiempo: number): void {
    const dt = this.tAnterior === null ? 0 : Math.min(0.1, Math.max(0, tiempo - this.tAnterior));
    this.tAnterior = tiempo;
    this.escalaMira = innerHeight / (2 * Math.tan(THREE.MathUtils.degToRad(camara.fov) / 2));
    camara.updateMatrixWorld();
    this.procesar(camara, tiempo);
    this.dibujarDrones(tiempo);
    this.dibujarRecogidas(tiempo);
    this.dibujarTorretas();
    this.avanzarEfectos(dt);
    this.dibujarPuntos();
    this.dibujarTrazas();
    this.dibujarFogonazo(camara, dt);
  }

  private procesar(camara: THREE.PerspectiveCamera, tiempo: number): void {
    const ev = this.pendientes;
    this.pendientes = [];
    let ultimaTraza: Traza | null = null;
    for (const e of ev) {
      switch (e.tipo) {
        case 'disparo': {
          this.tFogonazo = 0.05;
          this.tamFogonazo = e.arma === 'escopeta' ? 0.42 : e.arma === 'pistola' ? 0.22 : 0.3;
          const a = new THREE.Vector3();
          if (!this.origenTrazas?.(camara, a)) camara.localToWorld(a.copy(BOCA));
          const b = a.clone().addScaledVector(this.v.set(...e.direccion), 60);
          ultimaTraza = this.nuevaTraza(a, b, e.arma === 'pistola' ? [1.6, 1.4, 1.0] : [1.2, 1.6, 2.4]);
          break;
        }
        case 'impacto': {
          // La trazadora acaba donde dio el disparo (el primer perdigón).
          if (ultimaTraza) {
            ultimaTraza.b.set(...e.punto);
            ultimaTraza.largo = Math.min(LARGO_TRAZA, ultimaTraza.a.distanceTo(ultimaTraza.b));
            ultimaTraza = null;
          }
          const col: [number, number, number] = e.objetivo ? [2.6, 1.6, 0.6] : [1.8, 1.7, 1.4];
          this.chispas(e.punto, e.normal, e.objetivo ? 7 : 4, col, 2.2);
          this.particula(e.punto, [0, 0, 0], col, e.objetivo ? 0.22 : 0.12, 0.06, 0);
          break;
        }
        case 'herido':
          this.destellos.set(e.id, tiempo);
          break;
        case 'muerte':
          this.chispas(e.pos, [0, 1, 0], 18, [2.6, 1.2, 0.4], 3.5);
          this.particula(e.pos, [0, 0, 0], [3, 1.8, 0.8], 0.7, 0.12, 0);
          this.destellos.delete(e.id);
          break;
        case 'proyectil_impacto': {
          // Salpicadura de sellante al rojo: gotas que caen y un destello breve (la mancha y el
          // radio del área los dibuja `vista/proyectiles.ts`).
          const n: Vec3 = Math.hypot(...e.normal) > 0.5 ? e.normal : [0, 1, 0];
          this.chispas(e.pos, n, 14, [2.6, 0.9, 0.15], 2.8);
          this.chispas(e.pos, n, 6, [3, 1.8, 0.5], 1.6);
          this.particula(e.pos, [0, 0, 0], [3, 1.3, 0.3], 0.45, 0.08, 0);
          break;
        }
        case 'recogida_aparece':
          this.posRecogidas.set(e.id, [e.pos[0], e.pos[1] + 0.35, e.pos[2]]);
          this.chispas([e.pos[0], e.pos[1] + 0.35, e.pos[2]], [0, 1, 0], 6, e.clase === 'vida' ? [0.4, 2.4, 0.9] : [2.4, 1.4, 0.3], 1.5);
          break;
        case 'recogida_tomada': {
          const p = this.posRecogidas.get(e.id);
          this.posRecogidas.delete(e.id);
          if (p) {
            const col: [number, number, number] = e.clase === 'vida' ? [0.5, 3, 1.1] : [3, 1.8, 0.5];
            this.particula(p, [0, 0, 0], col, 0.6, 0.18, 0);
            this.chispas(p, [0, 1, 0], 10, col, 2.5);
          }
          break;
        }
        case 'recogida_caduca':
          this.posRecogidas.delete(e.id);
          break;
        case 'torreta_disparo': {
          const a = new THREE.Vector3(...e.origen);
          const b = new THREE.Vector3(...e.destino);
          this.nuevaTraza(a, b, [2.4, 1.2, 0.4]);
          this.particula(e.origen, [0, 0, 0], [2.6, 1.6, 0.6], 0.14, 0.05, 0);
          break;
        }
        case 'ataque_golpe':
          if (e.acierta) this.particula(e.pos, [0, 0, 0], [2.4, 0.4, 0.2], 0.4, 0.08, 0);
          break;
      }
    }
  }

  private nuevaTraza(a: THREE.Vector3, b: THREE.Vector3, color: [number, number, number]): Traza {
    if (this.listaTrazas.length >= MAX_TRAZAS) this.listaTrazas.shift();
    const t: Traza = { a, b, t: 0, largo: LARGO_TRAZA, color };
    this.listaTrazas.push(t);
    return t;
  }

  private particula(pos: Vec3, vel: Vec3, color: [number, number, number], tam: number, vida: number, gravedad: number): void {
    if (this.particulas.length >= MAX_PUNTOS - MAX_POR_TIPO * 2) this.particulas.shift();
    this.particulas.push({ pos: [...pos] as Vec3, vel: [...vel] as Vec3, color, tam, vida, vidaMax: vida, gravedad });
  }

  private chispas(pos: Vec3, normal: Vec3, n: number, color: [number, number, number], vel: number): void {
    const z = this.azar;
    for (let i = 0; i < n; i++) {
      const v: Vec3 = [
        normal[0] * vel * 0.6 + z.entre(-1, 1) * vel * 0.6,
        normal[1] * vel * 0.6 + z.entre(-0.4, 1) * vel * 0.6,
        normal[2] * vel * 0.6 + z.entre(-1, 1) * vel * 0.6,
      ];
      this.particula(pos, v, color, z.entre(0.025, 0.05), z.entre(0.18, 0.4), 9);
    }
  }

  /** Color y escala de un dron según su estado. Devuelve la escala (0 = no se dibuja). */
  private aspecto(d: Dron, tiempo: number, color: THREE.Color): number {
    const base = COLOR_BASE[d.tipo];
    color.copy(base);
    let escala = 1;
    switch (d.estado) {
      case 'aparecer': {
        const k = Math.min(1, d.t / d.datos.tiempoAparicion);
        color.lerpColors(COLOR_APARECER, base, k);
        escala = 0.35 + 0.65 * k;
        break;
      }
      case 'morir': {
        const k = Math.min(1, d.t / d.datos.tiempoMuerte);
        color.lerpColors(base, COLOR_MUERTO, Math.min(1, k * 3));
        escala = 1 - 0.75 * k;
        break;
      }
      case 'aturdido':
        color.lerp(COLOR_ATURDIDO, 0.5 + 0.5 * Math.sin(tiempo * 40));
        break;
      default: {
        // Anticipación del ataque: parpadeo rojo cada vez más rápido.
        const carga = d.carga;
        if (carga > 0) {
          const f = 5 + 14 * carga;
          const on = Math.sin(tiempo * Math.PI * 2 * f) > 0 ? 1 : 0.25;
          color.lerp(COLOR_ATAQUE, on * (0.4 + 0.6 * carga));
        }
      }
    }
    const h = this.destellos.get(d.id);
    if (h !== undefined) {
      const k = (tiempo - h) / DESTELLO;
      if (k >= 0 && k < 1) color.lerp(COLOR_HERIDO, 1 - k);
      else this.destellos.delete(d.id);
    }
    return escala;
  }

  private dibujarDrones(tiempo: number): void {
    const cuenta = this.cuentaTipos;
    for (const t of TIPOS) cuenta[t] = 0;
    // con los tres modelos cargados no queda nada provisional que dibujar
    const drones = this.ocultar.size >= TIPOS.length ? NINGUNO : this.partida?.gestor.drones ?? NINGUNO;
    for (const d of drones) {
      if (d.estado === 'inactivo' || this.ocultar.has(d.tipo)) continue;
      const malla = this.mallas.get(d.tipo)!;
      const i = cuenta[d.tipo];
      if (i >= MAX_POR_TIPO) continue;
      const esc = this.aspecto(d, tiempo, this.c);
      // El escupidor flota: un vaivén suave.
      const y = d.pos[1] + (d.tipo === 'escupidor' ? Math.sin(tiempo * 2.2 + d.id) * 0.05 : 0);
      this.q.setFromAxisAngle(this.eje, d.yaw);
      this.m.compose(this.v.set(d.pos[0], y, d.pos[2]), this.q, this.s.set(esc, esc, esc));
      malla.setMatrixAt(i, this.m);
      malla.setColorAt(i, this.c);
      cuenta[d.tipo] = i + 1;
    }
    for (const t of TIPOS) this.cerrarInstancias(this.mallas.get(t)!, cuenta[t]);
  }
  private readonly cuentaTipos: Record<TipoEnemigo, number> = { reptador: 0, escupidor: 0, coloso: 0 };

  /** Recogidas: giran, flotan y parpadean cada vez más deprisa antes de caducar. */
  private dibujarRecogidas(tiempo: number): void {
    const m = this.mallaRecogidas;
    let n = 0;
    for (const r of this.partida?.recogidas.activas ?? []) {
      if (n >= RECOGIDAS.fondo) break;
      let esc = 1;
      if (r.resto < AVISO_CADUCA) {
        const f = 2 + 6 * (1 - r.resto / AVISO_CADUCA);
        if (Math.sin(tiempo * Math.PI * 2 * f) < -0.2) esc = 0;
      }
      if (esc === 0) continue;
      this.q.setFromAxisAngle(this.eje, tiempo * 2.2 + r.id);
      const y = r.pos[1] + 0.35 + Math.sin(tiempo * 3 + r.id) * 0.05;
      this.m.compose(this.v.set(r.pos[0], y, r.pos[2]), this.q, this.s.set(esc, esc, esc));
      m.setMatrixAt(n, this.m);
      const brillo = 0.8 + 0.2 * Math.sin(tiempo * 6 + r.id);
      m.setColorAt(n, this.c.copy(r.clase === 'vida' ? COLOR_VIDA : COLOR_MUNICION).multiplyScalar(brillo));
      n++;
    }
    this.cerrarInstancias(m, n);
  }

  private dibujarTorretas(): void {
    const m = this.mallaTorretas;
    let n = 0;
    for (const t of this.partida?.torretas.lista ?? []) {
      if (n >= m.instanceMatrix.count) break;
      const yaw = t.mira ? Math.atan2(-(t.mira[0] - t.pos[0]), -(t.mira[2] - t.pos[2])) : 0;
      this.q.setFromAxisAngle(this.eje, yaw);
      this.m.compose(this.v.set(t.pos[0], t.pos[1], t.pos[2]), this.q, this.s.set(1, 1, 1));
      m.setMatrixAt(n, this.m);
      m.setColorAt(n, t.agotada ? this.c.setRGB(0.25, 0.25, 0.27) : this.c.setRGB(1, 0.92, 0.7));
      n++;
    }
    this.cerrarInstancias(m, n);
  }

  /** Fija el recuento y sube solo las instancias usadas (nada si no hay ninguna). */
  private cerrarInstancias(m: THREE.InstancedMesh, n: number): void {
    m.count = n;
    m.visible = n > 0;
    if (n > 0) {
      let r = this.rangos.get(m);
      if (!r) this.rangos.set(m, (r = [{ start: 0, count: 0 }, { start: 0, count: 0 }]));
      subirRango(m.instanceMatrix, r[0], n * 16);
      subirRango(m.instanceColor!, r[1], n * 3);
    }
  }
  private readonly rangos = new Map<THREE.InstancedMesh, { start: number; count: number }[]>();
  private readonly rangosPuntos = [{ start: 0, count: 0 }, { start: 0, count: 0 }, { start: 0, count: 0 }];
  private readonly rangosTrazas = [{ start: 0, count: 0 }, { start: 0, count: 0 }];

  /** Recogidas dibujadas ahora (pruebas). */
  get recogidasDibujadas(): number {
    return this.mallaRecogidas.visible ? this.mallaRecogidas.count : 0;
  }

  private avanzarEfectos(dt: number): void {
    const l = this.particulas;
    let j = 0;
    for (let i = 0; i < l.length; i++) {
      const p = l[i];
      p.vida -= dt;
      if (p.vida <= 0) continue;
      p.vel[1] -= p.gravedad * dt;
      p.pos[0] += p.vel[0] * dt;
      p.pos[1] += p.vel[1] * dt;
      p.pos[2] += p.vel[2] * dt;
      l[j++] = p;
    }
    l.length = j;
    const tr = this.listaTrazas;
    j = 0;
    for (let i = 0; i < tr.length; i++) {
      const t = tr[i];
      t.t += dt;
      if ((t.t - 1 / 60) * VEL_TRAZA > t.a.distanceTo(t.b) + 0.01) continue;
      tr[j++] = t;
    }
    tr.length = j;
    if (this.tFogonazo > 0) this.tFogonazo -= dt;
  }

  private dibujarPuntos(): void {
    const g = this.puntos.geometry;
    const pos = g.getAttribute('position') as THREE.BufferAttribute;
    const col = g.getAttribute('color') as THREE.BufferAttribute;
    const tam = g.getAttribute('tam') as THREE.BufferAttribute;
    let n = 0;
    // Los proyectiles de los escupidores los dibuja `vista/proyectiles.ts` con su radio real.
    for (const p of this.particulas) {
      if (n >= MAX_PUNTOS) break;
      const k = p.vida / p.vidaMax;
      pos.setXYZ(n, p.pos[0], p.pos[1], p.pos[2]);
      col.setXYZ(n, p.color[0] * k, p.color[1] * k, p.color[2] * k);
      tam.setX(n, p.tam);
      n++;
    }
    g.setDrawRange(0, n);
    this.puntos.visible = n > 0;
    const r = this.rangosPuntos;
    subirRango(pos, r[0], n * 3);
    subirRango(col, r[1], n * 3);
    subirRango(tam, r[2], n);
  }

  private dibujarTrazas(): void {
    const g = this.trazas.geometry;
    const pos = g.getAttribute('position') as THREE.BufferAttribute;
    const col = g.getAttribute('color') as THREE.BufferAttribute;
    let n = 0;
    const dir = this.v;
    for (const t of this.listaTrazas) {
      const total = t.a.distanceTo(t.b);
      if (total < 1e-3) continue;
      dir.subVectors(t.b, t.a).divideScalar(total);
      // La cabeza avanza a VEL_TRAZA; el primer fotograma ya se ve salir del cañón.
      const cabeza = Math.min(total, t.t * VEL_TRAZA + t.largo);
      const cola = Math.max(0, cabeza - t.largo);
      const k = 1 - Math.min(1, cola / Math.max(total, 1e-3)) * 0.5;
      pos.setXYZ(n * 2, t.a.x + dir.x * cola, t.a.y + dir.y * cola, t.a.z + dir.z * cola);
      pos.setXYZ(n * 2 + 1, t.a.x + dir.x * cabeza, t.a.y + dir.y * cabeza, t.a.z + dir.z * cabeza);
      col.setXYZ(n * 2, 0, 0, 0);
      col.setXYZ(n * 2 + 1, t.color[0] * k, t.color[1] * k, t.color[2] * k);
      n++;
    }
    g.setDrawRange(0, n * 2);
    this.trazas.visible = n > 0;
    subirRango(pos, this.rangosTrazas[0], n * 6);
    subirRango(col, this.rangosTrazas[1], n * 6);
  }

  private dibujarFogonazo(camara: THREE.PerspectiveCamera, _dt: number): void {
    const f = this.fogonazo;
    f.visible = this.tFogonazo > 0;
    if (!f.visible) return;
    camara.localToWorld(f.position.copy(BOCA));
    f.quaternion.copy(camara.quaternion);
    f.rotateZ(this.azar.entre(0, Math.PI * 2));
    const e = this.tamFogonazo * this.azar.entre(0.8, 1.2);
    f.scale.set(e, e, e);
  }
}
