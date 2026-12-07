import { describe, expect, it } from 'vitest';
import type { CajaColision, Vec3 } from '../../nivel/tipos';
import { nivelEstacion60, nivelSalaPasillo } from '../nav/nivelPrueba';
import { puntosAparicion, type NivelPartida } from './apariciones';
import type { EventoPartida } from './eventos';
import { Partida, type EntradaPartida, type OpcionesPartida } from './partida';

const DT = 1 / 60;
const OJOS = 1.65;

function nivelSala(extra: CajaColision[] = []): NivelPartida {
  const n = nivelSalaPasillo();
  return { inicio: { pos: [0, 0, 8], yaw: 0 }, limites: n.limites, colisiones: [...n.colisiones, ...extra] };
}

function nivelGrande(): NivelPartida {
  const n = nivelEstacion60();
  return { inicio: { pos: [-25, 0, -24], yaw: 0 }, limites: n.limites, colisiones: n.colisiones };
}

function entrada(pos: Vec3, mira: Vec3, extra: Partial<EntradaPartida> = {}): EntradaPartida {
  return {
    pos, ojos: [pos[0], pos[1] + OJOS, pos[2]], mira, moviendose: false, gatillo: false, recargar: false, ...extra,
  };
}

function haciaDron(p: Partida, pos: Vec3): Vec3 | null {
  const o: Vec3 = [pos[0], pos[1] + OJOS, pos[2]];
  let mejor: Vec3 | null = null;
  let dMin = Infinity;
  for (const d of p.gestor.vivos) {
    const v: Vec3 = [d.centro[0] - o[0], d.centro[1] - o[1], d.centro[2] - o[2]];
    const l = Math.hypot(...v);
    if (l < dMin) {
      dMin = l;
      mejor = v;
    }
  }
  return mejor;
}

/** Resumen compacto de una partida para comparar ejecuciones. */
function jugarCompleta(semilla: number, op: OpcionesPartida = {}) {
  const p = new Partida(nivelGrande(), { semilla, ...op });
  const pos: Vec3 = [-25, 0, -24];
  const todos: EventoPartida[] = [];
  let pasos = 0;
  let alternar = false;
  let espera = 0;
  while (!p.terminada && pasos < 60 * 60 * 30) {
    const mira = haciaDron(p, pos);
    const e = p.estado();
    alternar = !alternar;
    // Sin salida al exterior todavía: el objetivo se da por cumplido a los 20 s de oleada.
    if (p.director.objetivoActivo && p.director.pendientes === 0 && ++espera > 60 * 20) p.completarObjetivo();
    p.paso(DT, entrada(pos, mira ?? [0, 0, -1], {
      gatillo: mira !== null && Math.hypot(...mira) < 30 && (alternar || e.arma === 'fusil'),
      cambiarA: e.arma !== 'pistola' && e.cargador === 0 && e.reserva === 0 ? 'pistola' : undefined,
    }));
    todos.push(...p.eventos.vaciar());
    pasos++;
  }
  return { p, todos, pasos };
}

describe('partida completa', () => {
  it('con un jugador ficticio acaba en victoria o derrota, sin excepciones', () => {
    const { p, todos } = jugarCompleta(7);
    expect(['victoria', 'derrota']).toContain(p.fase);
    expect(todos.some((e) => e.tipo === 'oleada_inicio')).toBe(true);
    expect(todos.some((e) => e.tipo === 'disparo')).toBe(true);
    expect(todos.some((e) => e.tipo === 'muerte')).toBe(true);
    expect(todos.filter((e) => e.tipo === 'victoria' || e.tipo === 'derrota')).toHaveLength(1);
  });

  it('es determinista con la misma semilla y distinta con otra', () => {
    const a = jugarCompleta(11);
    const b = jugarCompleta(11);
    const c = jugarCompleta(12);
    expect(JSON.stringify(a.todos)).toBe(JSON.stringify(b.todos));
    expect(a.p.estado()).toEqual(b.p.estado());
    expect(JSON.stringify(c.todos)).not.toBe(JSON.stringify(a.todos));
  });
});

