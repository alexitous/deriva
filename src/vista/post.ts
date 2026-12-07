// Posprocesado: la escena se dibuja en un búfer lineal de coma flotante (R11G11B10 si la GPU puede
// dibujar en él: la mitad de memoria y de ancho de banda que RGBA16F); una cadena corta de
// bloom (solo lo que pasa del umbral: luminarias, pantallas y tiras de luz; el umbral está en
// radiancia de escena, antes de la exposición 2, y lo pasan los textos claros de las pantallas) y una pasada final combinada con
// exposición, tone mapping AgX, viñeta, grano y aberración cromática.
import * as THREE from 'three';

const VERT = /* glsl */ `
varying vec2 vUv;
void main() {
  vUv = position.xy * 0.5 + 0.5;
  gl_Position = vec4( position.xy, 0.0, 1.0 );
}`;

/** Triángulo que cubre la pantalla. */
function triangulo(): THREE.BufferGeometry {
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute([-1, -1, 0, 3, -1, 0, -1, 3, 0], 3));
  return g;
}

const NIVELES_BLOOM = 5;
/** Bloom reducido (calidad media): empieza a un cuarto de resolución (nivel 1) y usa tres niveles. */
const PRIMERO_REDUCIDO = 1;
const NIVELES_REDUCIDO = 3;

export interface OpcionesPost {
  bloom: boolean;
  /** Bloom a un cuarto de resolución y con tres niveles. */
  bloomReducido?: boolean;
  efectos: boolean;
  msaa: number;
}

/** Formato de los búferes intermedios: R11G11B10 si se puede dibujar en él, si no RGBA16F. */
export function formatoBufer(gl: WebGL2RenderingContext | null): { type: THREE.TextureDataType; format: THREE.PixelFormat; nombre: string } {
  if (gl?.getExtension('EXT_color_buffer_float')) return { type: THREE.UnsignedInt101111Type, format: THREE.RGBFormat, nombre: 'R11G11B10F' };
  return { type: THREE.HalfFloatType, format: THREE.RGBAFormat, nombre: 'RGBA16F' };
}

export class Post {
  readonly escena: THREE.WebGLRenderTarget;
  private readonly bajada: THREE.WebGLRenderTarget[] = [];
  private readonly subida: THREE.WebGLRenderTarget[] = [];
  private readonly camara = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
  private readonly cuadro: THREE.Mesh;
  private readonly matUmbral: THREE.ShaderMaterial;
  private readonly matBajar: THREE.ShaderMaterial;
  private readonly matSubir: THREE.ShaderMaterial;
  readonly matFinal: THREE.ShaderMaterial;
  private op: OpcionesPost = { bloom: true, bloomReducido: false, efectos: true, msaa: 4 };
  private w = 1;
  private h = 1;
  /** Formato de los búferes (para el diagnóstico). */
  readonly formato: string;

