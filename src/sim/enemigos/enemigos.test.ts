import { describe, expect, it } from 'vitest';
import type { Vec3 } from '../../nivel/tipos';
import { ENEMIGOS, type TipoEnemigo } from '../datos/enemigos';
import { nivelEstacion60, nivelSalaPasillo } from '../nav/nivelPrueba';
import { GestorEnemigos } from './enemigos';
import { MARGEN_GOLPE } from './reptador';
import type { EventoEnemigo, JugadorObjetivo } from './tipos';

const DT = 1 / 60;
const R = ENEMIGOS.reptador;

function jugador(x: number, z: number): JugadorObjetivo & { pos: Vec3; golpes: number; dano: number } {
  const j = {
    pos: [x, 0, z] as Vec3,
    radio: 0.35,
    golpes: 0,
    dano: 0,
    recibirDano(c: number) {
      j.golpes++;
      j.dano += c;
    },
  };
  return j;
}

function distSup(g: GestorEnemigos, j: JugadorObjetivo, i = 0): number {
  const d = g.drones[i];
  return Math.hypot(d.pos[0] - j.pos[0], d.pos[2] - j.pos[2]) - d.radio - j.radio;
}

describe('reptador', () => {
  it('pasa por aparecer y luego persigue', () => {
    const g = new GestorEnemigos(nivelSalaPasillo());
    const j = jugador(-5, 8);
    const d = g.aparecer('reptador', [-5, 0, 2])!;
    expect(d.estado).toBe('aparecer');
    expect(g.eventos.vaciar()[0]).toMatchObject({ tipo: 'aparece', id: d.id, enemigo: 'reptador' });
    for (let i = 0; i < 30; i++) g.paso(DT, j);
    expect(d.estado).toBe('aparecer');
    expect(d.pos[2]).toBe(2);
    for (let i = 0; i < 60; i++) g.paso(DT, j);
    expect(['perseguir', 'atacar']).toContain(d.estado);
    expect(d.pos[2]).toBeGreaterThan(2.5);
  });

  it('llega al jugador rodeando la columna', () => {
    const g = new GestorEnemigos(nivelSalaPasillo());
    const j = jugador(2.5, 1.2);
    g.aparecer('reptador', [2.5, 0, 6.2]);
    expect(g.rejilla.lineaVision(2.5, 6.2, 2.5, 1.2)).toBe(false);
    let llego = -1;
    for (let i = 0; i < 600 && llego < 0; i++) {
      g.paso(DT, j);
      if (distSup(g, j) <= R.alcance) llego = i;
    }
    expect(llego).toBeGreaterThan(0);
    expect(llego * DT).toBeLessThan(4);
  });

  it('va de la sala al fondo del pasillo por la puerta', () => {
    const g = new GestorEnemigos(nivelSalaPasillo());
    const j = jugador(0, -8);
    g.aparecer('reptador', [-7, 0, 7]);
    let ok = false;
    for (let i = 0; i < 900 && !ok; i++) {
      g.paso(DT, j);
      ok = distSup(g, j) <= R.alcance;
    }
    expect(ok).toBe(true);
  });

  it('ningún centro entra en una caja en ningún paso', () => {
    const nivel = nivelSalaPasillo();
    const g = new GestorEnemigos(nivel, { semilla: 7 });
    const j = jugador(0, -8);
    const salidas: Vec3[] = [[-8, 0, 8], [8, 0, 2], [-3, 0, 4], [4, 0, 5], [0, 0, 8], [-8, 0, 1]];
    for (const s of salidas) g.aparecer('reptador', s);
    const muros = nivel.colisiones.filter((c) => c.max[1] > 0.3 && c.min[1] < R.altura);
    for (let i = 0; i < 1200; i++) {
      // El jugador se pasea entre la sala y el pasillo.
      const t = i * DT;
      j.pos[0] = Math.sin(t * 0.7) * 6 * (j.pos[2] > 0 ? 1 : 0);
      j.pos[2] = Math.cos(t * 0.4) * 7;
      if (j.pos[2] < 0) j.pos[0] = 0;
      g.paso(DT, j);
      for (const d of g.drones) {
        if (d.estado === 'inactivo') continue;
        for (const c of nivel.colisiones) {
          const dentro =
            d.centro[0] > c.min[0] && d.centro[0] < c.max[0] &&
            d.centro[1] > c.min[1] && d.centro[1] < c.max[1] &&
            d.centro[2] > c.min[2] && d.centro[2] < c.max[2];
          expect(dentro, `dron ${d.id} dentro de una caja en el paso ${i}`).toBe(false);
        }
        // Y el cuerpo no se mete más de 1 cm en un muro.
        for (const c of muros) {
          const px = Math.max(c.min[0], Math.min(d.pos[0], c.max[0]));
          const pz = Math.max(c.min[2], Math.min(d.pos[2], c.max[2]));
          const dd = Math.hypot(d.pos[0] - px, d.pos[2] - pz);
          expect(dd).toBeGreaterThan(d.radio - 0.01);
        }
        expect(g.rejilla.sueloEn(d.pos[0], d.pos[2])).toBe(0); // nunca sobre el hueco
      }
    }
  });

  it('15 drones no se solapan más de un margen pequeño', () => {
    const g = new GestorEnemigos(nivelSalaPasillo(), { semilla: 3 });
    const j = jugador(5, 2);
    for (let k = 0; k < 15; k++) g.aparecer('reptador', [-7 + (k % 5) * 0.3, 0, 6 + Math.floor(k / 5) * 0.3]);
    expect(g.vivos.length).toBe(15);
    let peor = 0;
    for (let i = 0; i < 900; i++) {
      g.paso(DT, j);
      const v = g.vivos;
      for (let a = 0; a < v.length; a++) {
        for (let b = a + 1; b < v.length; b++) {
          const d = Math.hypot(v[a].pos[0] - v[b].pos[0], v[a].pos[2] - v[b].pos[2]);
          const s = v[a].radio + v[b].radio - d;
          peor = Math.max(peor, s);
        }
      }
    }
    expect(peor).toBeLessThan(0.05);
  });

  it('ataca solo dentro de su alcance y respeta el enfriamiento', () => {
    const g = new GestorEnemigos(nivelSalaPasillo());
    const j = jugador(-5, 8);
    const d = g.aparecer('reptador', [-5, 0, 2])!;
    const inicios: number[] = [];
    let golpes = 0;
    for (let i = 0; i < 600; i++) {
      g.paso(DT, j);
      for (const e of g.eventos.vaciar()) {
        if (e.tipo === 'ataque_inicio') {
          inicios.push(i * DT);
          expect(distSup(g, j)).toBeLessThanOrEqual(R.alcance + 1e-9);
        }
        if (e.tipo === 'ataque_golpe' && e.acierta) {
          golpes++;
          expect(distSup(g, j)).toBeLessThanOrEqual(R.alcance + MARGEN_GOLPE);
        }
      }
    }
    expect(inicios.length).toBeGreaterThan(3);
    for (let k = 1; k < inicios.length; k++) {
      expect(inicios[k] - inicios[k - 1]).toBeGreaterThanOrEqual(1 / R.cadencia - 1e-6);
    }
    expect(golpes).toBeGreaterThanOrEqual(inicios.length - 1); // el último puede quedar a medias
    expect(j.golpes).toBe(golpes);
    expect(j.dano).toBe(j.golpes * R.dano);
    expect(d.vivo).toBe(true);
  });

  it('falla el golpe si el jugador se aleja durante la carga, y no ataca lejos', () => {
    const g = new GestorEnemigos(nivelSalaPasillo());
    const j = jugador(-5, 8);
    const d = g.aparecer('reptador', [-5, 0, 2])!;
    let carga = false;
    for (let i = 0; i < 400 && !carga; i++) {
      g.paso(DT, j);
      carga = d.estado === 'atacar';
    }
    expect(carga).toBe(true);
    expect(d.carga).toBeLessThan(0.1);
    j.pos[0] = 5; // salta lejos
    const ev: EventoEnemigo[] = [];
    for (let i = 0; i < Math.ceil(R.cargaAtaque / DT) + 1; i++) {
      g.paso(DT, j);
      ev.push(...g.eventos.vaciar());
    }
    const golpe = ev.find((e) => e.tipo === 'ataque_golpe');
    expect(golpe).toMatchObject({ acierta: false, dano: 0 });
    expect(j.golpes).toBe(0);
    // Mientras está lejos no empieza otro ataque.
    for (let i = 0; i < 20; i++) {
      g.paso(DT, j);
      expect(g.eventos.vaciar().some((e) => e.tipo === 'ataque_inicio')).toBe(false);
    }
  });

  it('el daño fuerte lo aturde y cancela la carga', () => {
    const g = new GestorEnemigos(nivelSalaPasillo());
    const j = jugador(-5, 8);
    const d = g.aparecer('reptador', [-5, 0, 7])!;
    while (d.estado !== 'atacar') g.paso(DT, j);
    d.recibirDano(R.umbralAturdir, d.centro);
    expect(d.estado).toBe('aturdido');
    const ev = g.eventos.vaciar();
    expect(ev.at(-1)).toMatchObject({ tipo: 'herido', aturdido: true, vida: R.vida - R.umbralAturdir });
    for (let i = 0; i < Math.floor(R.tiempoAturdido / DT) - 1; i++) g.paso(DT, j);
    expect(d.estado).toBe('aturdido');
    expect(j.golpes).toBe(0);
    g.paso(DT, j);
    g.paso(DT, j);
    expect(d.estado).not.toBe('aturdido');
    // El daño pequeño no aturde.
    d.recibirDano(1, d.centro);
    expect(d.estado).not.toBe('aturdido');
  });

  it('muere al agotar la vida, emite el evento y libera el hueco', () => {
    const g = new GestorEnemigos(nivelSalaPasillo());
    const j = jugador(-5, 8);
    const d = g.aparecer('reptador', [3, 0, 7])!;
    g.eventos.vaciar();
    d.recibirDano(R.vida - 1, d.centro);
    expect(d.vivo).toBe(true);
    d.recibirDano(5, [0, 0, 0]);
    expect(d.vivo).toBe(false);
    expect(d.estado).toBe('morir');
    const muerte = g.eventos.vaciar().find((e) => e.tipo === 'muerte');
    expect(muerte).toMatchObject({ id: d.id, creditos: R.creditos, enemigo: 'reptador' });
    expect(muerte!.pos[0]).toBeCloseTo(3);
    g.paso(DT, j);
    expect(g.vivos).not.toContain(d);
    d.recibirDano(10, d.centro); // muerto: ya no reacciona
    expect(g.eventos.vaciar()).toEqual([]);
    for (let i = 0; i < Math.ceil(R.tiempoMuerte / DT) + 1; i++) g.paso(DT, j);
    expect(d.estado).toBe('inactivo');
    expect(g.activos).toBe(0);
  });
});

