import { describe, expect, it } from 'vitest';
import { ARMAS } from '../../sim/datos/armas';
import {
  ALCANCE_BOTAS, ANGULO_MAX_ARISTA, VEL_DESPEGUE, angulo, CONSUMO_BASE, deInterior, aInterior, direccionEmpuje,
  integrarPropulsion, JugadorGravedadCero, largo, MEDIA_ALTURA, mira, normalizar, Oxigeno, OXIGENO_MAX, punto,
  REBOTE, tiempoParada, VEL_MAX, ZONA_MUERTA, type EntornoGravedadCero, type EstadoInterior, type EventoGravedadCero, type Vec3,
} from './index';
import { caja, cuerpoDeCajas, entrada, rayosDeCajas } from './pruebas';

const DT = 1 / 60;
const SUELO = caja([-20, -1, -20], [20, 0, 20]);
const vacio = rayosDeCajas([]);

/** Avanza `s` segundos con la misma entrada (las pulsaciones solo en el primer paso). */
function correr(j: JugadorGravedadCero, s: number, e = entrada(), entorno: EntornoGravedadCero = { rayos: vacio }) {
  const eventos: EventoGravedadCero[] = [];
  let empuje = 0;
  for (let i = 0; i < Math.round(s * 60); i++) {
    const r = j.paso(DT, i === 0 ? e : { ...e, saltar: false, botas: false }, entorno);
    eventos.push(...r.eventos);
    empuje += r.empuje * DT;
  }
  return { eventos, empuje };
}

const cerca = (a: Vec3, b: Vec3, tol = 1e-6) => largo([a[0] - b[0], a[1] - b[1], a[2] - b[2]]) < tol;

/** Jugador anclado al suelo (y = 0) en (x, z), mirando con `yaw`. */
function ancladoAlSuelo(cajas = [SUELO], x = 0, z = 0, yaw = 0) {
  const rayos = rayosDeCajas(cajas);
  const j = JugadorGravedadCero.enPosicion([x, MEDIA_ALTURA + 0.5, z], yaw);
  correr(j, 1, entrada({ botas: true }), { rayos });
  expect(j.anclado).toBe(true);
  return { j, rayos };
}

