// Efectos de los reptadores, una llamada de dibujo cada uno sea cual sea el número de drones:
// - `Manchas`: sombra de contacto bajo cada dron (un cuadrado horizontal instanciado).
// - `Halos`: resplandor del ojo, un cuadrado de cara a la cámara por dron (aditivo); de lejos no
//   baja de un tamaño mínimo en pantalla, para que el ojo sea lo primero que se ve en la oscuridad.
// - `Chispas`: partículas de la muerte en un único `Points`.
// `EfectosDrones` reúne los tres para que todos los tipos de dron los compartan (tres llamadas en
// total, no tres por tipo).
import * as THREE from 'three';
import type { Azar } from '../../sim/azar';
import { subirRango } from './fundido';
import type { Dron } from '../../sim/enemigos';

function cuadrado(): THREE.InstancedBufferGeometry {
  const g = new THREE.InstancedBufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute([-1, -1, 0, 1, -1, 0, 1, 1, 0, -1, 1, 0], 3));
  g.setIndex([0, 1, 2, 0, 2, 3]);
  g.instanceCount = 0;
  return g;
}

function atributo(g: THREE.InstancedBufferGeometry, nombre: string, n: number, tam: number): THREE.InstancedBufferAttribute {
  const a = new THREE.InstancedBufferAttribute(new Float32Array(n * tam), tam);
  a.setUsage(THREE.DynamicDrawUsage);
  g.setAttribute(nombre, a);
  return a;
}

/** Manchas de sombra en el suelo. */
export class Manchas {
  readonly malla: THREE.Mesh;
  private readonly geo: THREE.InstancedBufferGeometry;
  private readonly datos: THREE.InstancedBufferAttribute;
  private readonly rango = { start: 0, count: 0 };
  private n = 0;

  constructor(private readonly capacidad: number) {
    this.geo = cuadrado();
    this.datos = atributo(this.geo, 'aMancha', capacidad, 4);
    const mat = new THREE.ShaderMaterial({
      vertexShader: /* glsl */ `
        attribute vec4 aMancha; // x, y, z del centro y radio
        varying vec2 vUv;
        void main() {
          vUv = position.xy;
          vec3 p = vec3(aMancha.x + position.x * abs(aMancha.w), aMancha.y, aMancha.z + position.y * abs(aMancha.w));
          gl_Position = projectionMatrix * viewMatrix * vec4(p, 1.0);
        }`,
      fragmentShader: /* glsl */ `
        varying vec2 vUv;
        uniform float uFuerza;
        void main() {
          float d = length(vUv);
          // penumbra ancha y un núcleo oscuro bajo el cuerpo: el dron pesa sobre el suelo
          float a = smoothstep(1.0, 0.15, d);
          float nucleo = smoothstep(0.6, 0.1, d);
          gl_FragColor = vec4(0.0, 0.0, 0.0, min(0.95, (0.65 * a * a + 0.45 * nucleo) * uFuerza));
        }`,
      uniforms: { uFuerza: { value: 0.9 } },
      transparent: true,
      depthWrite: false,
      polygonOffset: true,
      polygonOffsetFactor: -2,
      polygonOffsetUnits: -2,
    });
    this.malla = new THREE.Mesh(this.geo, mat);
    this.malla.frustumCulled = false;
    this.malla.renderOrder = 1;
    this.malla.name = 'reptador_sombras';
  }

  empezar(): void {
    this.n = 0;
  }

  poner(x: number, y: number, z: number, radio: number): void {
    if (this.n >= this.capacidad || radio <= 0.001) return;
    this.datos.setXYZW(this.n++, x, y + 0.012, z, radio);
  }

  terminar(): void {
    this.geo.instanceCount = this.n;
    this.malla.visible = this.n > 0;
    subirRango(this.datos, this.rango, this.n * 4);
  }
}

/** Resplandor de los ojos. */
export class Halos {
  readonly malla: THREE.Mesh;
  private readonly geo: THREE.InstancedBufferGeometry;
  private readonly centro: THREE.InstancedBufferAttribute;
  private readonly color: THREE.InstancedBufferAttribute;
  private readonly rangos = [{ start: 0, count: 0 }, { start: 0, count: 0 }];
  private n = 0;

