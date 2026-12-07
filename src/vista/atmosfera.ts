// Atmósfera: polvo en suspensión iluminado por los haces, halos en las luminarias y
// conos de luz falsos. Tres llamadas de dibujo en total, todo aditivo y sin escribir profundidad.
import * as THREE from 'three';
import type { DatosNivel } from '../nivel/tipos';
import type { Caja } from './geometria';
import { MAX_LUCES_NIVEL, type UniformesNivel } from './materiales';

/** Generador con semilla (LCG) para repartir el polvo siempre igual. */
function azarConSemilla(semilla: number): () => number {
  let s = semilla >>> 0;
  return () => ((s = (Math.imul(s, 1664525) + 1013904223) >>> 0) / 4294967296);
}

export interface UniformesAtmosfera {
  uTiempo: { value: number };
  uLinPos: { value: THREE.Vector3 };
  uLinDir: { value: THREE.Vector3 };
  uLinOn: { value: number };
  uEscalaPx: { value: number };
}

/**
 * Intensidad de las capas aditivas. Se ajustaron con exposición 1; desde H0.8 el visor usa
 * exposición 2 (la de los renders de Blender), así que van a la mitad para conservar su aspecto.
 */
const INTENSIDAD = 0.5;

const LUCES_GLSL = /* glsl */ `
uniform vec4 uLuces[${MAX_LUCES_NIVEL}];
uniform vec4 uParpadeo;
float brilloLuz( int i ) {
  vec4 l = uLuces[ i ];
  return l.w * ( distance( l.xyz, uParpadeo.xyz ) < 0.05 ? uParpadeo.w : 1.0 );
}
`;

export class Atmosfera {
  readonly grupo = new THREE.Group();
  readonly u: UniformesAtmosfera;
  private readonly polvo: THREE.Points;
  private readonly conos: THREE.Mesh;
  private readonly halos: THREE.Mesh;

  constructor(datos: DatosNivel, volumenes: Caja[], un: UniformesNivel) {
    this.u = {
      uTiempo: { value: 0 },
      uLinPos: { value: new THREE.Vector3() },
      uLinDir: { value: new THREE.Vector3(0, 0, -1) },
      uLinOn: { value: 0 },
      uEscalaPx: { value: 400 },
    };
    const comunes = { uLuces: un.uLuces, uParpadeo: un.uParpadeo, ...this.u };
    this.polvo = this.crearPolvo(volumenes, comunes);
    this.conos = this.crearConos(datos, comunes);
    this.halos = this.crearHalos(datos, comunes);
    this.grupo.add(this.conos, this.polvo, this.halos);
  }

  /** Polvo y conos se quitan en calidad baja; los halos son baratos y se quedan. */
  calidad(atmosfera: boolean): void {
    this.polvo.visible = atmosfera;
    this.conos.visible = atmosfera;
  }

