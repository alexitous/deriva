import type { Vec3 } from '../../nivel/tipos';
import { GRANADA } from '../datos/economia';
import type { ColaEventos, Objetivo } from '../tipos';
import type { EventoEconomia } from './eventos';
import { normalizar } from '../armas/vec';

export interface ContextoGranada {
  mundo: { lanzarNivel(o: Vec3, d: Vec3, max: number): { dist: number; normal?: Vec3 } | null };
  /** Drones y demás objetivos que reciben el daño completo. */
  objetivos: () => readonly Objetivo[];
  /** El jugador (recibe `factorJugador` del daño), o null. */
  jugador: () => Objetivo | null;
  cola?: ColaEventos<EventoEconomia>;
}

interface Vuelo {
  id: number;
  pos: Vec3;
  vel: Vec3;
  t: number;
  rebotes: number;
}

/** Daño a `dist` metros del centro: lineal de `dano` a `minimoBorde * dano` en el radio. */
export function danoGranada(dist: number): number {
  if (dist >= GRANADA.radio) return 0;
  const f = 1 - (1 - GRANADA.minimoBorde) * (dist / GRANADA.radio);
  return GRANADA.dano * f;
}

/** Granada de plasma: habilidad con enfriamiento. Parábola, un rebote y explosión a los 1,5 s. */
export class Granada {
  /** Segundos hasta poder lanzar otra (0 = lista). */
  enfriamiento = 0;
  /** Granadas en el aire (la vista las dibuja). */
  readonly vuelos: Vuelo[] = [];
  private siguienteId = 1;

  constructor(private readonly ctx: ContextoGranada) {}

  get lista(): boolean {
    return this.enfriamiento <= 0;
  }

  /** Progreso del enfriamiento de 0 a 1 (1 = lista). */
  get progreso(): number {
    return 1 - Math.max(0, this.enfriamiento) / GRANADA.enfriamiento;
  }

  /** Lanza hacia `direccion` (se normaliza); `velJugador` se suma (útil en gravedad cero). */
  lanzar(origen: Vec3, direccion: Vec3, velJugador: Vec3 = [0, 0, 0]): boolean {
    if (!this.lista) return false;
    const d = normalizar(direccion);
    const vel: Vec3 = [
      d[0] * GRANADA.velocidad + velJugador[0],
      d[1] * GRANADA.velocidad + velJugador[1],
      d[2] * GRANADA.velocidad + velJugador[2],
    ];
    const g: Vuelo = { id: this.siguienteId++, pos: [origen[0], origen[1], origen[2]], vel, t: 0, rebotes: 0 };
    this.vuelos.push(g);
    this.enfriamiento = GRANADA.enfriamiento;
    this.ctx.cola?.emitir({ tipo: 'granada_lanzada', id: g.id, origen: [...g.pos] as Vec3, velocidad: [...vel] as Vec3 });
    return true;
  }

  /** `gravedad` en m/s² (9,8 en interior, 0 en el exterior). */
  paso(dt: number, gravedad: number = GRANADA.gravedad): void {
    if (this.enfriamiento > 0) this.enfriamiento = Math.max(0, this.enfriamiento - dt);
    for (let i = this.vuelos.length - 1; i >= 0; i--) {
      const g = this.vuelos[i];
      const resto = GRANADA.mecha - g.t;
      const h = Math.min(dt, resto);
      this.mover(g, h, gravedad);
      g.t += h;
      if (g.t >= GRANADA.mecha - 1e-9) {
        this.vuelos.splice(i, 1);
        this.explotar(g);
      }
    }
  }

  private mover(g: Vuelo, h: number, gravedad: number): void {
    if (h <= 0) return;
    g.vel[1] -= gravedad * h;
    const dx = g.vel[0] * h, dy = g.vel[1] * h, dz = g.vel[2] * h;
    const lon = Math.hypot(dx, dy, dz);
    if (lon < 1e-9) return;
    const dir: Vec3 = [dx / lon, dy / lon, dz / lon];
    const hit = this.ctx.mundo.lanzarNivel(g.pos, dir, lon);
    if (!hit) {
      g.pos[0] += dx; g.pos[1] += dy; g.pos[2] += dz;
      return;
    }
    // Se queda un poco antes de la superficie para no quedar dentro de la pared.
    const avance = Math.max(0, hit.dist - 0.02);
    g.pos[0] += dir[0] * avance; g.pos[1] += dir[1] * avance; g.pos[2] += dir[2] * avance;
    const n = hit.normal ?? ([-dir[0], -dir[1], -dir[2]] as Vec3);
    const vn = g.vel[0] * n[0] + g.vel[1] * n[1] + g.vel[2] * n[2];
    if (vn >= 0) return;
    // Solo el primer choque rebota; después se desliza y se frena (así no rebota sobre el suelo).
    const rebota = g.rebotes < 1;
    if (rebota) g.rebotes++;
    for (let k = 0; k < 3; k++) {
      const normal = n[k] * vn;
      const tang = g.vel[k] - normal;
      g.vel[k] = tang * GRANADA.friccion - (rebota ? normal * GRANADA.rebote : 0);
    }
  }

  private explotar(g: Vuelo): void {
    let alcanzados = 0;
    for (const o of this.ctx.objetivos()) {
      if (!o.vivo) continue;
      const d = this.dano(g.pos, o);
      if (d > 0) {
        o.recibirDano(d, [o.centro[0], o.centro[1], o.centro[2]]);
        alcanzados++;
      }
    }
    let danoJugador = 0;
    const j = this.ctx.jugador();
    if (j && j.vivo) {
      danoJugador = this.dano(g.pos, j) * GRANADA.factorJugador;
      if (danoJugador > 0) j.recibirDano(danoJugador, [j.centro[0], j.centro[1], j.centro[2]]);
    }
    this.ctx.cola?.emitir({
      tipo: 'granada_explota', id: g.id, pos: [...g.pos] as Vec3, radio: GRANADA.radio, alcanzados, danoJugador,
    });
  }

  /** Daño sobre un objetivo: cae con la distancia al centro y es 0 si una pared lo tapa. */
  private dano(c: Vec3, o: Objetivo): number {
    const dx = o.centro[0] - c[0], dy = o.centro[1] - c[1], dz = o.centro[2] - c[2];
    const dist = Math.hypot(dx, dy, dz);
    // Se mide a la superficie del objetivo, así un dron pegado a la granada recibe el máximo.
    const d = danoGranada(Math.max(0, dist - o.radio));
    if (d <= 0) return 0;
    if (dist > 1e-6) {
      const hit = this.ctx.mundo.lanzarNivel(c, [dx / dist, dy / dist, dz / dist], dist);
      if (hit && hit.dist < dist - o.radio) return 0;
    }
    return d;
  }
}