describe('propulsores y estabilización', () => {
  it('sin estabilización la velocidad se conserva', () => {
    const j = JugadorGravedadCero.enPosicion([0, 0, 0]);
    j.estabilizacion = 0;
    j.estado.vel = [1.5, -0.7, 2];
    correr(j, 5);
    expect(cerca(j.estado.vel, [1.5, -0.7, 2])).toBe(true);
    expect(cerca(j.estado.centro, [7.5, -3.5, 10], 1e-6)).toBe(true);
  });

  it('con estabilización se detiene en un tiempo acotado, sin frenazo instantáneo', () => {
    for (const s of [0.3, 0.8, 1]) {
      const j = JugadorGravedadCero.enPosicion([0, 0, 0]);
      j.estabilizacion = s;
      j.estado.vel = [0, 0, -VEL_MAX];
      correr(j, 0.1);
      expect(largo(j.estado.vel)).toBeGreaterThan(VEL_MAX * 0.8); // frena con suavidad
      correr(j, tiempoParada(VEL_MAX, s) - 0.1 + DT);
      expect(largo(j.estado.vel)).toBe(0);
    }
    expect(tiempoParada(VEL_MAX, 0.8)).toBeLessThan(2.5);
  });

  it('los propulsores no superan la velocidad máxima, ni en diagonal', () => {
    const j = JugadorGravedadCero.enPosicion([0, 0, 0]);
    j.estabilizacion = 0;
    let max = 0;
    for (let i = 0; i < 300; i++) {
      j.paso(DT, entrada({ x: 1, y: 1, z: 1 }), { rayos: vacio });
      max = Math.max(max, largo(j.estado.vel));
    }
    expect(max).toBeLessThanOrEqual(VEL_MAX + 1e-9);
    expect(max).toBeCloseTo(VEL_MAX, 5);
  });

  it('un impulso externo puede superar la máxima pero los propulsores no la aumentan más', () => {
    const v = integrarPropulsion([0, 0, -6], [0, 0, -1], 0, DT);
    expect(largo(v)).toBeLessThanOrEqual(6 + 1e-9);
  });

  it('el empuje sigue a la mira (yaw y pitch) y los lados son relativos a ella', () => {
    const j = JugadorGravedadCero.enPosicion([0, 0, 0], Math.PI / 2); // mira a -X
    j.estabilizacion = 0;
    correr(j, 0.5, entrada({ z: 1 }));
    const v = normalizar(j.estado.vel);
    expect(v[0]).toBeCloseTo(-1); expect(v[1]).toBeCloseTo(0);

    // Mirando 45° arriba, adelante empuja en diagonal hacia arriba.
    const k = JugadorGravedadCero.enPosicion([0, 0, 0], 0, Math.PI / 4);
    k.estabilizacion = 0;
    correr(k, 0.5, entrada({ z: 1 }));
    expect(angulo(normalizar(k.estado.vel), mira(k.estado))).toBeLessThan(1e-6);

    // Derecha con yaw 0 es +X; subir es el arriba de la cámara.
    const d = direccionEmpuje(JugadorGravedadCero.enPosicion([0, 0, 0]).estado, { x: 1, y: 0, z: 0 });
    expect(cerca(d, [1, 0, 0])).toBe(true);
    const u = direccionEmpuje(k.estado, { x: 0, y: 1, z: 0 });
    expect(punto(u, mira(k.estado))).toBeCloseTo(0);
    expect(u[1]).toBeGreaterThan(0.5);
  });

  it('al girar la mira en pleno vuelo el empuje cambia de dirección con ella', () => {
    const j = JugadorGravedadCero.enPosicion([0, 0, 0]);
    correr(j, 2, entrada({ z: 1 }));
    // Gira 90° a la izquierda y sigue empujando: la estabilización mata la deriva antigua.
    j.paso(DT, entrada({ yaw: Math.PI / 2 }), { rayos: vacio });
    correr(j, 3, entrada({ z: 1 }));
    const v = normalizar(j.estado.vel);
    expect(v[0]).toBeLessThan(-0.95);
  });

  it('la zona muerta no consume ni empuja', () => {
    const j = JugadorGravedadCero.enPosicion([0, 0, 0]);
    const r = correr(j, 1, entrada({ z: ZONA_MUERTA / 2 }));
    expect(largo(j.estado.vel)).toBe(0);
    expect(r.empuje).toBeLessThan(ZONA_MUERTA);
  });
});

describe('colisión flotando', () => {
  it('rebota amortiguado contra una pared y avisa del choque', () => {
    const pared = caja([-20, -20, -6], [20, 20, -5]);
    const cuerpo = cuerpoDeCajas([pared], [0, 0, 0]);
    const j = JugadorGravedadCero.enPosicion([0, MEDIA_ALTURA, 0]);
    j.estabilizacion = 0;
    j.estado.vel = [0.5, 0, -3];
    const { eventos } = correr(j, 3, entrada(), { rayos: rayosDeCajas([pared]), cuerpo });
    expect(j.estado.vel[2]).toBeCloseTo(3 * REBOTE, 5);
    expect(j.estado.vel[0]).toBeLessThan(0.5); // roce
    expect(j.estado.centro[2]).toBeGreaterThan(-5 + 0.35 - 1e-6);
    expect(eventos.some((e) => e.tipo === 'choque' && Math.abs(e.velocidad - 3) < 1e-6)).toBe(true);
  });
});

