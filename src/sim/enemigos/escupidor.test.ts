import { describe, expect, it } from 'vitest';
import { ENEMIGOS, ESCUPIDOR } from '../datos/enemigos';
import { nivelSalaPasillo } from '../nav/nivelPrueba';
import { GestorEnemigos } from './enemigos';
import { DT, correr, distancia, jugador, nivelSala } from './pruebas';
import type { EventoEnemigo } from './tipos';

const E = ENEMIGOS.escupidor;

describe('escupidor', () => {
  it('se coloca a 8-14 m del jugador y se queda ahí disparando', () => {
    const g = new GestorEnemigos(nivelSala(40, 20), { semilla: 3 });
    const j = jugador(-15, 0);
    const d = g.aparecer('escupidor', [-13, 0, 1])!; // empieza a 2 m
    let fuera = 0;
    let tiros = 0;
    const ev = correr(g, j, 60 * 20, (i) => {
      if (i > 60 * 8) {
        const dist = distancia(d, j);
        if (dist < ESCUPIDOR.distMin - 1.01 || dist > ESCUPIDOR.distMax + 1.01) fuera++;
      }
    });
    tiros = ev.filter((e) => e.tipo === 'proyectil_disparo').length;
    expect(fuera).toBe(0);
    expect(tiros).toBeGreaterThanOrEqual(5);
  });

  it('se aleja cuando el jugador se acerca y lo persigue cuando se aleja', () => {
    const g = new GestorEnemigos(nivelSala(40, 20), { semilla: 4 });
    const j = jugador(0, 0);
    const d = g.aparecer('escupidor', [11, 0, 0])!;
    correr(g, j, 60 * 6);
    expect(distancia(d, j)).toBeGreaterThanOrEqual(ESCUPIDOR.distMin - 1.01);
    // El jugador carga contra él.
    j.pos[0] = d.pos[0] - 3;
    j.pos[2] = d.pos[2];
    const cerca = distancia(d, j);
    expect(cerca).toBeLessThan(4);
    correr(g, j, 60 * 4);
    expect(distancia(d, j)).toBeGreaterThanOrEqual(ESCUPIDOR.distMin - 1.01);
    // Y si se va lejos, viene a buscarlo.
    j.pos[0] = -18;
    j.pos[2] = 0;
    correr(g, j, 60 * 8);
    expect(distancia(d, j)).toBeLessThanOrEqual(ESCUPIDOR.distMax + 1.01);
  });

  it('solo dispara con línea de visión', () => {
    const nivel = nivelSalaPasillo();
    const g = new GestorEnemigos(nivel, { semilla: 5 });
    const j = jugador(0, -8); // al fondo del pasillo, visible solo desde la puerta
    const d = g.aparecer('escupidor', [-7, 0, 7])!;
    expect(g.rejilla.lineaVision(d.pos[0], d.pos[2], j.pos[0], j.pos[2])).toBe(false);
    let primerTiro = -1;
    let sinVista = 0;
    let tiros = 0;
    for (let i = 0; i < 60 * 40; i++) {
      g.paso(DT, j);
      for (const e of g.eventos.vaciar()) {
        if (e.tipo !== 'proyectil_disparo') continue;
        tiros++;
        if (primerTiro < 0) primerTiro = i;
        // Al soltarlo, la línea entre el dron y el jugador está despejada.
        if (!g.rejilla.lineaVision(d.pos[0], d.pos[2], j.pos[0], j.pos[2])) sinVista++;
      }
    }
    expect(tiros).toBeGreaterThanOrEqual(1);
    expect(sinVista).toBe(0);
    // No dispara mientras no ve: tarda más que aparecer + cargar.
    expect(primerTiro * DT).toBeGreaterThan(E.tiempoAparicion + E.cargaAtaque);
  });

  it('no dispara a través de una pared aunque esté a distancia ideal', () => {
    const nivel = nivelSala(40, 20, [{ min: [-0.2, 0, -10], max: [0.2, 3, 10] }]); // muro cerrado
    const g = new GestorEnemigos(nivel, { semilla: 6 });
    const j = jugador(-5, 0);
    g.aparecer('escupidor', [5, 0, 0]);
    const ev = correr(g, j, 60 * 15);
    expect(ev.filter((e) => e.tipo === 'proyectil_disparo' || e.tipo === 'ataque_inicio')).toEqual([]);
  });

  it('avisa antes de disparar: ataque_inicio y, tras la carga, el proyectil', () => {
    const g = new GestorEnemigos(nivelSala(40, 20), { semilla: 7 });
    const j = jugador(-10, 0);
    const d = g.aparecer('escupidor', [0, 0, 0])!;
    const ev: { i: number; e: EventoEnemigo }[] = [];
    let cargaVista = 0;
    for (let i = 0; i < 60 * 12; i++) {
      g.paso(DT, j);
      if (d.estado === 'atacar') cargaVista = Math.max(cargaVista, d.carga);
      for (const e of g.eventos.vaciar()) ev.push({ i, e });
    }
    const inicio = ev.find((x) => x.e.tipo === 'ataque_inicio')!;
    const tiro = ev.find((x) => x.e.tipo === 'proyectil_disparo')!;
    expect(inicio.e).toMatchObject({ modo: 'disparo', duracion: E.cargaAtaque });
    expect((tiro.i - inicio.i) * DT).toBeGreaterThanOrEqual(E.cargaAtaque - DT);
    expect((tiro.i - inicio.i) * DT).toBeLessThan(E.cargaAtaque + 0.1);
    expect(cargaVista).toBeGreaterThan(0.9);
    // Cadencia: dos disparos nunca más juntos que 1/cadencia.
    const tiros = ev.filter((x) => x.e.tipo === 'proyectil_disparo').map((x) => x.i);
    for (let k = 1; k < tiros.length; k++) expect((tiros[k] - tiros[k - 1]) * DT).toBeGreaterThanOrEqual(1 / E.cadencia - 0.05);
  });

  it('el daño fuerte durante la carga lo aturde y cancela el disparo', () => {
    const g = new GestorEnemigos(nivelSala(40, 20), { semilla: 8 });
    const j = jugador(-10, 0);
    const d = g.aparecer('escupidor', [0, 0, 0])!;
    while (d.estado !== 'atacar') g.paso(DT, j);
    g.eventos.vaciar();
    d.recibirDano(E.umbralAturdir, d.centro);
    expect(d.estado).toBe('aturdido');
    const ev = correr(g, j, Math.floor(E.tiempoAturdido / DT) - 2);
    expect(ev.some((e) => e.tipo === 'proyectil_disparo')).toBe(false);
  });

  it('tiene poca vida: unos pocos disparos lo matan y da créditos', () => {
    const g = new GestorEnemigos(nivelSala(40, 20));
    const d = g.aparecer('escupidor', [0, 0, 0])!;
    g.eventos.vaciar();
    expect(E.vida).toBeLessThanOrEqual(60);
    d.recibirDano(E.vida, d.centro);
    expect(g.eventos.vaciar().at(-1)).toMatchObject({ tipo: 'muerte', enemigo: 'escupidor', creditos: E.creditos });
  });
});