describe('gestor de enemigos', () => {
  it('limita a 15 activos, reutiliza huecos y se reinicia', () => {
    const g = new GestorEnemigos(nivelSalaPasillo());
    const j = jugador(0, -8);
    const creados = [];
    for (let k = 0; k < 15; k++) creados.push(g.aparecer('reptador', [-8 + k, 0, 8]));
    expect(creados.every((d) => d !== null)).toBe(true);
    expect(g.aparecer('reptador', [0, 0, 5])).toBeNull();
    const victima = creados[4]!;
    const idViejo = victima.id;
    victima.recibirDano(1000, victima.centro);
    expect(g.aparecer('reptador', [0, 0, 5])).toBeNull(); // el cuerpo aún ocupa el hueco
    for (let i = 0; i < Math.ceil(R.tiempoMuerte / DT) + 1; i++) g.paso(DT, j);
    const nuevo = g.aparecer('reptador', [0, 0, 5]);
    expect(nuevo).toBe(victima); // mismo objeto reutilizado
    expect(nuevo!.id).not.toBe(idViejo);
    expect(nuevo!.vida).toBe(R.vida);
    const lista = g.vivos;
    g.paso(DT, j);
    expect(g.vivos).toBe(lista); // la lista de vivos no se recrea
    g.reiniciar();
    expect(g.activos).toBe(0);
    expect(g.vivos.length).toBe(0);
    expect(g.eventos.vaciar()).toEqual([]);
  });

  it('es determinista con la misma semilla', () => {
    const correr = (semilla: number) => {
      const g = new GestorEnemigos(nivelSalaPasillo(), { semilla });
      const j = jugador(-2, 5);
      // Varios en el mismo punto: la separación usa el azar.
      for (let k = 0; k < 6; k++) g.aparecer('reptador', [4, 0, 7]);
      const log: string[] = [];
      for (let i = 0; i < 400; i++) {
        j.pos[0] = -2 + Math.sin(i * 0.02) * 3;
        g.paso(DT, j);
        if (i === 200) g.vivos[0]?.recibirDano(30, [0, 0, 0]);
        for (const e of g.eventos.vaciar()) log.push(JSON.stringify(e));
      }
      return { log, pos: g.drones.map((d) => [...d.pos, d.estado]) };
    };
    const a = correr(42);
    const b = correr(42);
    expect(a).toEqual(b);
    const c = correr(43);
    expect(c.pos).not.toEqual(a.pos);
  });

  it('el reinicio repite exactamente la misma partida', () => {
    const g = new GestorEnemigos(nivelSalaPasillo(), { semilla: 5 });
    const correr = () => {
      const j = jugador(-2, 5);
      for (let k = 0; k < 4; k++) g.aparecer('reptador', [4, 0, 7]);
      for (let i = 0; i < 200; i++) g.paso(DT, j);
      return g.drones.map((d) => [...d.pos]);
    };
    const a = correr();
    g.reiniciar();
    expect(correr()).toEqual(a);
  });

  it('15 drones en una estación de 60 × 60 m: menos de 1 ms por paso de media', () => {
    const g = new GestorEnemigos(nivelEstacion60(), { semilla: 9 });
    const j = jugador(-25, -25);
    for (let k = 0; k < 15; k++) {
      const sala = k % 6;
      g.aparecer('reptador', [-25 + sala * 10, 0, 25 - Math.floor(k / 6) * 10]);
    }
    // El jugador recorre la estación en zigzag (cambia de celda casi en cada paso).
    const mover = (i: number) => {
      const t = i * DT;
      j.pos[0] = -25 + ((t * 3) % 50);
      j.pos[2] = -25 + Math.floor((t * 3) / 50) * 10;
      if (j.pos[2] > 25) j.pos[2] = 25;
    };
    for (let i = 0; i < 120; i++) {
      mover(i);
      g.paso(DT, j); // calentamiento del JIT
      g.eventos.vaciar();
    }
    const N = 1800;
    const r0 = g.flujo.recalculos;
    const t0 = performance.now();
    for (let i = 120; i < 120 + N; i++) {
      mover(i);
      g.paso(DT, j);
      g.eventos.vaciar();
    }
    const medio = (performance.now() - t0) / N;
    const recalc = g.flujo.recalculos - r0;
    console.log(`Presupuesto: ${medio.toFixed(3)} ms/paso, ${recalc} recálculos del flujo en ${(N * DT).toFixed(0)} s`);
    expect(g.vivos.length).toBe(15);
    expect(recalc).toBeLessThanOrEqual(Math.ceil((N * DT) / 0.25) + 1);
    expect(medio).toBeLessThan(1);
  });
});

