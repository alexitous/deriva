// Niveles de calidad, control adaptativo y calidad inicial. Lógica pura (sin three ni DOM) para
// poder probarla.

export type NivelCalidad = 'alto' | 'medio' | 'bajo';
/** Lo que elige el jugador en opciones: un nivel fijo o automático. */
export type ModoCalidad = 'auto' | NivelCalidad;

export interface AjustesCalidad {
  /** Fracción de `min(devicePixelRatio, 2)` a la que se dibuja. */
  escala: number;
  /** Muestras de antialiasing del búfer de escena (0 = sin MSAA). Solo en `alto`. */
  msaa: number;
  /** Posprocesado propio (búfer lineal + pasada final). Sin él, three hace el tone mapping directo. */
  post: boolean;
  bloom: boolean;
  /** Bloom barato: empieza a un cuarto de resolución y con tres niveles (en vez de medio y cinco). */
  bloomReducido: boolean;
  /** Grano y aberración cromática (la viñeta va siempre que haya posprocesado). */
  efectos: boolean;
  /** Sombras de la linterna. */
  sombras: boolean;
  /** Polvo en suspensión y conos de luz. */
  atmosfera: boolean;
  /** Sombreador del nivel (ver `materiales.ts` y `barato.ts`). */
  sombreador: NivelCalidad;
  /** Baliza roja como luz dinámica por píxel (en `medio` y `bajo` solo queda su piloto y su halo). */
  baliza: boolean;
}

const ALTO = { msaa: 4, post: true, bloom: true, bloomReducido: false, efectos: true, sombras: true, atmosfera: true, sombreador: 'alto', baliza: true } as const;
const MEDIO = { msaa: 0, post: true, bloom: true, bloomReducido: true, efectos: false, sombras: false, atmosfera: true, sombreador: 'medio', baliza: false } as const;
const BAJO = { msaa: 0, post: false, bloom: false, bloomReducido: false, efectos: false, sombras: false, atmosfera: false, sombreador: 'bajo', baliza: false } as const;

/** Escala de dibujo del nivel bajo y factores de la resolución dinámica (último recurso, hasta ×0,5). */
export const ESCALA_BAJO = 0.6;
export const RESOLUCION_DINAMICA = [1, 0.85, 0.7, 0.5] as const;

/**
 * Escalones en el orden fijo en que se degrada: resolución y MSAA dentro de `alto`; luego el
 * sombreador medio con bloom reducido; luego sin posprocesado; luego el sombreador bajo, y al
 * final la resolución dinámica (bajo × 0,85, 0,7 y 0,5).
 */
export const ESCALONES: readonly AjustesCalidad[] = [
  { ...ALTO, escala: 1.0 }, // alto
  { ...ALTO, escala: 0.85 },
  { ...ALTO, escala: 0.7, msaa: 0 },
  { ...MEDIO, escala: 0.7 }, // medio
  { ...MEDIO, escala: 0.6, post: false, bloom: false, bloomReducido: false },
  ...RESOLUCION_DINAMICA.map((f) => ({ ...BAJO, escala: +(ESCALA_BAJO * f).toFixed(3) })), // bajo
];

export const INDICE_NIVEL: Record<NivelCalidad, number> = { alto: 0, medio: 3, bajo: 5 };

export function nivelDeIndice(i: number): NivelCalidad {
  if (i >= INDICE_NIVEL.bajo) return 'bajo';
  if (i >= INDICE_NIVEL.medio) return 'medio';
  return 'alto';
}

/** Escalones [primero, último] de un nivel. */
export function rangoNivel(n: NivelCalidad): [number, number] {
  if (n === 'alto') return [0, INDICE_NIVEL.medio - 1];
  if (n === 'medio') return [INDICE_NIVEL.medio, INDICE_NIVEL.bajo - 1];
  return [INDICE_NIVEL.bajo, ESCALONES.length - 1];
}

export function leerNivel(texto: string | null | undefined): NivelCalidad | null {
  return texto === 'alto' || texto === 'medio' || texto === 'bajo' ? texto : null;
}

