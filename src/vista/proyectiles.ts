// Proyectiles del escupidor: glóbulos de sellante al rojo con su radio real de la simulación, una
// estela corta, gotas que se desprenden y caen, humo tenue y, al impactar, salpicadura y una mancha que
// se enfría en la superficie durante unos segundos, más el radio real del daño de área un instante.
// Todo instanciado: cinco mallas (cinco llamadas de dibujo como mucho, ninguna si no hay nada) y
// ninguna luz.
//
// Color: radiancia lineal antes de la exposición (2) y de AgX, como el nivel. El núcleo se queda en
// 1,6 (el umbral del bloom es 0,9 en el canal mayor, ver `post.ts`): el bloom le da un halo pequeño
// sin blanquear el glóbulo, que se lee por su rampa de temperatura (blanco amarillento → naranja →
// rojo → oscuro en el borde, un fresnel invertido) y no por el resplandor.

import * as THREE from 'three';
import { subirRango } from './enemigos/fundido';
import { perfil } from '../sim/perfil';

const B_PROYECTILES = perfil.bloque('dib.proyectiles');
import type { Vec3 } from '../nivel/tipos';
import { Azar } from '../sim/azar';
import { ESCUPIDOR } from '../sim/datos/enemigos';
import type { EventoPartida, Partida } from '../sim/partida';

const MAX_GLOBOS = 24;
const MAX_ESTELAS = 32;
const MAX_MARCAS = 32;
const MAX_GOTAS = 160;
const MAX_HUMO = 64;
/** Largo máximo de la estela, m, y lo que tarda en apagarse cuando el glóbulo desaparece, s. */
const LARGO_ESTELA = 0.6;
const FUNDIDO_ESTELA = 0.18;
/** Vida de la mancha (se enfría y se va), s, y del anillo del área, s. */
const VIDA_MANCHA = 5;
const VIDA_ANILLO = 0.4;
/** Alargamiento del glóbulo en el vuelo: 1 + ESTIRAMIENTO · velocidad / 10 m/s (de través, el radio real). */
const ESTIRAMIENTO = 0.35;
/** Gotas y humo que suelta cada glóbulo por segundo, y su vida, s. */
const GOTAS_POR_S = 70;
const HUMO_POR_S = 22;
const VIDA_GOTA = 0.45;
const VIDA_HUMO = 1.1;
const GRAVEDAD = 9.8;

/** Rampa de temperatura común (GLSL): 0 frío y oscuro, 1 núcleo blanco amarillento (radiancia lineal). */
const RAMPA = /* glsl */ `
vec3 rampaCalor( float t ) {
  t = clamp( t, 0.0, 1.0 );
  vec3 c0 = vec3( 0.02, 0.003, 0.0 );   // costra apagada
  vec3 c1 = vec3( 0.26, 0.04, 0.002 );  // rojo oscuro
  vec3 c2 = vec3( 0.8, 0.21, 0.008 );   // naranja (saturado y con algo más de verde: AgX lo vuelve rosado)
  vec3 c3 = vec3( 1.3, 0.55, 0.07 );    // amarillo anaranjado
  vec3 c4 = vec3( 1.6, 1.3, 0.62 );     // casi blanco (≤ 1,6: el bloom no lo quema)
  if ( t < 0.25 ) return mix( c0, c1, t / 0.25 );
  if ( t < 0.5 ) return mix( c1, c2, ( t - 0.25 ) / 0.25 );
  if ( t < 0.78 ) return mix( c2, c3, ( t - 0.5 ) / 0.28 );
  return mix( c3, c4, ( t - 0.78 ) / 0.22 );
}
`;

/** Ruido de valor 3D suave (GLSL), de 0 a 1. */
const RUIDO = /* glsl */ `
float hash3( vec3 p ) { return fract( sin( dot( p, vec3( 127.1, 311.7, 74.7 ) ) ) * 43758.5453 ); }
float ruido3( vec3 p ) {
  vec3 i = floor( p ), f = fract( p );
  f = f * f * ( 3.0 - 2.0 * f );
  float a = mix( mix( hash3( i ), hash3( i + vec3( 1, 0, 0 ) ), f.x ), mix( hash3( i + vec3( 0, 1, 0 ) ), hash3( i + vec3( 1, 1, 0 ) ), f.x ), f.y );
  float b = mix( mix( hash3( i + vec3( 0, 0, 1 ) ), hash3( i + vec3( 1, 0, 1 ) ), f.x ), mix( hash3( i + vec3( 0, 1, 1 ) ), hash3( i + vec3( 1, 1, 1 ) ), f.x ), f.y );
  return mix( a, b, f.z );
}
`;