  constructor(gl: WebGL2RenderingContext | null = null) {
    const f = formatoBufer(gl);
    this.formato = f.nombre;
    const rt = (w: number, h: number) => new THREE.WebGLRenderTarget(w, h, {
      type: f.type, format: f.format, depthBuffer: false,
      minFilter: THREE.LinearFilter, magFilter: THREE.LinearFilter, generateMipmaps: false,
    });
    this.escena = new THREE.WebGLRenderTarget(1, 1, { type: f.type, format: f.format, depthBuffer: true, samples: 4 });
    for (let i = 0; i < NIVELES_BLOOM; i++) { this.bajada.push(rt(1, 1)); this.subida.push(rt(1, 1)); }

    this.matUmbral = new THREE.ShaderMaterial({
      uniforms: { tFuente: { value: null }, uUmbral: { value: 0.9 }, uRodilla: { value: 0.6 }, uTexel: { value: new THREE.Vector2() } },
      vertexShader: VERT,
      fragmentShader: /* glsl */ `
        uniform sampler2D tFuente; uniform float uUmbral, uRodilla; uniform vec2 uTexel;
        varying vec2 vUv;
        vec3 filtro( vec3 c ) {
          float l = max( c.r, max( c.g, c.b ) );
          float s = clamp( l - uUmbral + uRodilla, 0.0, 2.0 * uRodilla );
          s = s * s / ( 4.0 * uRodilla + 1e-4 );
          return c * max( s, l - uUmbral ) / max( l, 1e-4 );
        }
        void main() {
          // 4 muestras (media de un bloque 4×4 por el filtrado bilineal) con peso anti-parpadeo
          vec3 a = texture2D( tFuente, vUv + uTexel * vec2( -1.0, -1.0 ) ).rgb;
          vec3 b = texture2D( tFuente, vUv + uTexel * vec2( 1.0, -1.0 ) ).rgb;
          vec3 c = texture2D( tFuente, vUv + uTexel * vec2( -1.0, 1.0 ) ).rgb;
          vec3 d = texture2D( tFuente, vUv + uTexel * vec2( 1.0, 1.0 ) ).rgb;
          vec3 s = vec3( 0.0 ); float wt = 0.0;
          vec3 m[4]; m[0] = a; m[1] = b; m[2] = c; m[3] = d;
          for ( int i = 0; i < 4; i ++ ) { vec3 f = filtro( min( m[ i ], vec3( 60.0 ) ) ); float w = 1.0 / ( 1.0 + max( f.r, max( f.g, f.b ) ) ); s += f * w; wt += w; }
          gl_FragColor = vec4( s / wt, 1.0 );
        }`,
      depthTest: false, depthWrite: false,
    });
    this.matBajar = new THREE.ShaderMaterial({
      uniforms: { tFuente: { value: null }, uTexel: { value: new THREE.Vector2() } },
      vertexShader: VERT,
      fragmentShader: /* glsl */ `
        uniform sampler2D tFuente; uniform vec2 uTexel; varying vec2 vUv;
        void main() {
          vec3 c = texture2D( tFuente, vUv ).rgb * 4.0;
          c += texture2D( tFuente, vUv + uTexel * vec2( -1.0, -1.0 ) ).rgb;
          c += texture2D( tFuente, vUv + uTexel * vec2( 1.0, -1.0 ) ).rgb;
          c += texture2D( tFuente, vUv + uTexel * vec2( -1.0, 1.0 ) ).rgb;
          c += texture2D( tFuente, vUv + uTexel * vec2( 1.0, 1.0 ) ).rgb;
          gl_FragColor = vec4( c / 8.0, 1.0 );
        }`,
      depthTest: false, depthWrite: false,
    });
    this.matSubir = new THREE.ShaderMaterial({
      uniforms: { tFuente: { value: null }, tBase: { value: null }, uTexel: { value: new THREE.Vector2() }, uMezcla: { value: 0.6 } },
      vertexShader: VERT,
      fragmentShader: /* glsl */ `
        uniform sampler2D tFuente, tBase; uniform vec2 uTexel; uniform float uMezcla; varying vec2 vUv;
        void main() {
          vec3 c = vec3( 0.0 );
          c += texture2D( tFuente, vUv + uTexel * vec2( -1.0, 0.0 ) ).rgb * 2.0;
          c += texture2D( tFuente, vUv + uTexel * vec2( 1.0, 0.0 ) ).rgb * 2.0;
          c += texture2D( tFuente, vUv + uTexel * vec2( 0.0, -1.0 ) ).rgb * 2.0;
          c += texture2D( tFuente, vUv + uTexel * vec2( 0.0, 1.0 ) ).rgb * 2.0;
          c += texture2D( tFuente, vUv + uTexel * vec2( -1.0, -1.0 ) ).rgb;
          c += texture2D( tFuente, vUv + uTexel * vec2( 1.0, -1.0 ) ).rgb;
          c += texture2D( tFuente, vUv + uTexel * vec2( -1.0, 1.0 ) ).rgb;
          c += texture2D( tFuente, vUv + uTexel * vec2( 1.0, 1.0 ) ).rgb;
          gl_FragColor = vec4( texture2D( tBase, vUv ).rgb + c / 12.0 * uMezcla, 1.0 );
        }`,
      depthTest: false, depthWrite: false,
    });
    this.matFinal = new THREE.ShaderMaterial({
      defines: { BLOOM: 1, EFECTOS: 1 },
      uniforms: {
        tEscena: { value: this.escena.texture },
        tBloom: { value: null },
        uBloom: { value: 0.08 },
        uVineta: { value: 0.32 },
        uGrano: { value: 0.018 },
        uAberracion: { value: 0.0018 },
        uTiempo: { value: 0 },
        uAspecto: { value: 1 },
      },
      vertexShader: VERT,
      fragmentShader: /* glsl */ `
        uniform sampler2D tEscena, tBloom;
        uniform float uBloom, uVineta, uGrano, uAberracion, uTiempo, uAspecto;
        varying vec2 vUv;
        float ruido( vec2 p ) { return fract( sin( dot( p, vec2( 12.9898, 78.233 ) ) ) * 43758.5453 ); }
        void main() {
          vec2 dc = vUv - 0.5;
          #if EFECTOS
            // aberración cromática mínima, solo hacia los bordes
            vec2 off = dc * dot( dc, dc ) * uAberracion * 4.0;
            vec3 c = vec3( texture2D( tEscena, vUv - off ).r, texture2D( tEscena, vUv ).g, texture2D( tEscena, vUv + off ).b );
          #else
            vec3 c = texture2D( tEscena, vUv ).rgb;
          #endif
          #if BLOOM
            c += texture2D( tBloom, vUv ).rgb * uBloom;
          #endif
          // viñeta suave (antes del tone mapping: oscurece la luz, no aplasta el negro)
          vec2 dv = dc * vec2( uAspecto, 1.0 ) / max( uAspecto, 1.0 ) * 2.0;
          c *= mix( 1.0, smoothstep( 1.6, 0.35, length( dv ) ), uVineta );
          gl_FragColor = vec4( c, 1.0 );
          #include <tonemapping_fragment>
          #include <colorspace_fragment>
          #if EFECTOS
            // grano en el espacio de salida, más visible en sombras medias, nunca en el negro puro
            float g = ruido( gl_FragCoord.xy + fract( uTiempo * 7.13 ) * 517.0 ) - 0.5;
            float l = dot( gl_FragColor.rgb, vec3( 0.299, 0.587, 0.114 ) );
            gl_FragColor.rgb += g * uGrano * smoothstep( 0.0, 0.08, l ) * ( 1.2 - l );
          #endif
        }`,
      depthTest: false, depthWrite: false, toneMapped: true,
    });
    this.cuadro = new THREE.Mesh(triangulo(), this.matFinal);
    this.cuadro.frustumCulled = false;
  }

