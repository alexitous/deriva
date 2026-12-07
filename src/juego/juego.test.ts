import { describe, expect, it } from 'vitest';
import estacion from '../nivel/estacion.json';
import type { DatosNivel, Vec3 } from '../nivel/tipos';
import { EntradaCombate } from '../entrada/combate';
import type { DatosOleada } from '../sim/datos/oleadas';
import { AlmacenMemoria } from '../sim/oleadas/simular';
import { Juego, OBJETIVO_AUTO, type CuerpoJugador, type EventoJuego } from './juego';
import { direccionMira, mirarA } from './mira';

const DT = 1 / 60;
const nivel = estacion as unknown as DatosNivel;
const inicio = nivel.inicio.pos;

function cuerpo(yaw = 0, pitch = 0): CuerpoJugador {
  return { pos: [...inicio] as Vec3, ojos: [inicio[0], inicio[1] + 1.65, inicio[2]], yaw, pitch, vel: 0 };
}

describe('mira', () => {
  it('mirarA y direccionMira son inversas', () => {
    const o: Vec3 = [1, 1.65, 2];
    const p: Vec3 = [-2, 0.5, -4];
    const { yaw, pitch } = mirarA(o, p);
    const d = direccionMira(yaw, pitch);
    const l = Math.hypot(p[0] - o[0], p[1] - o[1], p[2] - o[2]);
    for (let i = 0; i < 3; i++) expect(d[i]).toBeCloseTo((p[i] - o[i]) / l, 9);
    expect(direccionMira(0, 0)).toEqual([-0, 0, -1]);
  });
});