  constructor(private readonly capacidad: number) {
    this.geo = cuadrado();
    this.centro = atributo(this.geo, 'aCentro', capacidad, 3);
    this.color = atributo(this.geo, 'aColor', capacidad, 4);
    const mat = new THREE.ShaderMaterial({
      vertexShader: /* glsl */ `
        attribute vec3 aCentro;
        attribute vec4 aColor; // rgb (radiancia) y tamaño en metros
        varying vec2 vUv;
        varying vec3 vColor;
        void main() {
          vUv = position.xy;
          vec4 mv = viewMatrix * vec4(aCentro, 1.0);
          float dist = max(0.1, -mv.z);
          // de lejos no baja de ~1,2 % de la distancia (unos píxeles en el móvil) y gana brillo
          float tam = max(aColor.w, dist * 0.012);
          vColor = aColor.rgb * (1.0 + 0.12 * dist);
          // un poco hacia la cámara para que la carcasa no lo tape de frente
          mv.xyz += normalize(-mv.xyz) * 0.06;
          mv.xy += position.xy * tam;
          gl_Position = projectionMatrix * mv;
        }`,
      fragmentShader: /* glsl */ `
        varying vec2 vUv;
        varying vec3 vColor;
        void main() {
          float d = length(vUv);
          float a = max(0.0, 1.0 - d);
          float nucleo = exp(-d * d * 28.0);
          gl_FragColor = vec4(vColor * (a * a * 0.5 + nucleo), 1.0);
        }`,
      blending: THREE.AdditiveBlending,
      transparent: true,
      depthWrite: false,
    });
    this.malla = new THREE.Mesh(this.geo, mat);
    this.malla.frustumCulled = false;
    this.malla.renderOrder = 3;
    this.malla.name = 'reptador_halos';
  }

  empezar(): void {
    this.n = 0;
  }

  poner(p: THREE.Vector3, r: number, g: number, b: number, tam: number): void {
    if (this.n >= this.capacidad || r + g + b < 1e-3) return;
    this.centro.setXYZ(this.n, p.x, p.y, p.z);
    this.color.setXYZW(this.n, r, g, b, tam);
    this.n++;
  }

  terminar(): void {
    this.geo.instanceCount = this.n;
    this.malla.visible = this.n > 0;
    subirRango(this.centro, this.rangos[0], this.n * 3);
    subirRango(this.color, this.rangos[1], this.n * 4);
  }
}

interface Chispa {
  x: number; y: number; z: number;
  vx: number; vy: number; vz: number;
  suelo: number;
  vida: number;
  vidaMax: number;
  tam: number;
  calor: number;
}

/** Chispas de la muerte: caen, rebotan en el suelo y se enfrían de blanco a rojo. */
export class Chispas {
  readonly puntos: THREE.Points;
  private readonly lista: Chispa[] = [];
  private readonly mat: THREE.ShaderMaterial;
  private readonly v2 = new THREE.Vector2();
  private readonly rangos = [{ start: 0, count: 0 }, { start: 0, count: 0 }, { start: 0, count: 0 }];
  /** Chispas que hay en la GPU (para no volver a subir una lista vacía). */
  private subidas = -1;

