import { describe, expect, it } from 'vitest';
import { MundoRayos } from '../armas/rayos';
import { ENEMIGOS } from '../datos/enemigos';
import { ColaEventos } from '../tipos';
import { GestorEnemigos } from './enemigos';
import { MAX_PROYECTILES, Proyectiles, type ParamsProyectil } from './proyectiles';
import { DT, correr, jugador, nivelSala } from './pruebas';
import type { EventoEnemigo } from './tipos';

const PRM: ParamsProyectil = { velocidad: 10, radio: 0.15, dano: 14, radioArea: 1.2, vida: 3 };

function banco() {
  const nivel = nivelSala(40, 20);
  const cola = new ColaEventos<EventoEnemigo>();
  const p = new Proyectiles(new MundoRayos(nivel.colisiones), cola);
  return { p, cola };
}

describe('proyectiles', () => {
  it('dan al jugador quieto', () => {
    const { p, cola } = banco();
    const j = jugador(0, 0);
    p.disparar(1, [-10, 1.2, 0], [1, 0, 0], PRM);
    for (let i = 0; i < 60 * 3; i++) p.paso(DT, j);
    const ev = cola.vaciar();
    expect(ev[0]).toMatchObject({ tipo: 'proyectil_disparo', origen: 1, velocidad: 10 });
    const imp = ev.find((e) => e.tipo === 'proyectil_impacto');
    expect(imp).toMatchObject({ objetivo: 'jugador', dano: PRM.dano });
    expect(j.golpes).toBe(1);
    expect(j.dano).toBe(PRM.dano);
    expect(p.activos).toBe(0);
  });

  it('fallan si el jugador se aparta y chocan con la pared del fondo', () => {
    const { p, cola } = banco();
    const j = jugador(0, 4); // 4 m a un lado: fuera del área
    p.disparar(1, [-10, 1.2, 0], [1, 0, 0], PRM);
    for (let i = 0; i < 60 * 4; i++) p.paso(DT, j);
    const imp = cola.vaciar().find((e) => e.tipo === 'proyectil_impacto');
    expect(imp).toMatchObject({ objetivo: 'nivel', dano: 0, normal: [-1, 0, 0] });
    expect((imp as { pos: number[] }).pos[0]).toBeCloseTo(19.8, 1);
    expect(j.golpes).toBe(0);
  });

  it('el daño de área alcanza al jugador que queda cerca del impacto, atenuado', () => {
    const { p } = banco();
    const j = jugador(19.2, 0); // pegado a la pared del fondo, y el disparo pasa por encima
    p.disparar(1, [0, 2.4, 0], [1, 0, 0], PRM);
    for (let i = 0; i < 60 * 4; i++) p.paso(DT, j);
    expect(j.golpes).toBe(1);
    expect(j.dano).toBeGreaterThan(0);
    expect(j.dano).toBeLessThan(PRM.dano);
  });

  it('chocan con paredes interiores y con el suelo', () => {
    const nivel = nivelSala(40, 20, [{ min: [-0.2, 0, -3], max: [0.2, 3, 3] }]);
    const cola = new ColaEventos<EventoEnemigo>();
    const p = new Proyectiles(new MundoRayos(nivel.colisiones), cola);
    const j = jugador(10, 8);
    p.disparar(1, [-5, 1, 0], [1, 0, 0], PRM);
    p.disparar(2, [-5, 1, 8], [1, -0.5, 0], PRM);
    for (let i = 0; i < 60 * 3; i++) p.paso(DT, j);
    const imp = (cola.vaciar().filter((e) => e.tipo === 'proyectil_impacto') as { id: number; pos: number[]; normal: number[] }[])
      .sort((a, b) => a.id - b.id);
    expect(imp).toHaveLength(2);
    expect(imp[0].pos[0]).toBeCloseTo(-0.2, 2);
    expect(imp[1].normal).toEqual([0, 1, 0]);
    expect(imp[1].pos[1]).toBeCloseTo(0, 2);
  });

  it('no atraviesan un muro fino aunque vayan muy rápido', () => {
    const nivel = nivelSala(40, 20, [{ min: [0, 0, -3], max: [0.05, 3, 3] }]);
    const cola = new ColaEventos<EventoEnemigo>();
    const p = new Proyectiles(new MundoRayos(nivel.colisiones), cola);
    p.disparar(1, [-5, 1, 0], [1, 0, 0], { ...PRM, velocidad: 600 });
    p.paso(DT, jugador(10, 8));
    const imp = cola.vaciar().find((e) => e.tipo === 'proyectil_impacto') as { pos: number[] };
    expect(imp.pos[0]).toBeCloseTo(0, 3);
  });

  it('un tiro rapidísimo tampoco se salta al jugador', () => {
    const { p } = banco();
    const j = jugador(0, 0);
    p.disparar(1, [-10, 1.2, 0], [1, 0, 0], { ...PRM, velocidad: 900 });
    p.paso(DT, j);
    expect(j.golpes).toBe(1);
  });

  it('por encima de la cabeza del jugador pasan de largo', () => {
    const { p } = banco();
    const j = jugador(0, 0);
    p.disparar(1, [-10, 2.6, 0], [1, 0, 0], PRM);
    for (let i = 0; i < 60 * 3; i++) p.paso(DT, j);
    expect(j.golpes).toBe(0);
  });

  it('el fondo es fijo: no crece, se llena y se reutiliza', () => {
    const { p } = banco();
    const lista = p.lista;
    const j = jugador(0, 9);
    for (let i = 0; i < MAX_PROYECTILES; i++) expect(p.disparar(1, [-15, 1, 0], [0, 0, 1], PRM)).not.toBeNull();
    expect(p.disparar(1, [-15, 1, 0], [0, 0, 1], PRM)).toBeNull();
    for (let i = 0; i < 60 * 3; i++) p.paso(DT, j);
    expect(p.activos).toBe(0);
    expect(p.disparar(1, [0, 1, 0], [1, 0, 0], PRM)).not.toBeNull();
    expect(p.lista).toBe(lista);
    expect(p.lista).toHaveLength(MAX_PROYECTILES);
  });

  it('se disipan al agotar su vida', () => {
    const { p, cola } = banco();
    p.disparar(1, [0, 5, 0], [0, 1, 0], { ...PRM, velocidad: 0.1, vida: 1 }); // lentísimo, sin pared a la vista
    for (let i = 0; i < 70; i++) p.paso(DT, jugador(10, 8));
    expect(p.activos).toBe(0);
    expect(cola.vaciar().some((e) => e.tipo === 'proyectil_impacto')).toBe(false);
  });
});