/**
 * Glóbulo: la piel tiembla (ondas que no cambian el tamaño medio, más fuertes en la cola) y la
 * temperatura sale del ángulo con la vista (fresnel invertido: el centro mira al ojo y está más
 * caliente; el borde, de canto, es la costra que se enfría) con remolinos de ruido que se mueven.
 */
function materialGlobo(): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    uniforms: { uTiempo: { value: 0 } },
    vertexShader: /* glsl */ `
      uniform float uTiempo;
      varying vec3 vNormal;
      varying vec3 vVista;
      varying vec3 vLocal;
      varying float vSemilla;
      void main() {
        vec4 centro = instanceMatrix * vec4( 0.0, 0.0, 0.0, 1.0 );
        float s = fract( sin( dot( centro.xyz, vec3( 12.9898, 78.233, 37.719 ) ) ) * 437.5 ) * 6.2831;
        vSemilla = s;
        float t = uTiempo;
        // temblor: dos modos de onda y un bamboleo de la cola (z+ es hacia atrás, contra el vuelo)
        float onda = sin( position.x * 5.0 + t * 19.0 + s ) * sin( position.y * 4.0 - t * 15.0 )
                   + 0.6 * sin( position.z * 6.0 + t * 27.0 + s * 0.5 );
        float cola = smoothstep( -0.2, 1.0, position.z );
        vec3 p = position * ( 1.0 + 0.07 * onda );
        p.xy += vec2( sin( t * 23.0 + s ), cos( t * 19.0 + s ) ) * 0.12 * cola * cola;
        p.z += 0.18 * cola * ( 0.6 + 0.4 * sin( t * 31.0 + s ) );
        vLocal = position;
        vec4 mv = modelViewMatrix * instanceMatrix * vec4( p, 1.0 );
        vNormal = normalize( mat3( modelViewMatrix ) * mat3( instanceMatrix ) * normal );
        vVista = normalize( - mv.xyz );
        gl_Position = projectionMatrix * mv;
      }`,
    fragmentShader: /* glsl */ `
      uniform float uTiempo;
      varying vec3 vNormal;
      varying vec3 vVista;
      varying vec3 vLocal;
      varying float vSemilla;
      ${RUIDO}
      ${RAMPA}
      void main() {
        float f = clamp( dot( normalize( vNormal ), normalize( vVista ) ), 0.0, 1.0 );
        vec3 q = vLocal * 2.6 + vec3( 0.0, 0.0, - uTiempo * 3.0 ) + vSemilla;
        float n = ruido3( q ) * 0.65 + ruido3( q * 2.3 + 7.1 ) * 0.35;
        // núcleo: centro de cara a la vista; borde: costra (cae a oscuro en la silueta)
        float calor = pow( f, 2.6 ) * ( 0.78 + 0.42 * n ) + 0.08 * n - 0.12 * smoothstep( 0.3, 1.0, vLocal.z );
        gl_FragColor = vec4( rampaCalor( calor ), 1.0 );
      }`,
  });
}