  configurar(op: OpcionesPost): void {
    const cambia = op.bloom !== this.op.bloom || op.efectos !== this.op.efectos;
    if (op.msaa !== this.escena.samples) {
      this.escena.samples = op.msaa;
      this.escena.dispose(); // three lo recrea con las nuevas muestras
    }
    this.op = { ...op };
    if (cambia) {
      this.matFinal.defines.BLOOM = op.bloom ? 1 : 0;
      this.matFinal.defines.EFECTOS = op.efectos ? 1 : 0;
      this.matFinal.needsUpdate = true;
    }
  }

  /** Suelta la memoria de la GPU de todos los búferes (sin posprocesado no se usan; three los recrea al volver). */
  liberar(): void {
    this.escena.dispose();
    for (const rt of [...this.bajada, ...this.subida]) rt.dispose();
  }

  tamaño(w: number, h: number): void {
    w = Math.max(1, Math.round(w));
    h = Math.max(1, Math.round(h));
    if (w === this.w && h === this.h) return;
    this.w = w;
    this.h = h;
    this.escena.setSize(w, h);
    let bw = Math.max(1, w >> 1), bh = Math.max(1, h >> 1);
    for (let i = 0; i < NIVELES_BLOOM; i++) {
      this.bajada[i].setSize(bw, bh);
      this.subida[i].setSize(bw, bh);
      bw = Math.max(1, bw >> 1);
      bh = Math.max(1, bh >> 1);
    }
    this.matFinal.uniforms.uAspecto.value = w / h;
  }

  private pasada(r: THREE.WebGLRenderer, mat: THREE.ShaderMaterial, destino: THREE.WebGLRenderTarget | null): void {
    this.cuadro.material = mat;
    r.setRenderTarget(destino);
    r.render(this.cuadro, this.camara);
  }

  /** Aplica el bloom y la pasada final a la pantalla. La escena ya debe estar en `this.escena`. */
  terminar(r: THREE.WebGLRenderer, tiempo: number): void {
    if (this.op.bloom) {
      // completo: umbral a ½ y cinco niveles; reducido: umbral a ¼ y tres niveles
      const p0 = this.op.bloomReducido ? PRIMERO_REDUCIDO : 0;
      const ult = this.op.bloomReducido ? PRIMERO_REDUCIDO + NIVELES_REDUCIDO - 1 : NIVELES_BLOOM - 1;
      const u = this.matUmbral.uniforms;
      u.tFuente.value = this.escena.texture;
      // cuatro muestras bilineales a ±1 téxel: un bloque 4×4 de la escena (un téxel a ¼ de resolución)
      u.uTexel.value.set(1 / this.w, 1 / this.h);
      this.pasada(r, this.matUmbral, this.bajada[p0]);
      for (let i = p0 + 1; i <= ult; i++) {
        const f = this.bajada[i - 1];
        this.matBajar.uniforms.tFuente.value = f.texture;
        this.matBajar.uniforms.uTexel.value.set(1 / f.width, 1 / f.height);
        this.pasada(r, this.matBajar, this.bajada[i]);
      }
      let fuente = this.bajada[ult];
      for (let i = ult - 1; i >= p0; i--) {
        const s = this.matSubir.uniforms;
        s.tFuente.value = fuente.texture;
        s.tBase.value = this.bajada[i].texture;
        s.uTexel.value.set(1 / fuente.width, 1 / fuente.height);
        this.pasada(r, this.matSubir, this.subida[i]);
        fuente = this.subida[i];
      }
      this.matFinal.uniforms.tBloom.value = this.subida[p0].texture;
    }
    this.matFinal.uniforms.uTiempo.value = tiempo;
    this.matFinal.uniforms.tEscena.value = this.escena.texture;
    this.pasada(r, this.matFinal, null);
  }
}