describe('escupidor + proyectil', () => {
  it('el jugador quieto recibe los disparos', () => {
    const g = new GestorEnemigos(nivelSala(40, 20), { semilla: 11 });
    const j = jugador(-10, 0);
    g.aparecer('escupidor', [0, 0, 0]);
    const ev = correr(g, j, 60 * 20);
    expect(ev.some((e) => e.tipo === 'proyectil_impacto' && e.objetivo === 'jugador')).toBe(true);
    expect(j.dano).toBeGreaterThanOrEqual(ENEMIGOS.escupidor.dano);
  });

  it('si el jugador se aparta de lado en cuanto sale el proyectil, este falla', () => {
    const g = new GestorEnemigos(nivelSala(40, 20), { semilla: 11 });
    const j = jugador(-10, 0);
    g.aparecer('escupidor', [0, 0, 0]);
    let disparos = 0;
    let esquivados = 0;
    let pasosLado = 0; // pasos de carrera lateral que le quedan
    let signo = 1;
    for (let i = 0; i < 60 * 25; i++) {
      g.paso(DT, j);
      for (const e of g.eventos.vaciar()) {
        if (e.tipo === 'proyectil_disparo') {
          disparos++;
          pasosLado = 30; // 0,5 s a 6 m/s: 3 m, fuera del radio de área
          signo = -signo;
        }
        if (e.tipo === 'proyectil_impacto' && e.objetivo === 'nivel' && e.dano === 0) esquivados++;
      }
      if (pasosLado > 0) {
        j.pos[2] += signo * 6 * DT;
        pasosLado--;
      }
    }
    expect(disparos).toBeGreaterThanOrEqual(4);
    expect(j.golpes).toBe(0);
    expect(esquivados).toBeGreaterThanOrEqual(disparos - 1);
  });
});