  private crearPolvo(volumenes: Caja[], uniforms: Record<string, THREE.IUniform>): THREE.Points {
    const azar = azarConSemilla(20261206);
    const vol = volumenes.map((c) => (c.max[0] - c.min[0]) * (c.max[1] - c.min[1]) * (c.max[2] - c.min[2]));
    const total = vol.reduce((a, b) => a + b, 0) || 1;
    const N = 2600;
    const pos: number[] = [], fase: number[] = [];
    volumenes.forEach((c, i) => {
      const n = Math.round((N * vol[i]) / total);
      for (let k = 0; k < n; k++) {
        pos.push(
          c.min[0] + azar() * (c.max[0] - c.min[0]),
          c.min[1] + 0.1 + azar() * (c.max[1] - c.min[1] - 0.2),
          c.min[2] + azar() * (c.max[2] - c.min[2]),
        );
        fase.push(azar(), azar(), azar(), azar());
      }
    });
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    g.setAttribute('fase', new THREE.Float32BufferAttribute(fase, 4));
    const m = new THREE.ShaderMaterial({
      uniforms,
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      vertexShader: /* glsl */ `
        attribute vec4 fase;
        uniform float uTiempo, uLinOn, uEscalaPx;
        uniform vec3 uLinPos, uLinDir;
        varying float vBrillo;
        ${LUCES_GLSL}
        void main() {
          float t = uTiempo;
          vec3 p = position;
          // deriva lenta y remolinos suaves; cae muy despacio y vuelve a subir (ciclo de 40 s)
          p.x += sin( t * ( 0.11 + fase.x * 0.1 ) + fase.y * 6.283 ) * 0.25;
          p.z += cos( t * ( 0.09 + fase.z * 0.1 ) + fase.w * 6.283 ) * 0.25;
          p.y += sin( t * 0.05 + fase.x * 6.283 ) * 0.3 + sin( t * 0.7 + fase.w * 20.0 ) * 0.02;
          float b = 0.0;
          for ( int i = 0; i < ${MAX_LUCES_NIVEL}; i ++ ) {
            vec3 d = p - uLuces[ i ].xyz;
            float h = - d.y;
            if ( h <= 0.0 ) continue;
            float rc = 0.3 + 0.42 * h;
            b += brilloLuz( i ) * ( 1.0 - smoothstep( rc * 0.4, rc, length( d.xz ) ) ) / ( 1.0 + 0.5 * h * h );
          }
          vec3 dl = p - uLinPos;
          float dist = length( dl );
          b += uLinOn * smoothstep( 0.88, 0.97, dot( dl / dist, uLinDir ) ) * 2.5 / ( 1.0 + 0.35 * dist * dist );
          vec4 mv = modelViewMatrix * vec4( p, 1.0 );
          gl_Position = projectionMatrix * mv;
          float z = - mv.z;
          float tam = uEscalaPx * ( 0.004 + 0.004 * fase.y ) / z;
          gl_PointSize = clamp( tam, 1.0, 5.0 );
          // un punto más pequeño que un píxel aporta menos luz; muy cerca se desvanece
          vBrillo = b * min( 1.0, tam * tam ) * smoothstep( 0.25, 0.8, z ) * ( 0.4 + 0.6 * fase.z );
        }`,
      fragmentShader: /* glsl */ `
        varying float vBrillo;
        void main() {
          vec2 c = gl_PointCoord * 2.0 - 1.0;
          float a = max( 0.0, 1.0 - dot( c, c ) );
          gl_FragColor = vec4( vec3( 1.0, 0.96, 0.9 ) * vBrillo * a * ${(0.22 * INTENSIDAD).toFixed(4)}, 1.0 );
        }`,
    });
    const p = new THREE.Points(g, m);
    p.frustumCulled = false;
    p.renderOrder = 2;
    return p;
  }

  /** Haces bajo las luminarias de techo: troncos de pirámide abiertos con brillo que cae hacia el suelo. */
  private crearConos(datos: DatosNivel, uniforms: Record<string, THREE.IUniform>): THREE.Mesh {
    const pos: number[] = [], nor: number[] = [], dat: number[] = [], idx: number[] = [];
    datos.luces.forEach((l, i) => {
      if (l.tipo !== 'techo' || i >= MAX_LUCES_NIVEL) return;
      const [x, y, z] = l.pos;
      const alto = y - 0.05;
      const a0 = [0.15, 0.45], a1 = [0.75, 1.1]; // semiejes arriba y abajo (x, z)
      const esquinas = (a: number[], yy: number) => [[x - a[0], yy, z - a[1]], [x + a[0], yy, z - a[1]], [x + a[0], yy, z + a[1]], [x - a[0], yy, z + a[1]]];
      const arriba = esquinas(a0, y - 0.02), abajo = esquinas(a1, y - alto);
      for (let k = 0; k < 4; k++) {
        const k2 = (k + 1) % 4;
        const quad = [arriba[k], arriba[k2], abajo[k2], abajo[k]];
        const e1 = new THREE.Vector3().subVectors(new THREE.Vector3(...quad[1]), new THREE.Vector3(...quad[0]));
        const e2 = new THREE.Vector3().subVectors(new THREE.Vector3(...quad[3]), new THREE.Vector3(...quad[0]));
        const n = e1.cross(e2).normalize();
        const b = pos.length / 3;
        quad.forEach((q, j) => {
          pos.push(...q);
          nor.push(n.x, n.y, n.z);
          dat.push(j < 2 ? 0 : 1, i, j === 0 || j === 3 ? 0 : 1, 0);
        });
        idx.push(b, b + 1, b + 2, b, b + 2, b + 3);
      }
    });
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
    g.setAttribute('dato', new THREE.Float32BufferAttribute(dat, 4));
    g.setIndex(idx);
    const m = new THREE.ShaderMaterial({
      uniforms,
      transparent: true,
      depthWrite: false,
      side: THREE.DoubleSide,
      blending: THREE.AdditiveBlending,
      vertexShader: /* glsl */ `
        attribute vec4 dato;
        varying float vAbajo, vBrillo, vDist, vLado;
        varying vec3 vN, vV;
        ${LUCES_GLSL}
        void main() {
          vec4 mv = modelViewMatrix * vec4( position, 1.0 );
          vN = normalize( normalMatrix * normal );
          vV = normalize( - mv.xyz );
          vAbajo = dato.x;
          vLado = dato.z;
          vDist = - mv.z;
          vBrillo = brilloLuz( int( dato.y + 0.5 ) );
          gl_Position = projectionMatrix * mv;
        }`,
      fragmentShader: /* glsl */ `
        varying float vAbajo, vBrillo, vDist, vLado;
        varying vec3 vN, vV;
        void main() {
          // cada cara se desvanece hacia sus aristas laterales y hacia el suelo: sin bordes duros
          float frente = abs( dot( normalize( vN ), normalize( vV ) ) );
          float lado = sin( 3.14159 * vLado );
          float a = lado * lado * frente * pow( 1.0 - vAbajo, 2.2 ) * smoothstep( 0.5, 2.0, vDist );
          gl_FragColor = vec4( vec3( 0.75, 0.85, 1.0 ) * a * vBrillo * ${(0.009 * INTENSIDAD).toFixed(5)}, 1.0 );
        }`,
    });
    const mesh = new THREE.Mesh(g, m);
    mesh.frustumCulled = false;
    mesh.renderOrder = 1;
    return mesh;
  }

