// Proyectiles del escupidor: glóbulos de sellante al rojo con su radio real de la simulación, estela
// corta que se desvanece y, al impactar, una mancha que se enfría en la superficie durante unos segundos
// y el radio real del daño de área dibujado un instante. Tres mallas instanciadas (tres llamadas de
// dibujo como mucho, ninguna si no hay nada) y ninguna luz: el brillo lo da el bloom.

import * as THREE from 'three';
import type { Vec3 } from '../nivel/tipos';
import { Azar } from '../sim/azar';
import { ESCUPIDOR } from '../sim/datos/enemigos';
import type { EventoPartida, Partida } from '../sim/partida';

const MAX_GLOBOS = 24;
const MAX_ESTELAS = 32;
const MAX_MARCAS = 32;
/** Largo máximo de la estela, m, y lo que tarda en apagarse cuando el glóbulo desaparece, s. */
const LARGO_ESTELA = 0.75;
const FUNDIDO_ESTELA = 0.18;
/** Vida de la mancha (se enfría y se va), s, y del anillo del área, s. */
const VIDA_MANCHA = 5;
const VIDA_ANILLO = 0.4;
/** Alargamiento del glóbulo en la dirección del vuelo (de través mantiene el radio real). */
const ESTIRAMIENTO = 1.25;

/** Glóbulo: núcleo amarillo casi blanco, borde naranja y una piel que tiembla (es líquido). */
function materialGlobo(): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    uniforms: { uTiempo: { value: 0 } },
    vertexShader: /* glsl */ `
      uniform float uTiempo;
      varying vec3 vNormal;
      varying vec3 vVista;
      void main() {
        vec4 centro = instanceMatrix * vec4(0.0, 0.0, 0.0, 1.0);
        float semilla = dot(centro.xyz, vec3(12.9898, 78.233, 37.719));
        // temblor de la superficie: ondas lentas que no cambian el tamaño medio
        float onda = sin(position.x * 5.0 + uTiempo * 17.0 + semilla) * sin(position.y * 4.0 - uTiempo * 13.0)
                   + 0.5 * sin(position.z * 7.0 + uTiempo * 23.0 + semilla * 0.5);
        vec3 p = position * (1.0 + 0.06 * onda);
        vec4 mv = modelViewMatrix * instanceMatrix * vec4(p, 1.0);
        vNormal = normalize(mat3(modelViewMatrix) * mat3(instanceMatrix) * normal);
        vVista = normalize(-mv.xyz);
        gl_Position = projectionMatrix * mv;
      }`,
    fragmentShader: /* glsl */ `
      varying vec3 vNormal;
      varying vec3 vVista;
      void main() {
        float f = clamp(dot(normalize(vNormal), normalize(vVista)), 0.0, 1.0);
        // valores bajos (la exposición es 2): con AgX lo muy brillante se blanquea y deja de leerse como sellante al rojo
        vec3 borde = vec3(0.42, 0.05, 0.004);
        vec3 nucleo = vec3(1.0, 0.3, 0.03);
        gl_FragColor = vec4(mix(borde, nucleo, pow(f, 2.2)), 1.0);
      }`,
  });
}

/** Estela: cono abierto desde el glóbulo hacia atrás, aditivo, que se apaga hacia la cola. */
function geometriaEstela(): THREE.BufferGeometry {
  // radio 1 en la cabeza (z = 0) y 0 en la cola (z = 1)
  const g = new THREE.CylinderGeometry(0, 1, 1, 10, 1, true);
  g.rotateX(-Math.PI / 2);
  g.translate(0, 0, 0.5);
  g.deleteAttribute('uv');
  return g;
}

function materialEstela(): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    vertexShader: /* glsl */ `
      varying float vLargo;
      varying float vBorde;
      varying float vFuerza;
      void main() {
        vLargo = position.z;
        vec4 mv = modelViewMatrix * instanceMatrix * vec4(position, 1.0);
        vec3 n = normalize(mat3(modelViewMatrix) * mat3(instanceMatrix) * normal);
        vBorde = abs(dot(n, normalize(-mv.xyz)));
        vFuerza = instanceColor.r;
        gl_Position = projectionMatrix * mv;
      }`,
    fragmentShader: /* glsl */ `
      varying float vLargo;
      varying float vBorde;
      varying float vFuerza;
      void main() {
        float a = pow(1.0 - clamp(vLargo, 0.0, 1.0), 1.7) * vBorde * vFuerza;
        gl_FragColor = vec4(vec3(2.0, 0.62, 0.1) * a, 1.0);
      }`,
    blending: THREE.AdditiveBlending,
    transparent: true,
    depthWrite: false,
    side: THREE.DoubleSide,
  });
}