describe('botas magnéticas', () => {
  it('anclan solo dentro del alcance', () => {
    const rayos = rayosDeCajas([SUELO]);
    const lejos = JugadorGravedadCero.enPosicion([0, MEDIA_ALTURA + ALCANCE_BOTAS + 1, 0]);
    correr(lejos, 2, entrada({ botas: true }), { rayos });
    expect(lejos.estado.botas).toBe('buscando');
    expect(lejos.estado.centro[1]).toBeCloseTo(MEDIA_ALTURA + ALCANCE_BOTAS + 1);

    const cerca2 = JugadorGravedadCero.enPosicion([0, MEDIA_ALTURA + ALCANCE_BOTAS - 0.5, 0]);
    const { eventos } = correr(cerca2, 2, entrada({ botas: true }), { rayos });
    expect(cerca2.anclado).toBe(true);
    expect(cerca2.estado.centro[1]).toBeCloseTo(MEDIA_ALTURA);
    expect(eventos.map((e) => e.tipo)).toEqual(['botas', 'atraccion', 'anclaje']);
  });

  it('agarran por la mira y la orientación converge a la normal en unos 0,4 s', () => {
    const pared = caja([-20, -20, -6], [20, 20, -5]);
    const rayos = rayosDeCajas([pared]);
    const j = JugadorGravedadCero.enPosicion([0, 0, -3.5]);
    correr(j, 0.2, entrada({ botas: true }), { rayos });
    const a = angulo(j.estado.arriba, [0, 0, 1]);
    expect(a).toBeGreaterThan(0.2); // suave, no instantáneo
    expect(a).toBeLessThan(Math.PI / 2 - 0.2);
    correr(j, 0.25, entrada(), { rayos });
    expect(angulo(j.estado.arriba, [0, 0, 1])).toBeLessThan(1e-6);
    correr(j, 1, entrada(), { rayos });
    expect(j.anclado).toBe(true);
    expect(j.estado.centro[2]).toBeCloseTo(-5 + MEDIA_ALTURA);
    expect(punto(j.estado.frente, j.estado.arriba)).toBeCloseTo(0);
  });

  it('se anda por una pared', () => {
    const pared = caja([-20, -20, -6], [20, 20, -5]);
    const rayos = rayosDeCajas([pared]);
    const j = JugadorGravedadCero.enPosicion([0, 0, -3.5]);
    correr(j, 1.5, entrada({ botas: true }), { rayos });
    expect(j.anclado).toBe(true);
    const y0 = j.estado.centro[1];
    correr(j, 2, entrada({ z: 1 }), { rayos });
    expect(j.estado.centro[1] - y0).toBeGreaterThan(3); // "adelante" es subir por la pared
    expect(j.estado.centro[2]).toBeCloseTo(-5 + MEDIA_ALTURA);
    correr(j, 1, entrada({ x: 1 }), { rayos });
    expect(j.estado.centro[2]).toBeCloseTo(-5 + MEDIA_ALTURA);
  });

  it('se anda por un techo', () => {
    const techo = caja([-20, 4, -20], [20, 5, 20]);
    const rayos = rayosDeCajas([techo]);
    const j = JugadorGravedadCero.enPosicion([0, 2, 0], 0, (80 * Math.PI) / 180);
    correr(j, 1.5, entrada({ botas: true }), { rayos });
    expect(j.anclado).toBe(true);
    expect(angulo(j.estado.arriba, [0, -1, 0])).toBeLessThan(1e-6);
    const p0 = [...j.estado.centro];
    correr(j, 2, entrada({ z: 1, x: 0.5 }), { rayos });
    expect(j.estado.centro[1]).toBeCloseTo(4 - MEDIA_ALTURA);
    expect(Math.hypot(j.estado.centro[0] - p0[0], j.estado.centro[2] - p0[2])).toBeGreaterThan(3);
  });

  it('pasa del suelo a una pared en una arista cóncava y sigue andando hacia arriba', () => {
    const pared = caja([3, -1, -20], [4, 20, 20]);
    const { j, rayos } = ancladoAlSuelo([SUELO, pared], 0, 0, -Math.PI / 2); // mira a +X
    const { eventos } = correr(j, 3, entrada({ z: 1 }), { rayos });
    expect(eventos.some((e) => e.tipo === 'cambio_cara')).toBe(true);
    expect(j.anclado).toBe(true);
    expect(cerca(j.estado.superficie!.normal, [-1, 0, 0])).toBe(true);
    expect(j.estado.centro[0]).toBeCloseTo(3 - MEDIA_ALTURA);
    expect(j.estado.centro[1]).toBeGreaterThan(2);
  });

  it('pasa por una arista convexa a la cara de al lado sin soltarse', () => {
    const plataforma = caja([-20, -10, -20], [0, 0, 20]);
    const { j, rayos } = ancladoAlSuelo([plataforma], -2, 0, -Math.PI / 2);
    correr(j, 3, entrada({ z: 1 }), { rayos });
    expect(j.anclado).toBe(true);
    expect(cerca(j.estado.superficie!.normal, [1, 0, 0])).toBe(true);
    expect(j.estado.centro[0]).toBeCloseTo(MEDIA_ALTURA);
    expect(j.estado.centro[1]).toBeLessThan(-1);
    // La cámara no salta de golpe en la arista: el desfase se recupera solo.
    correr(j, 1, entrada(), { rayos });
    expect(largo(j.estado.desfaseVista)).toBeLessThan(1e-3);
  });

  it('no pasa una arista más aguda que el límite: se queda en el borde', () => {
    // Placa fina (2 cm): al otro lado la normal es opuesta (180°).
    const placa = caja([-20, -0.02, -20], [0, 0, 20]);
    const { j, rayos } = ancladoAlSuelo([placa], -2, 0, -Math.PI / 2);
    correr(j, 3, entrada({ z: 1 }), { rayos });
    expect(ANGULO_MAX_ARISTA).toBeLessThan(Math.PI);
    expect(j.anclado).toBe(true);
    expect(j.estado.centro[1]).toBeCloseTo(MEDIA_ALTURA);
    expect(j.estado.centro[0]).toBeLessThan(0.1);
  });

  it('el salto despega según la normal y apaga las botas', () => {
    const { j, rayos } = ancladoAlSuelo();
    const { eventos } = correr(j, 0.5, entrada({ saltar: true }), { rayos });
    expect(j.estado.botas).toBe('apagadas');
    expect(eventos[0].tipo).toBe('despegue');
    expect(j.estado.centro[1]).toBeGreaterThan(MEDIA_ALTURA + 1);
    expect(j.estado.vel[1]).toBeGreaterThan(0);
    expect(j.estado.vel[1]).toBeLessThanOrEqual(VEL_DESPEGUE);
  });

  it('apagar las botas anclado suelta con un empujón suave', () => {
    const { j, rayos } = ancladoAlSuelo();
    correr(j, 0.5, entrada({ botas: true }), { rayos });
    expect(j.estado.botas).toBe('apagadas');
    expect(j.estado.centro[1]).toBeGreaterThan(MEDIA_ALTURA);
  });

  it('mantiene la cápsula de la física en el centro mientras está anclado', () => {
    const cuerpo = cuerpoDeCajas([SUELO], [0, 0.5, 0]);
    const rayos = rayosDeCajas([SUELO]);
    const j = JugadorGravedadCero.enPosicion([0, MEDIA_ALTURA + 0.5, 0]);
    correr(j, 1, entrada({ botas: true }), { rayos, cuerpo });
    correr(j, 1, entrada({ z: 1 }), { rayos, cuerpo });
    expect(cerca(cuerpo.pos(), [j.estado.centro[0], j.estado.centro[1] - MEDIA_ALTURA, j.estado.centro[2]])).toBe(true);
  });
});

