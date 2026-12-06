import type { Vec3 } from '../../nivel/tipos';
import { TORRETA } from '../datos/economia';
import type { ColaEventos, Objetivo } from '../tipos';
import type { EventoEconomia } from './eventos';

/** Lanza un rayo solo contra el nivel y da la distancia al primer impacto (null si no choca). `MundoRayos` lo cumple. */
export interface Visibilidad {
  lanzarNivel(o: Vec3, d: Vec3, max: number): { dist: number } | null;
}

/** Torreta automática: dispara al dron vivo más cercano que vea dentro de su alcance. */
export class Torreta {
  municion: number = TORRETA.municion;
  private espera = 0;
  private aviso = false;
  /** Último objetivo apuntado (para que la vista gire el cañón). */
  mira: Vec3 | null = null;

  constructor(
    readonly id: number,
    readonly pos: Vec3,
    private readonly mundo: Visibilidad,
    public cola?: ColaEventos<EventoEconomia>,
  ) {}

  get agotada(): boolean {
    return this.municion <= 0;
  }

  get origen(): Vec3 {
    return [this.pos[0], this.pos[1] + TORRETA.alturaCanon, this.pos[2]];
  }

  /** ¿Ve a este objetivo desde el cañón, dentro del alcance? */
  ve(o: Objetivo): boolean {
    const org = this.origen;
    const dx = o.centro[0] - org[0], dy = o.centro[1] - org[1], dz = o.centro[2] - org[2];
    const dist = Math.hypot(dx, dy, dz);
    if (dist > TORRETA.alcance + o.radio || dist < 1e-6) return false;
    const hit = this.mundo.lanzarNivel(org, [dx / dist, dy / dist, dz / dist], dist);
    return !hit || hit.dist >= dist - o.radio;
  }

  /** El objetivo vivo más cercano con línea de visión, o null. */
  elegir(objetivos: readonly Objetivo[]): Objetivo | null {
    const org = this.origen;
    let mejor: Objetivo | null = null;
    let md = Infinity;
    for (const o of objetivos) {
      if (!o.vivo) continue;
      const d = Math.hypot(o.centro[0] - org[0], o.centro[1] - org[1], o.centro[2] - org[2]);
      if (d >= md || !this.ve(o)) continue;
      mejor = o;
      md = d;
    }
    return mejor;
  }

  paso(dt: number, objetivos: readonly Objetivo[]): void {
    if (this.espera > 0) this.espera -= dt;
    if (this.agotada) return;
    const intervalo = 1 / TORRETA.cadencia;
    // Se apunta una sola vez por paso; los disparos acumulados (dt grande) caen sobre el mismo objetivo.
    let obj: Objetivo | null = null;
    let elegido = false;
    while (this.espera <= 0 && !this.agotada) {
      if (!elegido) {
        obj = this.elegir(objetivos);
        elegido = true;
      }
      if (!obj || !obj.vivo) {
        this.mira = null;
        this.espera = 0;
        return;
      }
      const org = this.origen;
      this.mira = [obj.centro[0], obj.centro[1], obj.centro[2]];
      this.municion--;
      this.espera += intervalo;
      obj.recibirDano(TORRETA.dano, this.mira);
      this.cola?.emitir({ tipo: 'torreta_disparo', torreta: this.id, origen: org, destino: [...this.mira] as Vec3, dano: TORRETA.dano });
      if (this.agotada && !this.aviso) {
        this.aviso = true;
        this.cola?.emitir({ tipo: 'torreta_agotada', torreta: this.id });
      }
    }
  }
}

/** Conjunto de torretas colocadas. */
export class Torretas {
  readonly lista: Torreta[] = [];
  private siguienteId = 1;

  constructor(
    private readonly mundo: Visibilidad,
    public cola?: ColaEventos<EventoEconomia>,
  ) {}

  /** Coloca una torreta; devuelve null si ya hay el máximo activas. Las agotadas no cuentan. */
  colocar(pos: Vec3): Torreta | null {
    if (this.lista.filter((t) => !t.agotada).length >= TORRETA.maxActivas) return null;
    const t = new Torreta(this.siguienteId++, [pos[0], pos[1], pos[2]], this.mundo, this.cola);
    this.lista.push(t);
    return t;
  }

  paso(dt: number, objetivos: readonly Objetivo[]): void {
    for (const t of this.lista) t.paso(dt, objetivos);
  }
}