describe('juego', () => {
  it('empieza sin partida (paseo) y la partida arranca con el fusil Cerbero y la pistola', () => {
    const j = new Juego(nivel);
    expect(j.fase).toBe('paseo');
    expect(j.partida).toBeNull();
    const p = j.empezar();
    expect(j.fase).toBe('jugando');
    expect(p.arsenal.llevadas).toEqual(['pistola', 'fusil']);
    const e = p.estado();
    expect(e.arma).toBe('fusil');
    expect(e.cargador).toBe(45);
    // En la mano desde el principio: sin el medio segundo de sacar el arma.
    expect(p.arsenal.actual.estado).toBe('lista');
    const c = new EntradaCombate();
    c.manual = true;
    j.paso(DT, cuerpo(), c);
    expect(j.partida!.estado().cargador).toBe(44);
  });

  it('la tienda solo se abre en la pausa tras una oleada junto a la terminal y saltar la pausa lanza la oleada', () => {
    const j = new Juego(nivel);
    const p = j.empezar();
    const c = new EntradaCombate();
    const t = nivel.terminales![0].pos;
    const junto: CuerpoJugador = { pos: [...t] as Vec3, ojos: [t[0], 1.65, t[2]], yaw: 0, pitch: 0, vel: 0 };
    j.paso(DT, cuerpo(), c);
    expect(j.tiendaDisponible).toBe(false);
    // En la preparación de la oleada 1 no se ofrece, ni junto a la consola.
    j.paso(DT, junto, c);
    expect(p.fase).toBe('preparacion');
    expect(j.tiendaDisponible).toBe(false);
    expect(j.comprar('municion')).toEqual({ ok: false, motivo: 'cerrada' });
    expect(j.pausaSaltable).toBe(true);
    expect(j.saltarPausa()).toBe(true);
    j.paso(DT, junto, c);
    expect(p.fase).toBe('oleada');
    expect(j.tiendaDisponible).toBe(false);
    expect(j.comprar('municion')).toEqual({ ok: false, motivo: 'cerrada' });
    // Superada la oleada (se retiran sus drones a mano), en la pausa sí.
    for (let i = 0; i < 60 * 180 && p.fase === 'oleada'; i++) {
      for (const d of p.gestor.vivos) d.recibirDano(1e6, d.centro);
      j.paso(DT, junto, c);
    }
    expect(p.fase).toBe('pausa');
    expect(j.tiendaDisponible).toBe(true);
    p.marcador.creditos = 0;
    expect(j.comprar('municion').ok).toBe(false);
    expect(j.pausaSaltable).toBe(true);
    expect(j.saltarPausa()).toBe(true);
    j.paso(DT, junto, c);
    expect(p.fase).toBe('oleada');
    expect(j.tiendaDisponible).toBe(false);
  });

  it('disparar gasta munición, R recarga y 1-2 cambian de arma', () => {
    const j = new Juego(nivel);
    j.empezar({ sinOleadas: true });
    const c = new EntradaCombate();
    const cu = cuerpo();
    for (let i = 0; i < 40; i++) j.paso(DT, cu, c); // sacar el arma
    c.manual = true;
    for (let i = 0; i < 30; i++) j.paso(DT, cu, c);
    c.manual = false;
    const gastado = j.partida!.estado().cargador;
    expect(gastado).toBeLessThan(45);
    c.pedirRecarga();
    for (let i = 0; i < 60 * 3; i++) j.paso(DT, cu, c);
    expect(j.partida!.estado().cargador).toBe(45);
    expect(j.partida!.estado().reserva).toBe(135 - (45 - gastado));
    c.pedirArma(0);
    j.paso(DT, cu, c);
    expect(j.partida!.estado().arma).toBe('pistola');
    c.pedirCiclo(1);
    j.paso(DT, cu, c);
    expect(j.partida!.estado().arma).toBe('fusil');
    c.pedirCiclo(-1);
    j.paso(DT, cu, c);
    expect(j.partida!.estado().arma).toBe('pistola');
  });

  it('pausa congela la partida y abandonar vuelve al paseo sin heredar nada', () => {
    const j = new Juego(nivel);
    j.empezar();
    const c = new EntradaCombate();
    j.paso(DT, cuerpo(), c);
    const t = j.partida!.estado().tiempo;
    j.pausar(true);
    for (let i = 0; i < 60; i++) j.paso(DT, cuerpo(), c);
    expect(j.partida!.estado().tiempo).toBe(t);
    j.pausar(false);
    j.paso(DT, cuerpo(), c);
    expect(j.partida!.estado().tiempo).toBeGreaterThan(t);
    j.abandonar();
    expect(j.fase).toBe('paseo');
    expect(j.partida).toBeNull();
  });

  it('invulnerable avisa del golpe pero no baja la vida; sin ella, se muere y se guarda la marca', () => {
    const almacen = new AlmacenMemoria();
    const j = new Juego(nivel, { almacen });
    j.invulnerable = true;
    const p = j.empezar({ sinOleadas: true });
    p.jugador.recibirDano(500, [0, 1, 0]);
    expect(p.jugador.vida).toBe(p.jugador.vidaMax);
    j.paso(DT, cuerpo(), new EntradaCombate());
    expect(j.vaciarEventos().some((e) => e.tipo === 'jugador_herido')).toBe(true);
    j.invulnerable = false;
    p.marcador.puntuacion = 1234;
    p.jugador.recibirDano(500, [0, 1, 0]);
    j.paso(DT, cuerpo(), new EntradaCombate());
    expect(j.fase).toBe('fin');
    expect(j.resultado).toMatchObject({ victoria: false, puntuacion: 1234, mejor: 1234, nuevaMarca: true });
    expect(almacen.leer()).toBe(1234);
    // Reintentar: partida nueva desde cero.
    const q = j.empezar();
    expect(q).not.toBe(p);
    expect(q.estado()).toMatchObject({ vida: 100, creditos: 0, puntuacion: 0, enemigosVivos: 0, cargador: 45 });
    expect(j.resultado).toBeNull();
  });

  it('el objetivo exterior se completa solo al cabo de unos segundos', () => {
    const oleadas: DatosOleada[] = [{
      composicion: { reptador: 0, escupidor: 0, coloso: 0 }, intervalo: 1, maxSimultaneo: 4,
      jefe: false, objetivoExterior: true, pausa: 20,
    }];
    const j = new Juego(nivel, { oleadas });
    const p = j.empezar();
    p.director.saltarPausa();
    const c = new EntradaCombate();
    const ev: EventoJuego[] = [];
    let pasos = 0;
    while (j.fase === 'jugando' && pasos < 60 * 30) {
      j.paso(DT, cuerpo(), c);
      ev.push(...j.vaciarEventos());
      pasos++;
    }
    expect(ev.some((e) => e.tipo === 'objetivo_exterior')).toBe(true);
    expect(ev.some((e) => e.tipo === 'objetivo_auto')).toBe(true);
    expect(j.fase).toBe('fin');
    expect(j.resultado?.victoria).toBe(true);
    expect(pasos * DT).toBeGreaterThan(OBJETIVO_AUTO - 0.1);
    expect(pasos * DT).toBeLessThan(OBJETIVO_AUTO + 1);
  });
});