describe('retroceso', () => {
  it('empuja hacia atrás de la mira flotando', () => {
    const j = JugadorGravedadCero.enPosicion([0, 0, 0], 0, 0.3);
    expect(j.disparar(ARMAS.escopeta.empuje)).toBe(true);
    const m = mira(j.estado);
    expect(cerca(j.estado.vel, [-m[0] * 6, -m[1] * 6, -m[2] * 6])).toBe(true);
    const z0 = j.estado.centro[2];
    correr(j, 0.5);
    expect(j.estado.centro[2]).toBeGreaterThan(z0 + 1);
  });

  it('anclado no mueve', () => {
    const { j, rayos } = ancladoAlSuelo();
    const p0 = [...j.estado.centro] as Vec3;
    expect(j.disparar(ARMAS.escopeta.empuje)).toBe(false);
    correr(j, 0.5, entrada(), { rayos });
    expect(cerca(j.estado.centro, p0)).toBe(true);
    expect(largo(j.estado.vel)).toBe(0);
  });
});

describe('oxígeno', () => {
  const agotar = (empuje: number) => {
    const o = new Oxigeno();
    let t = 0;
    while (o.reserva > 0) { o.paso(DT, { empuje, presurizado: false }); t += DT; }
    return t;
  };

  it('se agota antes con propulsores', () => {
    const quieto = agotar(0), propulsando = agotar(1);
    expect(quieto).toBeCloseTo(OXIGENO_MAX / CONSUMO_BASE, 0);
    expect(propulsando).toBeLessThan(quieto * 0.5);
  });

  it('avisa en cada umbral una sola vez y hace daño por asfixia al agotarse', () => {
    const o = new Oxigeno(10);
    const eventos: string[] = [];
    let dano = 0;
    for (let i = 0; i < 60 * 12; i++) {
      const r = o.paso(DT, { empuje: 0, presurizado: false });
      eventos.push(...r.eventos.map((e) => e.tipo === 'oxigeno_aviso' ? `aviso${e.umbral}` : e.tipo));
      dano += r.dano;
    }
    expect(eventos).toEqual(['aviso0.5', 'aviso0.25', 'aviso0.1', 'oxigeno_agotado']);
    expect(o.nivel).toBe('agotado');
    expect(dano).toBeCloseTo(24, 0); // 2 s sin oxígeno a 12/s
  });

  it('se recarga dentro de una zona presurizada y rearma los avisos', () => {
    const o = new Oxigeno(10);
    for (let i = 0; i < 60 * 9.5; i++) o.paso(DT, { empuje: 0, presurizado: false });
    expect(o.nivel).toBe('critico');
    const eventos: string[] = [];
    for (let i = 0; i < 60; i++) eventos.push(...o.paso(DT, { empuje: 1, presurizado: true }).eventos.map((e) => e.tipo));
    expect(o.reserva).toBe(10);
    expect(eventos).toEqual(['oxigeno_lleno']);
    const r = [];
    for (let i = 0; i < 60 * 6; i++) r.push(...o.paso(DT, { empuje: 0, presurizado: false }).eventos);
    expect(r.length).toBe(1); // vuelve a avisar al 50 %
  });
});