  constructor(private readonly max: number, private readonly azar: Azar) {
    const g = new THREE.BufferGeometry();
    for (const [n, t] of [['position', 3], ['color', 3], ['tam', 1]] as const) {
      g.setAttribute(n, new THREE.BufferAttribute(new Float32Array(max * t), t).setUsage(THREE.DynamicDrawUsage));
    }
    this.mat = new THREE.ShaderMaterial({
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
    this.puntos = new THREE.Points(g, this.mat);
    this.puntos.frustumCulled = false;
    this.puntos.name = 'reptador_chispas';
    this.puntos.onBeforeRender = (r, _e, cam) => {
      const h = r.getDrawingBufferSize(this.v2).y;
      const fov = (cam as THREE.PerspectiveCamera).fov ?? 60;
      this.mat.uniforms.uEscala.value = h / (2 * Math.tan(THREE.MathUtils.degToRad(fov) / 2));
    };
  }

  get cuantas(): number {
    return this.lista.length;
  }

  /** Ráfaga de `n` chispas desde `p` con velocidad `vel` (m/s), sobre un suelo a `suelo`. */
  rafaga(p: THREE.Vector3, n: number, vel: number, suelo: number): void {
    const z = this.azar;
    for (let i = 0; i < n; i++) {
      if (this.lista.length >= this.max) this.lista.shift();
      const a = z.entre(0, Math.PI * 2);
      const h = z.entre(0.2, 1);
      const v = vel * z.entre(0.35, 1);
      const vida = z.entre(0.25, 0.7);
      this.lista.push({
        x: p.x, y: p.y, z: p.z,
        vx: Math.cos(a) * v * (1 - h * 0.5), vy: h * v, vz: Math.sin(a) * v * (1 - h * 0.5),
        suelo, vida, vidaMax: vida, tam: z.entre(0.012, 0.03), calor: z.entre(0.7, 1.2),
      });
    }
  }

  limpiar(): void {
    this.lista.length = 0;
  }

  avanzar(dt: number): void {
    this.simular(dt);
    this.subir();
  }

  /** Mueve las chispas `dt` s (sin mandarlas a la GPU). */
  simular(dt: number): void {
    const l = this.lista;
    let j = 0;
    for (let i = 0; i < l.length; i++) {
      const c = l[i];
      c.vida -= dt;
      if (c.vida <= 0) continue;
      c.vy -= 9.8 * dt;
      c.x += c.vx * dt; c.y += c.vy * dt; c.z += c.vz * dt;
      if (c.y < c.suelo + 0.005 && c.vy < 0) {
        c.y = c.suelo + 0.005;
        c.vy *= -0.35;
        c.vx *= 0.6; c.vz *= 0.6;
      }
      l[j++] = c;
    }
    l.length = j;
  }

  /** Manda las chispas a la GPU. */
  subir(): void {
    const l = this.lista;
    const j = l.length;
    if (j === 0 && this.subidas === 0) return;
    const g = this.puntos.geometry;
    const pos = g.getAttribute('position') as THREE.BufferAttribute;
    const col = g.getAttribute('color') as THREE.BufferAttribute;
    const tam = g.getAttribute('tam') as THREE.BufferAttribute;
    for (let i = 0; i < j; i++) {
      const c = l[i];
      const k = c.vida / c.vidaMax;
      // blanco azulado → naranja → rojo apagado
      const t = k * c.calor;
      pos.setXYZ(i, c.x, c.y, c.z);
      col.setXYZ(i, 3 * Math.min(1, t * 1.6), 2.2 * t * t, 1.4 * t * t * t);
      tam.setX(i, c.tam * (0.5 + 0.5 * k));
    }
    g.setDrawRange(0, j);
    this.puntos.visible = j > 0;
    subirRango(pos, this.rangos[0], j * 3);
    subirRango(col, this.rangos[1], j * 3);
    subirRango(tam, this.rangos[2], j);
    this.subidas = j;
  }
}

/**
 * Sombras, halos y chispas compartidos por todos los tipos de dron. Cada vista llama a `fotograma`
 * al empezar su `actualizar` (solo el primero del fotograma vacía las listas y mueve las chispas) y a
 * `terminar` al acabar (sube lo que haya).
 */
export class EfectosDrones {
  readonly grupo = new THREE.Group();
  readonly manchas: Manchas;
  readonly halos: Halos;
  readonly chispas: Chispas;
  private ultimo: number | null = null;

  constructor(capacidad: number, azar: Azar, maxChispas = 320) {
    this.manchas = new Manchas(capacidad);
    this.halos = new Halos(capacidad * 2);
    this.chispas = new Chispas(maxChispas, azar);
    this.grupo.name = 'efectos_drones';
    this.grupo.add(this.manchas.malla, this.halos.malla, this.chispas.puntos);
  }

  fotograma(tiempo: number, dt: number): void {
    if (tiempo === this.ultimo) return;
    this.ultimo = tiempo;
    this.manchas.empezar();
    this.halos.empezar();
    this.chispas.simular(dt);
  }

  terminar(): void {
    this.manchas.terminar();
    this.halos.terminar();
    this.chispas.subir();
  }

  // Orden por distancia de todos los drones vivos en cuadro (los tres tipos juntos), una vez por
  // fotograma: los más cercanos se animan en cada fotograma (ver `plan.ts`).
  private tPuestos: number | null = null;
  private readonly puestos = new Map<number, number>();
  private readonly ids: number[] = [];
  private readonly ds: number[] = [];
  private readonly orden: number[] = [];
  private readonly porDistancia = (a: number, b: number) => this.ds[a] - this.ds[b];
  private readonly frustum = new THREE.Frustum();
  private readonly mPuestos = new THREE.Matrix4();
  private readonly esfera = new THREE.Sphere(new THREE.Vector3(), 1.3);

  /**
   * Puesto del dron `id` entre todos los drones vivos en cuadro ordenados por distancia a la cámara
   * (0 = el más cercano; 1e9 si no está en cuadro). Se calcula con la primera llamada de cada fotograma.
   */
  puesto(id: number, cam: THREE.Camera, drones: readonly Dron[], tiempo: number): number {
    if (this.tPuestos !== tiempo) {
      this.tPuestos = tiempo;
      const ids = this.ids, ds = this.ds, orden = this.orden;
      ids.length = ds.length = orden.length = 0;
      this.frustum.setFromProjectionMatrix(this.mPuestos.multiplyMatrices(cam.projectionMatrix, cam.matrixWorldInverse));
      for (const d of drones) {
        if (!d.vivo) continue;
        this.esfera.center.set(d.pos[0], d.pos[1] + 0.6, d.pos[2]);
        if (!this.frustum.intersectsSphere(this.esfera)) continue;
        orden.push(ids.length);
        ids.push(d.id);
        ds.push(this.esfera.center.distanceToSquared(cam.position));
      }
      orden.sort(this.porDistancia);
      this.puestos.clear();
      for (let k = 0; k < orden.length; k++) this.puestos.set(ids[orden[k]], k);
    }
    return this.puestos.get(id) ?? 1e9;
  }

  /** Llamadas de dibujo de los efectos en este fotograma. */
  get llamadas(): number {
    return (this.manchas.malla.visible ? 1 : 0) + (this.halos.malla.visible ? 1 : 0) + (this.chispas.puntos.visible ? 1 : 0);
  }
}