export function leerModo(texto: string | null | undefined): ModoCalidad | null {
  return texto === 'auto' ? 'auto' : leerNivel(texto);
}

// ───────────────────────── Calidad inicial ─────────────────────────

/** GPU de móvil modesta (o renderizado por software): empieza en `bajo`. */
const GPU_DEBIL = /Mali-(T\d|G[0-9]{2}\b|G5\d|G3\d)|Adreno[^0-9]*([1-5]\d\d|6[0-3]\d)\b|PowerVR|SGX|Vivante|VideoCore|SwiftShader|llvmpipe|softpipe|Microsoft Basic/i;
/** GPU de móvil potente: en táctil empieza en `medio` (el control sube si sobra). */
const GPU_FUERTE = /Apple|Adreno[^0-9]*(6[4-9]\d|[7-9]\d\d)\b|Mali-G(7[1-9]|[6-9]\d\d)|Immortalis|Xclipse/i;

export interface InfoDispositivo {
  /** Pantalla táctil como entrada principal (móvil o tableta). */
  tactil: boolean;
  /** `UNMASKED_RENDERER_WEBGL` o '' si no se sabe. */
  gpu: string;
  /** `navigator.deviceMemory` en GB, si existe. */
  memoria?: number;
}

/** Nivel con el que se empieza cuando no hay nada guardado ni en la URL. */
export function calidadInicial(d: InfoDispositivo): NivelCalidad {
  if (GPU_DEBIL.test(d.gpu)) return 'bajo';
  if (d.tactil) {
    if (d.memoria !== undefined && d.memoria <= 4) return 'bajo';
    return GPU_FUERTE.test(d.gpu) ? 'medio' : 'bajo';
  }
  return 'alto';
}

/** Lo que se guarda en `localStorage` (`deriva.calidad`). */
export interface CalidadGuardada {
  modo: ModoCalidad;
  /** Último escalón al que llegó el control automático. */
  indice?: number;
}

export function leerGuardada(texto: string | null | undefined): CalidadGuardada | null {
  if (!texto) return null;
  try {
    const o = JSON.parse(texto) as Partial<CalidadGuardada>;
    const modo = leerModo(o.modo);
    if (!modo) return null;
    const i = Number(o.indice);
    return Number.isInteger(i) && i >= 0 && i < ESCALONES.length ? { modo, indice: i } : { modo };
  } catch {
    return null;
  }
}

// ───────────────────────── Control adaptativo ─────────────────────────

export interface OpcionesControl {
  /** Por debajo de estos fps (media de una ventana) la ventana cuenta como mala. */
  fpsMinimo: number;
  /** Por debajo de estos fps basta una ventana para bajar, y se salta al nivel siguiente. */
  fpsCritico: number;
  /** A partir de estos fps la ventana cuenta como holgada (para subir). */
  fpsSubir: number;
  /** Segundos de cada ventana de medida. */
  ventana: number;
  /** Ventanas malas seguidas para bajar un escalón. */
  ventanasMalas: number;
  /** Segundos que se ignoran tras un cambio (recompilación, picos de carga). */
  espera: number;
  /** Segundos holgados seguidos para subir un escalón (se doblan cada vez que una subida sale mal). */
  subirTras: number;
  /** Si se baja antes de estos segundos tras una subida, la subida ha salido mal. */
  subidaFallida: number;
}

export const CONTROL_POR_DEFECTO: OpcionesControl = {
  fpsMinimo: 50, fpsCritico: 30, fpsSubir: 57, ventana: 1, ventanasMalas: 2, espera: 2, subirTras: 10, subidaFallida: 8,
};

/** Cambia de escalón según los fps: baja deprisa cuando faltan y sube con histéresis cuando sobran. */
export class ControlCalidad {
  indice: number;
  private readonly op: OpcionesControl;
  private min = 0;
  private max = ESCALONES.length - 1;
  private t = 0;
  private cuadros = 0;
  private malas = 0;
  private holgura = 0;
  private esperaRestante: number;
  /** Segundos desde la última subida (Infinity si la última fue una bajada). */
  private desdeSubida = Infinity;
  /** Segundos holgados que hacen falta para subir AL escalón i. */
  private readonly necesarios: number[];