describe('transición interior ↔ gravedad cero', () => {
  it('ida y vuelta desde el interior conserva posición, mira y velocidad', () => {
    const s: EstadoInterior = { pos: [1, 0.2, -3], yaw: 2.4, pitch: -0.3, vel: [1, 2.5, -0.5] };
    const e = deInterior(s);
    expect(e.centro[1]).toBeCloseTo(0.2 + MEDIA_ALTURA);
    const v = aInterior(e);
    expect(cerca(v.pos, s.pos)).toBe(true);
    expect(v.yaw).toBeCloseTo(s.yaw, 10);
    expect(v.pitch).toBeCloseTo(s.pitch, 10);
    expect(cerca(v.vel, s.vel)).toBe(true);
  });

  it('ida y vuelta desde gravedad cero conserva el estado flotante', () => {
    const j = JugadorGravedadCero.enPosicion([2, 3, 4], -1, 0.4);
    correr(j, 1, entrada({ z: 1, x: -0.5, yaw: 0.3 }));
    const e = j.estado;
    const vuelta = deInterior(aInterior(e), e.estabilizacion);
    expect(cerca(vuelta.centro, e.centro)).toBe(true);
    expect(cerca(vuelta.vel, e.vel)).toBe(true);
    expect(cerca(vuelta.frente, e.frente)).toBe(true);
    expect(vuelta.pitch).toBeCloseTo(e.pitch, 10);
  });

  it('al volver dentro desde una pared conserva la dirección de la mira', () => {
    const pared = caja([-20, -20, -6], [20, 20, -5]);
    const j = JugadorGravedadCero.enPosicion([0, 0, -3.5]);
    correr(j, 1.5, entrada({ botas: true }), { rayos: rayosDeCajas([pared]) });
    j.estado.pitch = -0.5;
    const m = mira(j.estado);
    const s = aInterior(j.estado);
    const e2 = deInterior(s);
    expect(angulo(mira(e2), m)).toBeLessThan(1e-6);
  });
});