/**
 * Marcas de impacto en un cuadrado orientado a la normal. `instanceColor`: r = clase (0 mancha,
 * 1 anillo), g = edad (0-1), b = semilla de la forma.
 */
function materialMarcas(): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    vertexShader: /* glsl */ `
      varying vec2 vUv;
      varying vec3 vDatos;
      void main() {
        vUv = position.xy;
        vDatos = instanceColor;
        gl_Position = projectionMatrix * modelViewMatrix * instanceMatrix * vec4(position, 1.0);
      }`,
    fragmentShader: /* glsl */ `
      varying vec2 vUv;
      varying vec3 vDatos;
      void main() {
        float d = length(vUv);
        float edad = vDatos.g;
        if (vDatos.r < 0.5) {
          // Mancha de sellante: borde irregular, al rojo al caer y se enfría a pasta oscura.
          float ang = atan(vUv.y, vUv.x);
          float s = vDatos.b * 6.2831;
          float borde = 0.72 + 0.12 * sin(ang * 3.0 + s) + 0.08 * sin(ang * 7.0 - s * 2.0) + 0.05 * sin(ang * 13.0 + s * 3.0);
          float a = 1.0 - smoothstep(borde - 0.08, borde, d);
          // gotas sueltas alrededor
          vec2 g1 = vec2(cos(s * 1.7), sin(s * 1.7)) * 0.86;
          vec2 g2 = vec2(cos(s * 2.9 + 2.0), sin(s * 2.9 + 2.0)) * 0.9;
          a = max(a, 1.0 - smoothstep(0.07, 0.1, length(vUv - g1)));
          a = max(a, 1.0 - smoothstep(0.05, 0.08, length(vUv - g2)));
          float frio = smoothstep(0.0, 0.3, edad);
          vec3 caliente = mix(vec3(2.4, 0.9, 0.15), vec3(1.5, 0.3, 0.03), smoothstep(0.0, 0.7, d));
          vec3 pasta = vec3(0.07, 0.045, 0.025);
          // el centro conserva un rescoldo un rato más
          vec3 col = mix(caliente, pasta, frio) + vec3(1.2, 0.3, 0.02) * (1.0 - smoothstep(0.1, 0.55, edad)) * (1.0 - smoothstep(0.0, 0.4, d));
          a *= (1.0 - smoothstep(0.75, 1.0, edad)) * 0.92;
          if (a < 0.01) discard;
          gl_FragColor = vec4(col, a);
        } else {
          // Anillo del daño de área: su radio real, un instante.
          float aro = smoothstep(0.86, 0.97, d) * (1.0 - smoothstep(0.97, 1.0, d));
          float relleno = 0.07 * (1.0 - smoothstep(0.0, 1.0, d)) * step(d, 1.0);
          float a = (aro + relleno) * (1.0 - edad) * (1.0 - edad);
          if (a < 0.01) discard;
          gl_FragColor = vec4(vec3(2.6, 0.9, 0.15), a);
        }
      }`,
    transparent: true,
    depthWrite: false,
    polygonOffset: true,
    polygonOffsetFactor: -4,
    polygonOffsetUnits: -4,
    side: THREE.DoubleSide,
  });
}

interface Estela {
  /** Id del proyectil (-1 si ya no existe y se está apagando). */
  id: number;
  pos: THREE.Vector3;
  dir: THREE.Vector3;
  largo: number;
  /** Segundos desde que se apaga (solo con id -1). */
  fundido: number;
  /** Radio del daño de área de su proyectil, m. */
  radioArea: number;
}

interface Marca {
  anillo: boolean;
  pos: Vec3;
  normal: Vec3;
  radio: number;
  t: number;
  vida: number;
  semilla: number;
}

/** Lo que se dibuja ahora (pruebas). */
export interface EstadoProyectiles {
  globos: number;
  /** Radio de través del último glóbulo dibujado, m (el de la simulación). */
  radioDibujado: number;
  /** Radio de la simulación del último proyectil dibujado, m. */
  radioSimulacion: number;
  estelas: number;
  manchas: number;
  anillos: number;
  /** Radio del último anillo de área dibujado, m. */
  radioAnillo: number;
  impactos: number;
  /** Centro del último glóbulo dibujado. */
  ultimo: Vec3 | null;
}

export class VistaProyectiles {
  readonly grupo = new THREE.Group();
  /** Posición dibujada de un proyectil (sale de la boca real del escupidor); false = la de la simulación. */
  ajuste: ((id: number, pos: Vec3, out: Vec3) => boolean) | null = null;

