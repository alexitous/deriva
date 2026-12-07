import { describe, expect, it } from 'vitest';
import { COLOSO, ENEMIGOS } from '../datos/enemigos';
import { GestorEnemigos } from './enemigos';
import { Coloso } from './coloso';
import { DT, correr, jugador, nivelDosSalas, nivelSala } from './pruebas';
import type { EventoEnemigo } from './tipos';

const C = ENEMIGOS.coloso;
const R = ENEMIGOS.reptador;

function nuevo(nivel = nivelSala(40, 20), semilla = 1) {
  const g = new GestorEnemigos(nivel, { semilla });
  return { g, aparecer: (x: number, z: number) => g.aparecer('coloso', [x, 0, z]) as Coloso };
}

describe('coloso', () => {
  it('es lento, grande y con mucha vida', () => {
    expect(C.velocidad).toBeLessThan(R.velocidad / 2);
    expect(C.radio).toBeGreaterThan(R.radio * 1.8); // reptador de 0,40 m desde H2.7
    expect(C.vida).toBeGreaterThanOrEqual(10 * R.vida);
  });

  it('golpe de área con anticipación larga: acierta al que se queda y falla al que se aparta', () => {
    for (const aparta of [false, true]) {
      const { g, aparecer } = nuevo();
      const j = jugador(0, 0);
      const d = aparecer(3, 0);
      d.enfriamientoEmbestida = 1e9; // solo el golpe
      let golpe: EventoEnemigo | undefined;
      for (let i = 0; i < 60 * 10 && !golpe; i++) {
        g.paso(DT, j);
        for (const e of g.eventos.vaciar()) {
          if (e.tipo === 'ataque_inicio') {
            expect(e).toMatchObject({ modo: 'area', duracion: C.cargaAtaque });
            if (aparta) j.pos[0] = -10; // se aleja de un salto: fuera del área durante la carga
          }
          if (e.tipo === 'ataque_golpe') golpe = e;
        }
      }
      expect(golpe).toMatchObject({ modo: 'area', acierta: !aparta });
      expect(j.golpes).toBe(aparta ? 0 : 1);
      expect(C.cargaAtaque).toBeGreaterThanOrEqual(1);
    }
  });

  it('embiste en línea recta cuando ve al jugador a media distancia', () => {
    const { g, aparecer } = nuevo();
    const j = jugador(-8, 0);
    const d = aparecer(2, 0);
    let aviso = -1;
    let velMax = 0;
    let dirY = 0;
    for (let i = 0; i < 60 * 12; i++) {
      g.paso(DT, j);
      for (const e of g.eventos.vaciar()) if (e.tipo === 'ataque_inicio' && e.modo === 'embestida' && aviso < 0) aviso = i;
      if (d.estado === 'embestir') {
        velMax = Math.max(velMax, Math.hypot(d.vel[0], d.vel[1]));
        dirY = Math.max(dirY, Math.abs(d.vel[1]));
      }
      if (d.estado === 'embestir_aviso') expect(d.vel[0]).toBe(0);
    }
    expect(aviso).toBeGreaterThan(0);
    expect(velMax).toBeGreaterThan(COLOSO.embVelocidad * 0.95);
    expect(velMax).toBeGreaterThan(C.velocidad * 4);
    expect(dirY).toBeLessThan(0.5); // jugador y dron alineados en X: va recto
  });

  it('el aviso de la embestida dura lo anunciado y la carga sube de 0 a 1', () => {
    const { g, aparecer } = nuevo();
    const j = jugador(-8, 0);
    const d = aparecer(2, 0);
    let t0 = -1;
    let t1 = -1;
    let cargaMax = 0;
    for (let i = 0; i < 60 * 12 && t1 < 0; i++) {
      g.paso(DT, j);
      if (d.estado === 'embestir_aviso') {
        if (t0 < 0) t0 = i;
        cargaMax = Math.max(cargaMax, d.carga);
      }
      if (d.estado === 'embestir' && t1 < 0) t1 = i;
    }
    expect((t1 - t0) * DT).toBeGreaterThanOrEqual(COLOSO.embAviso - 2 * DT);
    expect((t1 - t0) * DT).toBeLessThan(COLOSO.embAviso + 0.1);
    expect(cargaMax).toBeGreaterThan(0.95);
  });

  it('la embestida se esquiva de lado y, si choca con la pared, queda aturdido', () => {
    const { g, aparecer } = nuevo();
    const j = jugador(-17, 0); // cerca del muro del fondo: la embestida llega a él
    const d = aparecer(-6, 0);
    let esquivando = 0;
    let choque: EventoEnemigo | undefined;
    let arrollado = false;
    let t = 0;
    let aturdidoTiempo = 0;
    for (let i = 0; i < 60 * 14; i++) {
      // El jugador espera; al empezar la embestida corre de lado 2 s... basta medio segundo.
      if (d.estado === 'embestir' && esquivando === 0 && !choque) esquivando = 30;
      if (esquivando > 0) {
        j.pos[2] += 6 * DT;
        esquivando--;
      }
      g.paso(DT, j);
      for (const e of g.eventos.vaciar()) {
        if (e.tipo === 'embestida_choque') choque = e;
        if (e.tipo === 'ataque_golpe' && e.modo === 'embestida' && e.acierta) arrollado = true;
      }
      if (choque) {
        if (d.estado === 'aturdido') aturdidoTiempo += DT;
        else if (t++ > 5) break;
      }
    }
    expect(arrollado).toBe(false);
    expect(j.golpes).toBe(0);
    expect(choque).toMatchObject({ duracion: COLOSO.tiempoAturdidoPared });
    expect(aturdidoTiempo).toBeGreaterThanOrEqual(COLOSO.tiempoAturdidoPared - 0.1);
    expect(d.pos[0]).toBeLessThan(-20 + 0.2 + C.radio + 0.2); // junto al muro del fondo
  });

  it('si el jugador no se mueve, la embestida le arrolla', () => {
    const { g, aparecer } = nuevo();
    const j = jugador(-8, 0);
    aparecer(2, 0);
    const ev = correr(g, j, 60 * 8);
    expect(ev.some((e) => e.tipo === 'ataque_golpe' && e.modo === 'embestida' && e.acierta)).toBe(true);
    expect(j.historial).toContain(COLOSO.embDano);
  });

  it('el daño por la espalda se multiplica; de frente, no', () => {
    const { g, aparecer } = nuevo();
    const j = jugador(0, 0);
    const d = aparecer(0, -5); // mira hacia -Z (yaw 0)
    g.paso(DT, j);
    d.yaw = 0;
    g.eventos.vaciar();
    const base = 20;
    d.recibirDano(base, [0, 1, -5 + 1]); // golpe desde +Z: por detrás
    const detras = g.eventos.vaciar().at(-1);
    expect(detras).toMatchObject({ tipo: 'herido', dano: base * COLOSO.multEspalda, espalda: true });
    d.recibirDano(base, [0, 1, -5 - 1]); // desde -Z: de frente
    const delante = g.eventos.vaciar().at(-1);
    expect(delante).toMatchObject({ tipo: 'herido', dano: base });
    expect((delante as { espalda?: boolean }).espalda).toBeUndefined();
    d.recibirDano(base, [1, 1, -5]); // de lado: tampoco
    expect(g.eventos.vaciar().at(-1)).toMatchObject({ dano: base });
    expect(d.vida).toBe(C.vida - base * COLOSO.multEspalda - 2 * base);
  });

  it('la espalda depende de hacia dónde mira en ese momento', () => {
    const { g, aparecer } = nuevo();
    const d = aparecer(0, 0);
    g.eventos.vaciar();
    d.yaw = Math.PI / 2; // mira hacia -X
    d.recibirDano(10, [3, 1, 0]); // llega desde +X: por detrás
    expect(g.eventos.vaciar().at(-1)).toMatchObject({ dano: 10 * COLOSO.multEspalda, espalda: true });
  });

  it('aguanta mucho y muere dando sus créditos', () => {
    const { g, aparecer } = nuevo();
    const d = aparecer(0, 0);
    g.eventos.vaciar();
    d.recibirDano(C.vida - 1, [0, 1, 0]);
    expect(d.vivo).toBe(true);
    d.recibirDano(1000, [0, 1, 0]);
    expect(d.vivo).toBe(false);
    expect(g.eventos.vaciar().at(-1)).toMatchObject({ tipo: 'muerte', enemigo: 'coloso', creditos: C.creditos });
  });

  it('romperPuerta existe y todavía no hace nada', () => {
    const { aparecer } = nuevo();
    const d = aparecer(0, 0);
    expect(d.romperPuerta({ id: 1 })).toBe(false);
  });
});

