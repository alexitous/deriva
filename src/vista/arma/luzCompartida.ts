// Luz puntual compartida de la escena. El presupuesto es de 3 luces dinámicas (linterna, baliza y
// esta): el destello del fogonazo y el resplandor rojo del dron más cercano se turnan la misma
// PointLight en vez de sumar una cuarta. Cada fotograma se pide con una prioridad y gana la más
// alta (el fogonazo, que dura unas centésimas, pasa por delante del ojo del dron). La luz siempre
// está en la escena (aunque a 0) para que el número de luces, y con él los programas, no cambie.
import * as THREE from 'three';

/** Máximo de luces dinámicas activas a la vez (presupuesto del proyecto). */
export const MAX_LUCES_DINAMICAS = 3;

export const PRIORIDAD = { reptador: 1, fogonazo: 2 } as const;
export type Dueño = keyof typeof PRIORIDAD;

/** Lo mínimo de la vista que se usa (para poder probarla sin WebGL). */
export interface VistaLuz {
  anadir(o: THREE.Object3D): void;
  alDibujar(fn: (camara: THREE.PerspectiveCamera, tiempo: number) => void): void;
}

export class LuzCompartida {
  readonly luz = new THREE.PointLight(0xffffff, 0, 8, 2);
  /** Quién la usa en este fotograma (null = apagada). */
  dueño: Dueño | null = null;
  /** Si está disponible (fuera en calidad baja: entonces se oculta y la escena tiene una luz menos). */
  private habilitada = true;

  constructor() {
    this.luz.name = 'luz_compartida';
  }

  /** Al empezar cada fotograma, antes de que nadie la pida. */
  empezar(): void {
    this.dueño = null;
    this.luz.intensity = 0;
  }

  habilitar(on: boolean): void {
    this.habilitada = on;
    this.luz.visible = on;
    if (!on) this.empezar();
  }

  get disponible(): boolean {
    return this.habilitada;
  }

  /**
   * Pide la luz para este fotograma. Se queda si nadie con más prioridad la tiene ya; devuelve si
   * la ha conseguido. Una intensidad 0 no la reclama.
   */
  pedir(quien: Dueño, pos: THREE.Vector3, color: THREE.Color, intensidad: number, alcance: number): boolean {
    if (!this.habilitada || intensidad <= 0) return false;
    if (this.dueño && PRIORIDAD[this.dueño] > PRIORIDAD[quien]) return false;
    this.dueño = quien;
    this.luz.position.copy(pos);
    this.luz.color.copy(color);
    this.luz.intensity = intensidad;
    this.luz.distance = alcance;
    return true;
  }
}

const porVista = new WeakMap<VistaLuz, LuzCompartida>();

/**
 * La luz compartida de una vista: se crea la primera vez y se añade a la escena, con un gancho por
 * fotograma que la libera antes de los de quienes la piden (se registra al construir el primero).
 */
export function luzCompartida(vista: VistaLuz): LuzCompartida {
  let l = porVista.get(vista);
  if (!l) {
    const nueva = new LuzCompartida();
    vista.anadir(nueva.luz);
    vista.alDibujar(() => nueva.empezar());
    porVista.set(vista, nueva);
    l = nueva;
  }
  return l;
}

/**
 * Luces puntuales (de punto, foco, direccionales o de área) de las escenas: cuántas hay y cuántas
 * dan luz ahora (visibles y con intensidad > 0). Las hemisféricas y ambientes no cuentan.
 */
export function contarLuces(...escenas: (THREE.Object3D | null | undefined)[]): { presentes: number; activas: number; nombres: string[] } {
  let presentes = 0, activas = 0;
  const nombres: string[] = [];
  for (const e of escenas) {
    e?.traverseVisible((o) => {
      const l = o as THREE.Light;
      if (!l.isLight || (l as THREE.HemisphereLight).isHemisphereLight || (l as THREE.AmbientLight).isAmbientLight) return;
      presentes++;
      if (l.intensity > 0) { activas++; nombres.push(l.name || l.type); }
    });
  }
  return { presentes, activas, nombres };
}