  private readonly globos: THREE.InstancedMesh;
  private readonly estelas: THREE.InstancedMesh;
  private readonly marcas: THREE.InstancedMesh;
  private readonly matGlobo: THREE.ShaderMaterial;
  private readonly listaEstelas: Estela[] = [];
  private readonly listaMarcas: Marca[] = [];
  private pendientes: EventoPartida[] = [];
  private partida: Partida | null = null;
  private tAnterior: number | null = null;
  private readonly azar = new Azar(0x5e11);
  private readonly info: EstadoProyectiles = {
    globos: 0, radioDibujado: 0, radioSimulacion: 0, estelas: 0, manchas: 0, anillos: 0, radioAnillo: 0, impactos: 0, ultimo: null,
  };
  private readonly pos: Vec3 = [0, 0, 0];
  private readonly m = new THREE.Matrix4();
  private readonly q = new THREE.Quaternion();
  private readonly v = new THREE.Vector3();
  private readonly s = new THREE.Vector3();
  private readonly c = new THREE.Color();
  private readonly z = new THREE.Vector3(0, 0, 1);

  constructor() {
    this.matGlobo = materialGlobo();
    this.globos = this.instancias(new THREE.SphereGeometry(1, 18, 12), this.matGlobo, MAX_GLOBOS, 'proyectiles_globos', false);
    this.estelas = this.instancias(geometriaEstela(), materialEstela(), MAX_ESTELAS, 'proyectiles_estelas', true);
    this.marcas = this.instancias(new THREE.PlaneGeometry(2, 2), materialMarcas(), MAX_MARCAS, 'proyectiles_marcas', true);
    this.estelas.renderOrder = 2;
    this.marcas.renderOrder = 1;
  }

  private instancias(g: THREE.BufferGeometry, mat: THREE.Material, n: number, nombre: string, color: boolean): THREE.InstancedMesh {
    const m = new THREE.InstancedMesh(g, mat, n);
    m.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    if (color) {
      m.setColorAt(0, this.c.setRGB(1, 1, 1));
      m.instanceColor!.setUsage(THREE.DynamicDrawUsage);
    }
    m.frustumCulled = false;
    m.count = 0;
    m.visible = false;
    m.name = nombre;
    this.grupo.add(m);
    return m;
  }

  /** Eventos del fotograma (se procesan en el próximo `actualizar`). */
  recibir(partida: Partida | null, eventos: readonly { tipo: string }[]): void {
    if (partida !== this.partida) {
      this.limpiar();
      this.partida = partida;
    }
    for (const e of eventos) if (e.tipo === 'proyectil_impacto') this.pendientes.push(e as EventoPartida);
    if (this.pendientes.length > 64) this.pendientes.splice(0, this.pendientes.length - 64);
  }

  limpiar(): void {
    this.listaEstelas.length = 0;
    this.listaMarcas.length = 0;
    this.pendientes = [];
  }

  estado(): EstadoProyectiles {
    return { ...this.info, ultimo: this.info.ultimo && [...this.info.ultimo] as Vec3 };
  }

  /** Por fotograma, después de animar los escupidores (la boca ya está en su sitio). */
  actualizar(tiempo: number): void {
    // Hasta 1 s por fotograma: las marcas envejecen también tras un salto largo del reloj.
    const dt = this.tAnterior === null ? 0 : Math.min(1, Math.max(0, tiempo - this.tAnterior));
    this.tAnterior = tiempo;
    this.matGlobo.uniforms.uTiempo.value = tiempo;
    this.impactos();
    this.dibujarGlobos(dt);
    this.dibujarEstelas(dt);
    this.dibujarMarcas(dt);
  }

  private impactos(): void {
    for (const e of this.pendientes) {
      if (e.tipo !== 'proyectil_impacto') continue;
      this.info.impactos++;
      let pos: Vec3 = e.pos;
      let normal: Vec3 = e.normal;
      if (e.objetivo === 'jugador' || Math.hypot(...normal) < 0.5) {
        // Sobre el jugador: la mancha cae al suelo, a sus pies.
        const suelo = this.partida?.jugador.pos[1] ?? 0;
        pos = [e.pos[0], suelo, e.pos[2]];
        normal = [0, 1, 0];
      }
      const z = this.azar;
      const desfase: Vec3 = [pos[0] + normal[0] * 0.012, pos[1] + normal[1] * 0.012, pos[2] + normal[2] * 0.012];
      this.marca({ anillo: false, pos: desfase, normal, radio: z.entre(0.3, 0.42), t: 0, vida: VIDA_MANCHA * z.entre(0.85, 1.15), semilla: z.sig() });
      const radioArea = this.listaEstelas.find((x) => x.id === e.id)?.radioArea ?? ESCUPIDOR.radioArea;
      this.marca({ anillo: true, pos: [desfase[0] + normal[0] * 0.006, desfase[1] + normal[1] * 0.006, desfase[2] + normal[2] * 0.006], normal, radio: radioArea, t: 0, vida: VIDA_ANILLO, semilla: 0 });
    }
    this.pendientes = [];
  }