  private crearHalos(datos: DatosNivel, uniforms: Record<string, THREE.IUniform>): THREE.Mesh {
    const centro: number[] = [], esquina: number[] = [], dat: number[] = [], col: number[] = [], idx: number[] = [];
    datos.luces.forEach((l, i) => {
      if (i >= MAX_LUCES_NIVEL) return;
      const emerg = l.tipo === 'emergencia';
      const nivel = Math.max(...l.color);
      const tam = emerg ? 0.4 : 0.3 + 0.35 * nivel;
      const c = l.color.map((v) => v / nivel);
      const b = centro.length / 3;
      for (const [sx, sy] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) {
        centro.push(l.pos[0], l.pos[1] - (emerg ? 0 : 0.03), l.pos[2] + (emerg ? 0.06 : 0));
        esquina.push(sx, sy);
        dat.push(tam, emerg ? 1.6 : 0.5 + 0.9 * nivel, i, emerg ? 1 : 0);
        col.push(c[0], c[1], c[2]);
      }
      idx.push(b, b + 1, b + 2, b, b + 2, b + 3);
    });
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(centro, 3));
    g.setAttribute('esquina', new THREE.Float32BufferAttribute(esquina, 2));
    g.setAttribute('dato', new THREE.Float32BufferAttribute(dat, 4));
    g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
    g.setIndex(idx);
    const m = new THREE.ShaderMaterial({
      uniforms: { ...uniforms, uPulso: { value: 1 } },
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      vertexShader: /* glsl */ `
        attribute vec2 esquina;
        attribute vec4 dato;
        attribute vec3 color;
        uniform float uPulso;
        varying vec2 vUv;
        varying vec3 vColor;
        ${LUCES_GLSL}
        void main() {
          vec4 mv = modelViewMatrix * vec4( position, 1.0 );
          float d = length( mv.xyz );
          // se adelanta hacia la cámara para no quedar cortado por el techo donde está empotrada
          mv.xyz += normalize( - mv.xyz ) * min( 0.35, d * 0.5 );
          mv.xy += esquina * dato.x;
          vUv = esquina;
          float b = brilloLuz( int( dato.z + 0.5 ) ) / max( uLuces[ int( dato.z + 0.5 ) ].w, 1e-3 );
          vColor = color * dato.y * b * ( dato.w > 0.5 ? uPulso : 1.0 ) * smoothstep( 0.3, 1.2, d );
          gl_Position = projectionMatrix * mv;
        }`,
      fragmentShader: /* glsl */ `
        varying vec2 vUv;
        varying vec3 vColor;
        void main() {
          float r2 = dot( vUv, vUv );
          float a = ( exp( - r2 * 9.0 ) * 0.12 + exp( - r2 * 40.0 ) * 0.2 ) * ${INTENSIDAD.toFixed(2)};
          a *= 1.0 - smoothstep( 0.7, 1.0, r2 );
          gl_FragColor = vec4( vColor * a, 1.0 );
        }`,
    });
    const mesh = new THREE.Mesh(g, m);
    mesh.frustumCulled = false;
    mesh.renderOrder = 3;
    return mesh;
  }

  /** Uniforme del pulso de la baliza (halo rojo). */
  pulso(v: number): void {
    (this.halos.material as THREE.ShaderMaterial).uniforms.uPulso.value = v;
  }
}