  constructor(nivel: NivelCalidad = 'alto', op: Partial<OpcionesControl> = {}) {
    this.op = { ...CONTROL_POR_DEFECTO, ...op };
    this.indice = INDICE_NIVEL[nivel];
    this.esperaRestante = this.op.espera;
    this.necesarios = ESCALONES.map(() => this.op.subirTras);
  }

  get ajustes(): AjustesCalidad {
    return ESCALONES[this.indice];
  }

  get nivel(): NivelCalidad {
    return nivelDeIndice(this.indice);
  }

  /** Escalones entre los que puede moverse el control. */
  get rango(): [number, number] {
    return [this.min, this.max];
  }

  /** Pone el primer escalón del nivel. `limitar`: el control ya no sale de ese nivel (selector manual). */
  fijar(nivel: NivelCalidad, limitar = false): void {
    this.indice = INDICE_NIVEL[nivel];
    [this.min, this.max] = limitar ? rangoNivel(nivel) : [0, ESCALONES.length - 1];
    this.reiniciarMedida();
  }

  /** Va a un escalón concreto (el guardado) sin límites. */
  irA(indice: number): void {
    this.indice = Math.max(0, Math.min(ESCALONES.length - 1, Math.round(indice)));
    [this.min, this.max] = [0, ESCALONES.length - 1];
    this.reiniciarMedida();
  }

  /** Segundos holgados que hacen falta ahora para subir desde el escalón actual. */
  get esperaSubida(): number {
    return this.indice > this.min ? this.necesarios[this.indice - 1] : Infinity;
  }

  /** Registra un fotograma de `dt` segundos. Devuelve true si ha cambiado el escalón. */
  cuadro(dt: number): boolean {
    if (!(dt > 0) || dt > 0.5) return false; // pestaña oculta o pausa: no cuenta
    this.desdeSubida += dt;
    if (this.esperaRestante > 0) {
      this.esperaRestante -= dt;
      return false;
    }
    this.t += dt;
    this.cuadros++;
    if (this.t < this.op.ventana) return false;
    const fps = this.cuadros / this.t;
    const ventana = this.t;
    this.t = 0;
    this.cuadros = 0;

    if (fps < this.op.fpsMinimo) {
      this.holgura = 0;
      this.malas++;
      const critico = fps < this.op.fpsCritico;
      if ((critico || this.malas >= this.op.ventanasMalas) && this.indice < this.max) {
        // con muy pocos fps se salta al principio del nivel siguiente (alto → medio → bajo)
        const n = this.nivel;
        const destino = critico && n !== 'bajo' ? INDICE_NIVEL[n === 'alto' ? 'medio' : 'bajo'] : this.indice + 1;
        this.bajar(Math.min(this.max, destino));
        return true;
      }
      return false;
    }
    this.malas = 0;
    if (fps < this.op.fpsSubir || this.indice <= this.min) {
      this.holgura = 0;
      return false;
    }
    this.holgura += ventana;
    if (this.holgura < this.necesarios[this.indice - 1]) return false;
    this.indice--;
    this.desdeSubida = 0;
    this.reiniciarMedida();
    return true;
  }

  private bajar(destino: number): void {
    // una subida que no aguanta: la próxima vez hará falta el doble de holgura (hasta 160 s)
    if (this.desdeSubida < this.op.subidaFallida) {
      const i = this.indice;
      this.necesarios[i] = Math.min(this.necesarios[i] * 2, 16 * this.op.subirTras);
    }
    this.desdeSubida = Infinity;
    this.indice = destino;
    this.reiniciarMedida();
  }

  private reiniciarMedida(): void {
    this.t = 0;
    this.cuadros = 0;
    this.malas = 0;
    this.holgura = 0;
    this.esperaRestante = this.op.espera;
  }
}