  private marca(m: Marca): void {
    if (this.listaMarcas.length >= MAX_MARCAS) {
      // primero se va la mancha más vieja (los anillos duran un instante)
      const i = this.listaMarcas.findIndex((x) => !x.anillo);
      this.listaMarcas.splice(Math.max(0, i), 1);
    }
    this.listaMarcas.push(m);
  }

  private dibujarGlobos(dt: number): void {
    const vivos = new Set<number>();
    let n = 0;
    for (const p of this.partida?.gestor.proyectiles.lista ?? []) {
      if (!p.activo || n >= MAX_GLOBOS) continue;
      const q = this.ajuste?.(p.id, p.pos, this.pos) ? this.pos : p.pos;
      vivos.add(p.id);
      // estela: dirección del último tramo dibujado (la del vuelo si es el primero)
      let e = this.listaEstelas.find((x) => x.id === p.id);
      const ahora = this.v.set(q[0], q[1], q[2]);
      if (!e) {
        e = { id: p.id, pos: ahora.clone(), dir: new THREE.Vector3(...p.dir).normalize().negate(), largo: 0, fundido: 0, radioArea: p.radioArea };
        if (this.listaEstelas.length >= MAX_ESTELAS) this.listaEstelas.shift();
        this.listaEstelas.push(e);
      } else {
        const paso = ahora.distanceTo(e.pos);
        if (paso > 1e-4) {
          e.dir.subVectors(e.pos, ahora).divideScalar(paso);
          e.largo = Math.min(LARGO_ESTELA, e.largo + paso);
        }
        e.pos.copy(ahora);
      }
      // glóbulo: radio real de través, algo estirado en el vuelo
      this.q.setFromUnitVectors(this.z, e.dir);
      this.m.compose(ahora, this.q, this.s.set(p.radio, p.radio, p.radio * ESTIRAMIENTO));
      this.globos.setMatrixAt(n++, this.m);
      this.info.radioDibujado = p.radio;
      this.info.radioSimulacion = p.radio;
      this.info.ultimo = [q[0], q[1], q[2]];
    }
    // las estelas de los que ya no están se apagan donde quedaron
    for (const e of this.listaEstelas) {
      if (e.id >= 0 && !vivos.has(e.id)) e.id = -1;
      if (e.id < 0) e.fundido += dt;
    }
    this.info.globos = n;
    this.cerrar(this.globos, n);
  }

  private dibujarEstelas(_dt: number): void {
    const l = this.listaEstelas;
    let j = 0;
    for (const e of l) if (e.id >= 0 || e.fundido < FUNDIDO_ESTELA) l[j++] = e;
    l.length = j;
    let n = 0;
    for (const e of l) {
      if (n >= MAX_ESTELAS || e.largo < 0.01) continue;
      const k = e.id < 0 ? 1 - e.fundido / FUNDIDO_ESTELA : 1;
      const r = ESCUPIDOR.radioProyectil * 0.8;
      this.q.setFromUnitVectors(this.z, e.dir);
      this.m.compose(e.pos, this.q, this.s.set(r, r, e.largo * (0.4 + 0.6 * k)));
      this.estelas.setMatrixAt(n, this.m);
      this.estelas.setColorAt(n, this.c.setRGB(k, 0, 0));
      n++;
    }
    this.info.estelas = n;
    this.cerrar(this.estelas, n);
  }

  private dibujarMarcas(dt: number): void {
    const l = this.listaMarcas;
    let j = 0;
    for (const m of l) {
      m.t += dt;
      if (m.t < m.vida) l[j++] = m;
    }
    l.length = j;
    let n = 0, manchas = 0, anillos = 0;
    for (const m of l) {
      this.q.setFromUnitVectors(this.z, this.v.set(...m.normal).normalize());
      this.m.compose(this.v.set(...m.pos), this.q, this.s.set(m.radio, m.radio, 1));
      this.marcas.setMatrixAt(n, this.m);
      this.marcas.setColorAt(n, this.c.setRGB(m.anillo ? 1 : 0, Math.min(1, m.t / m.vida), m.semilla));
      n++;
      if (m.anillo) { anillos++; this.info.radioAnillo = m.radio; } else manchas++;
    }
    this.info.manchas = manchas;
    this.info.anillos = anillos;
    this.cerrar(this.marcas, n);
  }

  private cerrar(m: THREE.InstancedMesh, n: number): void {
    m.count = n;
    m.visible = n > 0;
    if (n > 0) {
      m.instanceMatrix.needsUpdate = true;
      if (m.instanceColor) m.instanceColor.needsUpdate = true;
    }
  }
}