const MEZCLA: readonly TipoEnemigo[] = [
  'reptador', 'escupidor', 'coloso', 'reptador', 'escupidor', 'reptador', 'reptador', 'escupidor',
  'reptador', 'reptador', 'escupidor', 'reptador', 'coloso', 'reptador', 'escupidor',
];

describe('mezcla de los tres drones', () => {
  it('admite los tres tipos dentro del mismo límite de 15', () => {
    const g = new GestorEnemigos(nivelEstacion60());
    for (const t of ['reptador', 'escupidor', 'coloso'] as const) expect(ENEMIGOS[t].implementado).toBe(true);
    for (let k = 0; k < 15; k++) expect(g.aparecer(MEZCLA[k], [-25 + k * 0.1, 0, -25])).not.toBeNull();
    expect(g.aparecer('coloso', [0, 0, 0])).toBeNull();
    expect(g.aparecer('reptador', [0, 0, 0])).toBeNull();
    expect(g.activos).toBe(15);
    expect(g.vivos.map((d) => d.tipo).filter((t) => t === 'coloso')).toHaveLength(2);
  });

  it('15 drones de los tres tipos no se solapan ni atraviesan paredes', () => {
    const nivel = nivelSalaPasillo();
    const g = new GestorEnemigos(nivel, { semilla: 12 });
    const j = jugador(-6, 8);
    MEZCLA.forEach((t, k) => g.aparecer(t, [-8 + (k % 5) * 3.5, 0, 1.5 + Math.floor(k / 5) * 2.5]));
    expect(g.vivos.length).toBe(15);
    const muros = nivel.colisiones.filter((c) => c.max[1] > 0.3 && c.min[1] < 2.2);
    let peorSolape = 0;
    let peorPared = 0;
    for (let i = 0; i < 60 * 25; i++) {
      // El jugador se pasea por la sala y se mete al pasillo.
      const t = i * DT;
      j.pos[0] = Math.sin(t * 0.5) * 7 * (t % 20 < 12 ? 1 : 0);
      j.pos[2] = t % 20 < 12 ? 6 + Math.cos(t * 0.4) * 3 : -6;
      g.paso(DT, j);
      g.eventos.vaciar();
      const v = g.vivos;
      for (let a = 0; a < v.length; a++) {
        for (let b = a + 1; b < v.length; b++) {
          // La embestida del coloso (9 m/s) arrolla lo que encuentra: un fotograma de solape no cuenta.
          if (v[a].estado === 'embestir' || v[b].estado === 'embestir') continue;
          const d = Math.hypot(v[a].pos[0] - v[b].pos[0], v[a].pos[2] - v[b].pos[2]);
          peorSolape = Math.max(peorSolape, v[a].radio + v[b].radio - d);
        }
        for (const c of muros) {
          if (c.max[1] <= v[a].pos[1] + 0.3) continue;
          const px = Math.max(c.min[0], Math.min(v[a].pos[0], c.max[0]));
          const pz = Math.max(c.min[2], Math.min(v[a].pos[2], c.max[2]));
          peorPared = Math.max(peorPared, v[a].radio - Math.hypot(v[a].pos[0] - px, v[a].pos[2] - pz));
        }
        expect(g.rejilla.sueloEn(v[a].pos[0], v[a].pos[2])).toBe(0);
      }
    }
    expect(peorSolape).toBeLessThan(0.1); // en una sala atestada, contra las paredes, quedan solapes de pocos cm
    expect(peorPared).toBeLessThan(0.02);
  });

  it('es determinista con la misma semilla, también con proyectiles y embestidas', () => {
    const correrMezcla = (semilla: number) => {
      const g = new GestorEnemigos(nivelEstacion60(), { semilla });
      const j = jugador(-25, -25);
      MEZCLA.forEach((t, k) => g.aparecer(t, [-27 + (k % 6) * 2, 0, -17 + Math.floor(k / 6) * 2]));
      const log: string[] = [];
      for (let i = 0; i < 60 * 20; i++) {
        j.pos[0] = -25 + Math.sin(i * 0.01) * 3;
        g.paso(DT, j);
        if (i === 300) g.vivos[1]?.recibirDano(40, [0, 0, 0]);
        for (const e of g.eventos.vaciar()) log.push(JSON.stringify(e));
      }
      return { log, pos: g.drones.map((d) => [...d.pos, d.estado]) };
    };
    const a = correrMezcla(21);
    const b = correrMezcla(21);
    expect(a).toEqual(b);
    expect(a.log.some((e) => e.includes('proyectil_disparo'))).toBe(true);
    expect(correrMezcla(22).pos).not.toEqual(a.pos);
  });

  it('el reinicio repite exactamente la misma partida con los tres tipos', () => {
    const g = new GestorEnemigos(nivelSalaPasillo(), { semilla: 5 });
    const jugarla = () => {
      const j = jugador(-2, 5);
      MEZCLA.slice(0, 9).forEach((t, k) => g.aparecer(t, [-8 + k, 0, 7]));
      const log: string[] = [];
      for (let i = 0; i < 600; i++) {
        g.paso(DT, j);
        for (const e of g.eventos.vaciar()) log.push(JSON.stringify(e));
      }
      return [log, g.drones.map((d) => [...d.pos])];
    };
    const a = jugarla();
    g.reiniciar();
    expect(g.proyectiles.activos).toBe(0);
    expect(jugarla()).toEqual(a);
  });

  it('15 drones mezclados en 60 × 60 m: menos de 1 ms por paso de media', () => {
    const g = new GestorEnemigos(nivelEstacion60(), { semilla: 9 });
    const j = jugador(-25, -25);
    for (let k = 0; k < 15; k++) g.aparecer(MEZCLA[k], [-25 + (k % 6) * 10, 0, 25 - Math.floor(k / 6) * 10]);
    const mover = (i: number) => {
      const t = i * DT;
      j.pos[0] = -25 + ((t * 3) % 50);
      j.pos[2] = Math.min(25, -25 + Math.floor((t * 3) / 50) * 10);
    };
    for (let i = 0; i < 120; i++) {
      mover(i);
      g.paso(DT, j);
      g.eventos.vaciar();
    }
    const N = 1800;
    const t0 = performance.now();
    for (let i = 120; i < 120 + N; i++) {
      mover(i);
      g.paso(DT, j);
      g.eventos.vaciar();
    }
    const medio = (performance.now() - t0) / N;
    console.log(`Presupuesto mezcla: ${medio.toFixed(3)} ms/paso`);
    expect(g.vivos.length).toBe(15);
    expect(medio).toBeLessThan(1);
  });
});