describe('coloso: pasos estrechos', () => {
  const cruza = (hueco: number, tipo: 'coloso' | 'reptador') => {
    const g = new GestorEnemigos(nivelDosSalas(hueco), { semilla: 2 });
    const j = jugador(6, 4); // al otro lado del muro, sin visión directa
    const d = g.aparecer(tipo, [-6, 0, 4])!;
    expect(g.rejilla.lineaVision(-6, 4, 6, 4)).toBe(false);
    let maxX = -Infinity;
    for (let i = 0; i < 60 * 60; i++) {
      g.paso(DT, j);
      g.eventos.vaciar();
      maxX = Math.max(maxX, d.pos[0]);
    }
    return maxX > 0.5;
  };

  it('no atraviesa un paso más estrecho que él, pero el reptador sí', () => {
    expect(cruza(1.4, 'reptador')).toBe(true);
    expect(cruza(1.4, 'coloso')).toBe(false);
  });

  it('pasa por un hueco de 2 m (una puerta normal)', () => {
    expect(cruza(2.0, 'coloso')).toBe(true);
  });

  it('el gestor mantiene una rejilla por radio, compartida por los que tienen el mismo', () => {
    const g = new GestorEnemigos(nivelDosSalas(2));
    const a = g.navegacion(C.radio);
    const b = g.navegacion(C.radio);
    const r = g.navegacion(R.radio);
    expect(a).toBe(b);
    expect(a.rejilla).not.toBe(r.rejilla);
    expect(r.rejilla).toBe(g.rejilla);
    expect(a.rejilla.radio).toBe(C.radio);
    expect(g.navegacion(ENEMIGOS.escupidor.radio).rejilla.radio).toBe(ENEMIGOS.escupidor.radio);
  });

  it('el campo de flujo de un radio solo se recalcula si hay drones de ese radio', () => {
    const g = new GestorEnemigos(nivelDosSalas(2));
    const j = jugador(6, 4);
    g.aparecer('reptador', [-6, 0, 4]);
    for (let i = 0; i < 120; i++) {
      j.pos[0] = 6 + (i % 10) * 0.2;
      g.paso(DT, j);
    }
    expect(g.flujo.recalculos).toBeGreaterThan(0);
    expect((g.navegacion(C.radio) as unknown as { flujo: { recalculos: number } }).flujo.recalculos).toBe(0);
  });
});