/** Estela: cono abierto desde el glóbulo hacia atrás, aditivo, que se apaga hacia la cola (aire caliente). */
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
        vec4 mv = modelViewMatrix * instanceMatrix * vec4( position, 1.0 );
        vec3 n = normalize( mat3( modelViewMatrix ) * mat3( instanceMatrix ) * normal );
        vBorde = abs( dot( n, normalize( - mv.xyz ) ) );
        vFuerza = instanceColor.r;
        gl_Position = projectionMatrix * mv;
      }`,
    fragmentShader: /* glsl */ `
      varying float vLargo;
      varying float vBorde;
      varying float vFuerza;
      void main() {
        float a = pow( 1.0 - clamp( vLargo, 0.0, 1.0 ), 2.2 ) * vBorde * vBorde * vFuerza;
        gl_FragColor = vec4( vec3( 0.7, 0.16, 0.02 ) * a, 1.0 );
      }`,
    blending: THREE.AdditiveBlending,
    transparent: true,
    depthWrite: false,
    side: THREE.DoubleSide,
  });
}

/** Gotas: esferitas estiradas en su velocidad; `instanceColor.r` = temperatura (1 recién salida). */
function materialGotas(): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    vertexShader: /* glsl */ `
      varying float vCalor;
      varying float vF;
      void main() {
        vCalor = instanceColor.r;
        vec4 mv = modelViewMatrix * instanceMatrix * vec4( position, 1.0 );
        vec3 n = normalize( mat3( modelViewMatrix ) * mat3( instanceMatrix ) * normal );
        vF = clamp( dot( n, normalize( - mv.xyz ) ), 0.0, 1.0 );
        gl_Position = projectionMatrix * mv;
      }`,
    fragmentShader: /* glsl */ `
      varying float vCalor;
      varying float vF;
      ${RAMPA}
      void main() {
        gl_FragColor = vec4( rampaCalor( vCalor * ( 0.55 + 0.45 * vF ) ), 1.0 );
      }`,
  });
}

/**
 * Humo: cuadrados de cara a la cámara con una mancha blanda y algo de ruido; `instanceColor`:
 * r = opacidad (ya con la edad), g = semilla, b = calor (al salir, el humo lleva algo de brillo).
 */
function materialHumo(): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    vertexShader: /* glsl */ `
      varying vec2 vUv;
      varying vec3 vDatos;
      void main() {
        vUv = position.xy;
        vDatos = instanceColor;
        vec4 c = modelViewMatrix * instanceMatrix * vec4( 0.0, 0.0, 0.0, 1.0 );
        float tam = length( instanceMatrix[ 0 ].xyz );
        float g = vDatos.g * 6.2831;
        vec2 xy = mat2( cos( g ), sin( g ), - sin( g ), cos( g ) ) * position.xy;
        gl_Position = projectionMatrix * ( c + vec4( xy * tam, 0.0, 0.0 ) );
      }`,
    fragmentShader: /* glsl */ `
      varying vec2 vUv;
      varying vec3 vDatos;
      ${RUIDO}
      void main() {
        float d = length( vUv );
        float n = ruido3( vec3( vUv * 2.2, vDatos.g * 17.0 ) );
        float a = smoothstep( 1.0, 0.15, d + 0.35 * ( n - 0.5 ) ) * vDatos.r;
        if ( a < 0.004 ) discard;
        vec3 col = mix( vec3( 0.02, 0.018, 0.016 ), vec3( 0.5, 0.12, 0.02 ), vDatos.b );
        gl_FragColor = vec4( col, a );
      }`,
    transparent: true,
    depthWrite: false,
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
        gl_Position = projectionMatrix * modelViewMatrix * instanceMatrix * vec4( position, 1.0 );
      }`,
    fragmentShader: /* glsl */ `
      varying vec2 vUv;
      varying vec3 vDatos;
      ${RUIDO}
      ${RAMPA}
      void main() {
        float d = length( vUv );
        float edad = vDatos.g;
        float s = vDatos.b * 6.2831;
        if ( vDatos.r < 0.5 ) {
          // Mancha de sellante: borde irregular (ruido en el ángulo y en el radio), salpicaduras
          // alrededor; se enfría del naranja al rojo y a una costra negra, con brasas en las grietas
          // que aguantan algo más.
          vec3 sem = vec3( vDatos.b * 37.0, vDatos.b * 11.0, 0.0 );
          float ang = atan( vUv.y, vUv.x );
          vec2 dirA = vec2( cos( ang ), sin( ang ) );
          float borde = 0.6 + 0.2 * ruido3( vec3( dirA * 1.8, 0.0 ) + sem ) + 0.1 * ruido3( vec3( dirA * 4.3, 3.0 ) + sem )
                      + 0.05 * ruido3( vec3( dirA * 9.0, 6.0 ) + sem );
          float a = 1.0 - smoothstep( borde - 0.04, borde, d );
          // salpicaduras sueltas alrededor: gotas redondas a distintos ángulos y distancias
          for ( int k = 0; k < 7; k ++ ) {
            float h1 = fract( sin( float( k ) * 12.9898 + vDatos.b * 78.233 ) * 43758.5 );
            float h2 = fract( sin( float( k ) * 39.346 + vDatos.b * 11.135 ) * 24634.6 );
            float an = h1 * 6.2831;
            vec2 c = vec2( cos( an ), sin( an ) ) * ( 0.72 + 0.24 * h2 );
            float r = 0.03 + 0.05 * fract( h1 * 7.3 );
            a = max( a, 1.0 - smoothstep( r * 0.7, r, length( vUv - c ) ) );
          }
          // temperatura: más caliente en el centro y en las grietas; baja con la edad
          vec2 rg = mat2( 0.8, -0.6, 0.6, 0.8 ) * vUv;
          float grieta = 1.0 - abs( ( ruido3( vec3( rg * 6.0, 9.0 ) + sem ) * 0.6 + ruido3( vec3( rg * 13.0, 4.0 ) + sem ) * 0.4 ) * 2.0 - 1.0 );
          grieta = pow( grieta, 7.0 );
          float centro = 1.0 - smoothstep( 0.0, borde, d );
          float enfr = edad / 0.35;
          float calor = ( 0.55 + 0.3 * centro ) - enfr * 0.75 + grieta * 0.35 * ( 1.0 - smoothstep( 0.2, 0.6, edad ) );
          vec3 costra = vec3( 0.012, 0.010, 0.008 ) * ( 0.7 + 0.6 * ruido3( vec3( vUv * 18.0, 1.0 ) + sem ) );
          vec3 col = calor > 0.0 ? max( rampaCalor( calor ), costra ) : costra;
          a *= ( 1.0 - smoothstep( 0.8, 1.0, edad ) ) * 0.95;
          if ( a < 0.01 ) discard;
          gl_FragColor = vec4( col, a );
        } else {
          // Anillo del daño de área: su radio real, un instante.
          float aro = smoothstep( 0.86, 0.97, d ) * ( 1.0 - smoothstep( 0.97, 1.0, d ) );
          float relleno = 0.07 * ( 1.0 - smoothstep( 0.0, 1.0, d ) ) * step( d, 1.0 );
          float a = ( aro + relleno ) * ( 1.0 - edad ) * ( 1.0 - edad );
          if ( a < 0.01 ) discard;
          gl_FragColor = vec4( vec3( 1.3, 0.45, 0.07 ), a );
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
  /** Gotas y humo pendientes de soltar (fracciones acumuladas). */
  gotas: number;
  humo: number;
  velocidad: number;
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

interface Particula {
  pos: THREE.Vector3;
  vel: THREE.Vector3;
  t: number;
  vida: number;
  tam: number;
  semilla: number;
}

/** Lo que se dibuja ahora (pruebas). */
export interface EstadoProyectiles {
  globos: number;
  /** Radio de través del último glóbulo dibujado, m (el de la simulación). */
  radioDibujado: number;
  /** Radio de la simulación del último proyectil dibujado, m. */
  radioSimulacion: number;
  /** Alargamiento del último glóbulo en la dirección del vuelo (largo / ancho). */
  estiramiento: number;
  estelas: number;
  gotas: number;
  humo: number;
  manchas: number;
  anillos: number;
  /** Radio del último anillo de área dibujado, m. */
  radioAnillo: number;
  impactos: number;
  /** Centro del último glóbulo dibujado. */
  ultimo: Vec3 | null;
  /** Mallas (llamadas de dibujo) visibles ahora. */
  llamadas: number;
}

export class VistaProyectiles {
  readonly grupo = new THREE.Group();
  /** Posición dibujada de un proyectil (sale de la boca real del escupidor); false = la de la simulación. */
  ajuste: ((id: number, pos: Vec3, out: Vec3) => boolean) | null = null;

  private readonly globos: THREE.InstancedMesh;
  private readonly estelas: THREE.InstancedMesh;
  private readonly gotas: THREE.InstancedMesh;
  private readonly humo: THREE.InstancedMesh;
  private readonly marcas: THREE.InstancedMesh;
  private readonly matGlobo: THREE.ShaderMaterial;
  private readonly listaEstelas: Estela[] = [];
  private readonly listaMarcas: Marca[] = [];
  private readonly listaGotas: Particula[] = [];
  private readonly listaHumo: Particula[] = [];
  private pendientes: EventoPartida[] = [];
  private partida: Partida | null = null;
  private tAnterior: number | null = null;
  private readonly azar = new Azar(0x5e11);
  private readonly info: EstadoProyectiles = {
    globos: 0, radioDibujado: 0, radioSimulacion: 0, estiramiento: 1, estelas: 0, gotas: 0, humo: 0,
    manchas: 0, anillos: 0, radioAnillo: 0, impactos: 0, ultimo: null, llamadas: 0,
  };
  private readonly pos: Vec3 = [0, 0, 0];
  private readonly m = new THREE.Matrix4();
  private readonly q = new THREE.Quaternion();
  private readonly v = new THREE.Vector3();
  private readonly w = new THREE.Vector3();
  private readonly s = new THREE.Vector3();
  private readonly c = new THREE.Color();
  private readonly z = new THREE.Vector3(0, 0, 1);

  constructor() {
    this.matGlobo = materialGlobo();
    this.globos = this.instancias(new THREE.SphereGeometry(1, 24, 16), this.matGlobo, MAX_GLOBOS, 'proyectiles_globos', false);
    this.estelas = this.instancias(geometriaEstela(), materialEstela(), MAX_ESTELAS, 'proyectiles_estelas', true);
    this.gotas = this.instancias(new THREE.IcosahedronGeometry(1, 1), materialGotas(), MAX_GOTAS, 'proyectiles_gotas', true);
    this.humo = this.instancias(new THREE.PlaneGeometry(2, 2), materialHumo(), MAX_HUMO, 'proyectiles_humo', true);
    this.marcas = this.instancias(new THREE.PlaneGeometry(2, 2), materialMarcas(), MAX_MARCAS, 'proyectiles_marcas', true);
    this.marcas.renderOrder = 1;
    this.estelas.renderOrder = 2;
    this.humo.renderOrder = 3;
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
    this.listaGotas.length = 0;
    this.listaHumo.length = 0;
    this.pendientes = [];
  }

  estado(): EstadoProyectiles {
    return { ...this.info, ultimo: this.info.ultimo && [...this.info.ultimo] as Vec3 };
  }

  /** Por fotograma, después de animar los escupidores (la boca ya está en su sitio). */
  actualizar(tiempo: number): void {
    const t0 = perfil.ahora();
    // Hasta 1 s por fotograma: las marcas envejecen también tras un salto largo del reloj.
    const dt = this.tAnterior === null ? 0 : Math.min(1, Math.max(0, tiempo - this.tAnterior));
    this.tAnterior = tiempo;
    this.matGlobo.uniforms.uTiempo.value = tiempo;
    this.impactos();
    this.dibujarGlobos(dt);
    this.dibujarEstelas();
    this.dibujarParticulas(dt);
    this.dibujarMarcas(dt);
    this.info.llamadas = (this.globos.visible ? 1 : 0) + (this.estelas.visible ? 1 : 0) + (this.gotas.visible ? 1 : 0)
      + (this.humo.visible ? 1 : 0) + (this.marcas.visible ? 1 : 0);
    B_PROYECTILES.sumar(t0);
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
      // salpicadura: gotas que saltan de la superficie y una bocanada de humo
      const n = this.v.set(...normal).normalize();
      for (let i = 0; i < 14; i++) {
        this.w.set(z.entre(-1, 1), z.entre(-1, 1), z.entre(-1, 1)).addScaledVector(n, 1.4).normalize().multiplyScalar(z.entre(1.2, 3.2));
        this.particula(this.listaGotas, MAX_GOTAS, desfase, this.w, VIDA_GOTA * z.entre(0.6, 1.2), z.entre(0.012, 0.03));
      }
      for (let i = 0; i < 5; i++) {
        this.w.set(z.entre(-0.3, 0.3), z.entre(0.2, 0.5), z.entre(-0.3, 0.3)).addScaledVector(n, 0.3);
        this.particula(this.listaHumo, MAX_HUMO, desfase, this.w, VIDA_HUMO * z.entre(0.9, 1.4), z.entre(0.12, 0.2));
      }
    }
    this.pendientes = [];
  }

  /** Nueva partícula (reutiliza las que ya acabaron: sin reservas mientras vuela un proyectil). */
  private particula(lista: Particula[], max: number, pos: Vec3 | THREE.Vector3, vel: THREE.Vector3, vida: number, tam: number): void {
    if (lista.length >= max) this.libres.push(lista.shift()!);
    const p = this.libres.pop() ?? { pos: new THREE.Vector3(), vel: new THREE.Vector3(), t: 0, vida: 0, tam: 0, semilla: 0 };
    if (Array.isArray(pos)) p.pos.set(pos[0], pos[1], pos[2]); else p.pos.copy(pos);
    p.vel.copy(vel);
    p.t = 0; p.vida = vida; p.tam = tam; p.semilla = this.azar.sig();
    lista.push(p);
  }
  private readonly libres: Particula[] = [];
  private readonly o = new THREE.Vector3();
  private readonly vTmp = new THREE.Vector3();

  private marca(m: Marca): void {
    if (this.listaMarcas.length >= MAX_MARCAS) {
      // primero se va la mancha más vieja (los anillos duran un instante)
      const i = this.listaMarcas.findIndex((x) => !x.anillo);
      this.listaMarcas.splice(Math.max(0, i), 1);
    }
    this.listaMarcas.push(m);
  }

  private dibujarGlobos(dt: number): void {
    const vivos = this.vivos;
    vivos.clear();
    const z = this.azar;
    let n = 0;
    for (const p of this.partida?.gestor.proyectiles.lista ?? []) {
      if (!p.activo || n >= MAX_GLOBOS) continue;
      const q = this.ajuste?.(p.id, p.pos, this.pos) ? this.pos : p.pos;
      vivos.add(p.id);
      // estela: dirección del último tramo dibujado (la del vuelo si es el primero)
      let e = this.listaEstelas.find((x) => x.id === p.id);
      const ahora = this.v.set(q[0], q[1], q[2]);
      if (!e) {
        e = {
          id: p.id, pos: ahora.clone(), dir: new THREE.Vector3(...p.dir).normalize().negate(), largo: 0, fundido: 0,
          radioArea: p.radioArea, gotas: 0, humo: 0, velocidad: p.velocidad,
        };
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
      e.velocidad = p.velocidad;
      // glóbulo: radio real de través, estirado en el vuelo según la velocidad (la cola es +z local)
      const estira = 1 + ESTIRAMIENTO * Math.min(2, p.velocidad / 10);
      this.q.setFromUnitVectors(this.z, e.dir);
      this.m.compose(ahora, this.q, this.s.set(p.radio, p.radio, p.radio * estira));
      this.globos.setMatrixAt(n++, this.m);
      this.info.radioDibujado = p.radio;
      this.info.radioSimulacion = p.radio;
      this.info.estiramiento = estira;
      const u = (this.info.ultimo ??= [0, 0, 0]);
      u[0] = q[0]; u[1] = q[1]; u[2] = q[2];
      // gotas y humo que se desprenden de la cola
      if (dt > 0) {
        e.gotas += GOTAS_POR_S * dt;
        e.humo += HUMO_POR_S * dt;
        const vel = this.w.copy(e.dir).multiplyScalar(-p.velocidad);
        // (mismo orden de sorteos que antes: el azar con semilla da las mismas gotas)
        const o = this.o, v = this.vTmp;
        for (; e.gotas >= 1; e.gotas--) {
          o.copy(ahora).addScaledVector(e.dir, p.radio * 0.8 + z.entre(0, p.velocidad * dt));
          const ox = z.entre(-1, 1), oy = z.entre(-1, 1), oz = z.entre(-1, 1);
          o.x += ox * p.radio * 0.5; o.y += oy * p.radio * 0.5; o.z += oz * p.radio * 0.5;
          v.copy(vel).multiplyScalar(z.entre(0.05, 0.3));
          const vx = z.entre(-0.8, 0.8), vy = z.entre(-0.3, 0.9), vz = z.entre(-0.8, 0.8);
          v.x += vx; v.y += vy; v.z += vz;
          this.particula(this.listaGotas, MAX_GOTAS, o, v, VIDA_GOTA * z.entre(0.5, 1.1), p.radio * z.entre(0.09, 0.2));
        }
        for (; e.humo >= 1; e.humo--) {
          o.copy(ahora).addScaledVector(e.dir, p.radio * z.entre(1, 2.5));
          v.set(z.entre(-0.15, 0.15), z.entre(0.15, 0.4), z.entre(-0.15, 0.15)).addScaledVector(vel, 0.04);
          this.particula(this.listaHumo, MAX_HUMO, o, v, VIDA_HUMO * z.entre(0.7, 1.2), p.radio * z.entre(0.7, 1.1));
        }
      }
    }
    // las estelas de los que ya no están se apagan donde quedaron
    for (const e of this.listaEstelas) {
      if (e.id >= 0 && !vivos.has(e.id)) e.id = -1;
      if (e.id < 0) e.fundido += dt;
    }
    this.info.globos = n;
    this.cerrar(this.globos, n);
  }

  private dibujarEstelas(): void {
    const l = this.listaEstelas;
    let j = 0;
    for (const e of l) if (e.id >= 0 || e.fundido < FUNDIDO_ESTELA) l[j++] = e;
    l.length = j;
    let n = 0;
    for (const e of l) {
      if (n >= MAX_ESTELAS || e.largo < 0.01) continue;
      const k = e.id < 0 ? 1 - e.fundido / FUNDIDO_ESTELA : 1;
      const r = ESCUPIDOR.radioProyectil * 0.7;
      this.q.setFromUnitVectors(this.z, e.dir);
      this.m.compose(e.pos, this.q, this.s.set(r, r, e.largo * (0.4 + 0.6 * k)));
      this.estelas.setMatrixAt(n, this.m);
      this.estelas.setColorAt(n, this.c.setRGB(k, 0, 0));
      n++;
    }
    this.info.estelas = n;
    this.cerrar(this.estelas, n);
  }

  /** Mueve gotas (caen con la gravedad y se enfrían) y humo (sube, crece y se disipa) y los dibuja. */
  private dibujarParticulas(dt: number): void {
    envejecer(this.listaGotas, dt, this.libres);
    envejecer(this.listaHumo, dt, this.libres);
    let n = 0;
    for (const p of this.listaGotas) {
      p.vel.y -= GRAVEDAD * dt;
      p.pos.addScaledVector(p.vel, dt);
      const u = p.t / p.vida;
      const vel = p.vel.length();
      if (vel > 1e-3) this.q.setFromUnitVectors(this.z, this.w.copy(p.vel).divideScalar(vel));
      const tam = p.tam * (1 - 0.5 * u);
      this.m.compose(p.pos, this.q, this.s.set(tam, tam, tam * (1 + Math.min(2.5, vel * 0.5))));
      this.gotas.setMatrixAt(n, this.m);
      this.gotas.setColorAt(n, this.c.setRGB(Math.max(0, 0.95 - u * 1.1), 0, 0));
      n++;
    }
    this.info.gotas = n;
    this.cerrar(this.gotas, n);
    n = 0;
    for (const p of this.listaHumo) {
      p.vel.multiplyScalar(Math.exp(-1.5 * dt));
      p.vel.y += 0.25 * dt;
      p.pos.addScaledVector(p.vel, dt);
      const u = p.t / p.vida;
      const tam = p.tam * (1 + 2.2 * u);
      this.m.compose(p.pos, this.q.identity(), this.s.set(tam, tam, tam));
      this.humo.setMatrixAt(n, this.m);
      // opacidad: entra rápido y se disipa; muy tenue (humo de sellante, no una nube)
      const a = 0.22 * Math.min(1, u * 6) * (1 - u) * (1 - u);
      this.humo.setColorAt(n, this.c.setRGB(a, p.semilla, Math.max(0, 1 - u * 5)));
      n++;
    }
    this.info.humo = n;
    this.cerrar(this.humo, n);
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

  /** Fija el recuento y sube solo las instancias usadas. */
  private cerrar(m: THREE.InstancedMesh, n: number): void {
    m.count = n;
    m.visible = n > 0;
    if (n > 0) {
      let r = this.rangos.get(m);
      if (!r) this.rangos.set(m, (r = [{ start: 0, count: 0 }, { start: 0, count: 0 }]));
      subirRango(m.instanceMatrix, r[0], n * 16);
      if (m.instanceColor) subirRango(m.instanceColor, r[1], n * 3);
    }
  }
  private readonly rangos = new Map<THREE.InstancedMesh, { start: number; count: number }[]>();
  private readonly vivos = new Set<number>();
}

/** Avanza la edad de las partículas y quita las que han acabado (en el sitio; van a `libres`). */
function envejecer(l: Particula[], dt: number, libres: Particula[]): void {
  let j = 0;
  for (const p of l) { p.t += dt; if (p.t < p.vida) l[j++] = p; else libres.push(p); }
  l.length = j;
}