describe('combate', () => {
  it('un dron muere a tiros y da créditos y puntos', () => {
    const p = new Partida(nivelSala(), { preparacion: 1e9 });
    const pos: Vec3 = [0, 0, 8];
    const d = p.gestor.aparecer('reptador', [0, 0, 3])!;
    for (let i = 0; i < 60 * 6 && d.vivo; i++) {
      const mira = haciaDron(p, pos) ?? [0, 0, -1];
      p.paso(DT, entrada(pos, mira, { gatillo: i % 2 === 0, cambiarA: 'fusil' }));
    }
    expect(d.vivo).toBe(false);
    const ev = p.eventos.vaciar();
    expect(ev.filter((e) => e.tipo === 'muerte')).toHaveLength(1);
    expect(ev.some((e) => e.tipo === 'impacto' && e.objetivo)).toBe(true);
    expect(p.estado().creditos).toBe(10);
    expect(p.estado().puntuacion).toBe(100);
  });

  it('un dron que alcanza al jugador le quita vida y avisa de dónde vino el golpe', () => {
    const p = new Partida(nivelSala(), { preparacion: 1e9 });
    const pos: Vec3 = [0, 0, 8];
    // Detrás del jugador (la mira va hacia -Z, el dron aparece en +Z).
    p.gestor.aparecer('reptador', [0, 0, 9.5]);
    for (let i = 0; i < 60 * 5 && p.estado().vida === 100; i++) p.paso(DT, entrada(pos, [0, 0, -1]));
    expect(p.estado().vida).toBe(90);
    const h = p.eventos.vaciar().find((e) => e.tipo === 'jugador_herido');
    expect(h).toBeDefined();
    if (h?.tipo !== 'jugador_herido') throw new Error('sin evento');
    expect(h.cantidad).toBe(10);
    expect(Math.abs(h.angulo)).toBeGreaterThan(Math.PI * 0.75);
    expect(h.direccion[2]).toBeGreaterThan(0.5);
  });

  it('el golpe a la derecha da un ángulo positivo', () => {
    const p = new Partida(nivelSala(), { preparacion: 1e9 });
    p.paso(DT, entrada([0, 0, 8], [0, 0, -1]));
    p.jugador.recibirDano(5, [3, OJOS, 8]);
    const h = p.eventos.vaciar().find((e) => e.tipo === 'jugador_herido');
    expect(h?.tipo === 'jugador_herido' && h.angulo).toBeCloseTo(Math.PI / 2, 5);
  });

  it('con vida 0 hay derrota y la partida se detiene', () => {
    const p = new Partida(nivelSala(), { preparacion: 1e9 });
    const pos: Vec3 = [0, 0, 8];
    p.paso(DT, entrada(pos, [0, 0, -1]));
    p.jugador.recibirDano(1000, [0, 1, 0]);
    p.paso(DT, entrada(pos, [0, 0, -1]));
    expect(p.fase).toBe('derrota');
    expect(p.estado().vida).toBe(0);
    const tipos = p.eventos.vaciar().map((e) => e.tipo);
    expect(tipos).toContain('jugador_muerto');
    expect(tipos).toContain('derrota');
    const t = p.estado().tiempo;
    p.paso(DT, entrada(pos, [0, 0, -1]));
    expect(p.estado().tiempo).toBe(t);
  });

  it('la vida se regenera despacio tras unos segundos sin daño', () => {
    const p = new Partida(nivelSala(), { preparacion: 1e9 });
    const pos: Vec3 = [0, 0, 8];
    p.paso(DT, entrada(pos, [0, 0, -1]));
    p.jugador.recibirDano(40, [0, 1, 0]);
    for (let i = 0; i < 60 * 4; i++) p.paso(DT, entrada(pos, [0, 0, -1]));
    expect(p.estado().vida).toBe(60);
    for (let i = 0; i < 60 * 10; i++) p.paso(DT, entrada(pos, [0, 0, -1]));
    expect(p.estado().vida).toBeGreaterThan(60);
    expect(p.estado().vida).toBeLessThan(100);
  });
});

describe('disparo automático', () => {
  const pared: CajaColision = { min: [-4, 0, 4], max: [4, 3, 4.2] };
  const pos: Vec3 = [0, 0, 8];
  const contarDisparos = (p: Partida, pasos: number) => {
    for (let i = 0; i < pasos; i++) {
      const mira = haciaDron(p, pos) ?? [0, 0, -1];
      p.paso(DT, entrada(pos, mira));
    }
    return p.eventos.vaciar().filter((e) => e.tipo === 'disparo').length;
  };

  it('dispara solo con línea de visión', () => {
    const tapado = new Partida(nivelSala([pared]), { preparacion: 1e9, disparoAutomatico: true });
    tapado.gestor.aparecer('reptador', [0, 0, 2]);
    expect(contarDisparos(tapado, 30)).toBe(0);

    const libre = new Partida(nivelSala(), { preparacion: 1e9, disparoAutomatico: true });
    libre.gestor.aparecer('reptador', [0, 0, 2]);
    expect(contarDisparos(libre, 30)).toBeGreaterThan(0);
  });

  it('no dispara si está desactivado ni si la mira no está sobre el dron', () => {
    const p = new Partida(nivelSala(), { preparacion: 1e9 });
    p.gestor.aparecer('reptador', [0, 0, 2]);
    expect(contarDisparos(p, 30)).toBe(0);
    const q = new Partida(nivelSala(), { preparacion: 1e9, disparoAutomatico: true });
    q.gestor.aparecer('reptador', [0, 0, 2]);
    for (let i = 0; i < 30; i++) q.paso(DT, entrada(pos, [1, 0, 0]));
    expect(q.eventos.vaciar().some((e) => e.tipo === 'disparo')).toBe(false);
  });

  it('con la pistola semiautomática sigue disparando solo, soltando entre disparos', () => {
    const p = new Partida(nivelSala(), { preparacion: 1e9, disparoAutomatico: true, armas: ['pistola'] });
    p.gestor.aparecer('reptador', [0, 0, 2]);
    expect(contarDisparos(p, 50)).toBeGreaterThanOrEqual(2); // dos tiros matan al dron
  });

  it('expone la fricción de giro cuando hay un dron cerca de la mira', () => {
    const p = new Partida(nivelSala(), { preparacion: 1e9 });
    p.gestor.aparecer('reptador', [0, 0, 2]);
    p.paso(DT, entrada(pos, haciaDron(p, pos)!));
    expect(p.friccionGiro).toBeLessThan(0.5);
    p.paso(DT, entrada(pos, [1, 0, 0]));
    expect(p.friccionGiro).toBe(1);
  });
});

describe('integración', () => {
  it('reúne eventos de armas, enemigos, oleadas y jugador en una sola cola', () => {
    const p = new Partida(nivelSala(), { preparacion: 0.5 });
    const pos: Vec3 = [0, 0, 8];
    for (let i = 0; i < 60 * 3; i++) p.paso(DT, entrada(pos, haciaDron(p, pos) ?? [0, 0, -1], { gatillo: i % 2 === 0 }));
    const tipos = new Set<string>(p.eventos.vaciar().map((e) => e.tipo));
    for (const t of ['oleada_inicio', 'aparece', 'disparo']) expect(tipos.has(t)).toBe(true);
  });

  it('crea escupidores y colosos de verdad, sin sustituirlos por reptadores', () => {
    const una = { composicion: { reptador: 0, escupidor: 1, coloso: 1 }, intervalo: 0.1, maxSimultaneo: 5, jefe: true,
      objetivoExterior: false, pausa: 20 };
    const p = new Partida(nivelSala(), { preparacion: 0, oleadas: [una] });
    for (let i = 0; i < 60; i++) p.paso(DT, entrada([0, 0, 8], [0, 0, -1]));
    expect(p.estado().enemigosVivos).toBe(2);
    expect(p.gestor.vivos.map((d) => d.tipo).sort()).toEqual(['coloso', 'escupidor']);
  });

  it('estado() resume la partida', () => {
    const p = new Partida(nivelSala(), { preparacion: 5 });
    p.paso(DT, entrada([0, 0, 8], [0, 0, -1]));
    expect(p.estado()).toMatchObject({
      vida: 100, vidaMax: 100, arma: 'pistola', oleada: 0, enemigosVivos: 0, creditos: 0, puntuacion: 0,
      fase: 'preparacion', totalOleadas: 10,
    });
  });
});

describe('puntos de aparición', () => {
  it('usa los del nivel si los trae', () => {
    const n = { ...nivelSala(), apariciones: [{ pos: [1, 0, 2] as Vec3, zona: 'conducto' }] };
    const p = new Partida(n);
    expect(p.puntos).toMatchObject([{ pos: [1, 0, 2], zona: 'conducto' }]);
    // Sin radio libre en los datos se calcula con las colisiones (aquí, la pared más cercana).
    expect(p.puntos[0].radioLibre).toBeGreaterThan(0);
  });

  it('genera puntos de reserva transitables y lejos del inicio', () => {
    const n = nivelGrande();
    const p = new Partida(n);
    const pts = puntosAparicion(n, p.gestor.rejilla);
    expect(pts).toHaveLength(6);
    for (const pt of pts) {
      expect(p.gestor.rejilla.esTransitable(pt.pos[0], pt.pos[2])).toBe(true);
      expect(Math.hypot(pt.pos[0] + 25, pt.pos[2] + 24)).toBeGreaterThanOrEqual(18);
      expect(pt.zona).toMatch(/^reserva_/);
    }
    expect(JSON.stringify(puntosAparicion(n, p.gestor.rejilla))).toBe(JSON.stringify(pts));
  });

  it('funciona en un nivel pequeño', () => {
    const p = new Partida(nivelSala());
    expect(p.puntos.length).toBeGreaterThan(0);
  });
});

describe('rendimiento', () => {
  it('mil pasos con 15 drones caben en 2 ms por paso', () => {
    const p = new Partida(nivelGrande(), { preparacion: 1e9, vidaMax: 1e9, maxActivos: 15 });
    const pos: Vec3 = [-25, 0, -24];
    for (let i = 0; i < 15; i++) {
      const x = -29 + (i % 5) * 2;
      const z = -29 + Math.floor(i / 5) * 2.5 + 8;
      p.gestor.aparecer('reptador', [x, 0, z + 12]);
    }
    expect(p.gestor.activos).toBe(15);
    let t = 0;
    for (let i = 0; i < 1000; i++) {
      const mira = haciaDron(p, pos) ?? [0, 0, -1];
      const t0 = performance.now();
      p.paso(DT, entrada(pos, mira, { gatillo: i % 3 === 0, cambiarA: i === 0 ? 'fusil' : undefined }));
      t += performance.now() - t0;
      p.eventos.vaciar();
      // Se repone cada baja para mantener los 15 drones dentro todo el rato.
      while (p.gestor.vivos.length < 15) {
        if (!p.gestor.aparecer('reptador', [-25 + (i % 7), 0, -4 + (i % 5)])) break;
      }
    }
    expect(p.gestor.activos).toBe(15);
    expect(t / 1000).toBeLessThan(2);
  });
});
