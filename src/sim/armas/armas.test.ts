import { describe, expect, it } from 'vitest';
import type { CajaColision, Vec3 } from '../../nivel/tipos';
import { Azar } from '../azar';
import { ARMAS, type DatosArma } from '../datos/armas';
import { ColaEventos, type Objetivo } from '../tipos';
import { Arma, factorCaida, type EntradaArma } from './arma';
import { Arsenal } from './arsenal';
import type { EventoArma } from './eventos';
import { evaluarPunteria } from './punteria';
import { MundoRayos } from './rayos';

const DT = 1 / 60;

class Dron implements Objetivo {
  vida = 1e9;
  recibido: number[] = [];
  constructor(public id: number, public centro: Vec3, public radio = 0.5, public vivo = true) {}
  recibirDano(c: number): void {
    this.recibido.push(c);
    this.vida -= c;
  }
}

function montar(datos: DatosArma, cajas: CajaColision[] = [], objetivos: Objetivo[] = [], semilla = 1) {
  const eventos = new ColaEventos<EventoArma>();
  const mundo = new MundoRayos(cajas);
  const arma = new Arma(datos, { eventos, mundo, objetivos: () => objetivos, azar: new Azar(semilla) });
  return { eventos, mundo, arma };
}

const entrada = (o: Partial<EntradaArma> = {}): EntradaArma => ({
  gatillo: false,
  recargar: false,
  origen: [0, 1.65, 0],
  direccion: [0, 0, -1],
  moviendose: false,
  ...o,
});

function correr(arma: Arma, frames: number, e: EntradaArma): void {
  for (let i = 0; i < frames; i++) arma.paso(DT, e);
}
const cuenta = (ev: EventoArma[], tipo: string) => ev.filter((x) => x.tipo === tipo).length;
const grande = (id: 'pistola' | 'fusil' | 'escopeta'): DatosArma => ({ ...ARMAS[id], cargador: 100000, reserva: 0 });

describe('rayos', () => {
  it('da en la pared antes que en un objetivo tapado', () => {
    const pared: CajaColision = { min: [-2, 0, -6], max: [2, 4, -5] };
    const dron = new Dron(1, [0, 1.65, -10]);
    const m = new MundoRayos([pared]);
    const imp = m.lanzar([0, 1.65, 0], [0, 0, -1], 50, [dron])!;
    expect(imp.objetivo).toBeNull();
    expect(imp.dist).toBeCloseTo(5);
    expect(imp.normal).toEqual([0, 0, 1]);
  });
  it('da en el objetivo si está delante de la pared', () => {
    const m = new MundoRayos([{ min: [-2, 0, -12], max: [2, 4, -11] }]);
    const dron = new Dron(1, [0, 1.65, -10]);
    const imp = m.lanzar([0, 1.65, 0], [0, 0, -1], 50, [dron])!;
    expect(imp.objetivo).toBe(dron);
    expect(imp.dist).toBeCloseTo(9.5);
  });
  it('ignora objetivos muertos y respeta el alcance', () => {
    const m = new MundoRayos([]);
    expect(m.lanzar([0, 0, 0], [0, 0, -1], 50, [new Dron(1, [0, 0, -5], 0.5, false)])).toBeNull();
    expect(m.lanzar([0, 0, 0], [0, 0, -1], 3, [new Dron(1, [0, 0, -5])])).toBeNull();
  });
  it('rayo paralelo a una cara no falla', () => {
    const m = new MundoRayos([{ min: [1, 0, -6], max: [2, 4, -5] }]);
    expect(m.lanzarNivel([0, 1, 0], [0, 0, -1], 20)).toBeNull();
  });
});

describe('cadencia', () => {
  it('fusil: número exacto de disparos en N segundos con paso fijo', () => {
    const { arma, eventos } = montar(grande('fusil'));
    correr(arma, 600, entrada({ gatillo: true }));
    expect(cuenta(eventos.vaciar(), 'disparo')).toBe(100); // 10/s durante 10 s
  });
  it('cadencia no entera (1,2/s) no pierde ni duplica disparos', () => {
    const { arma, eventos } = montar({ ...grande('fusil'), cadencia: 1.2 });
    correr(arma, 60 * 25, entrada({ gatillo: true }));
    expect(cuenta(eventos.vaciar(), 'disparo')).toBe(30);
  });
  it('semiautomática: un disparo por pulsación', () => {
    const { arma, eventos } = montar(grande('pistola'));
    correr(arma, 120, entrada({ gatillo: true }));
    expect(cuenta(eventos.vaciar(), 'disparo')).toBe(1);
    for (let i = 0; i < 3; i++) {
      correr(arma, 30, entrada());
      correr(arma, 1, entrada({ gatillo: true }));
    }
    correr(arma, 30, entrada());
    expect(cuenta(eventos.vaciar(), 'disparo')).toBe(3);
  });
  it('semiautomática: una pulsación algo anticipada no se pierde', () => {
    const { arma, eventos } = montar(grande('pistola'));
    correr(arma, 1, entrada({ gatillo: true }));
    correr(arma, 5, entrada());
    correr(arma, 1, entrada({ gatillo: true })); // 6 fotogramas después, aún en espera
    correr(arma, 20, entrada());
    expect(cuenta(eventos.vaciar(), 'disparo')).toBe(2);
  });
});

describe('cargador, reserva y recarga', () => {
  it('gasta el cargador y recarga sola al vaciarse', () => {
    const { arma, eventos } = montar(ARMAS.fusil);
    correr(arma, (ARMAS.fusil.cargador / ARMAS.fusil.cadencia) * 60 + 1, entrada({ gatillo: true }));
    const ev = eventos.vaciar();
    expect(cuenta(ev, 'recarga_inicio')).toBe(1);
    expect(arma.cargador).toBeLessThan(ARMAS.fusil.cargador);
    expect(ev.filter((x) => x.tipo === 'disparo').length).toBeGreaterThanOrEqual(ARMAS.fusil.cargador);
  });
  it('recarga manual reparte reserva y emite eventos', () => {
    const { arma, eventos } = montar(ARMAS.fusil);
    correr(arma, 12, entrada({ gatillo: true })); // 2 disparos
    correr(arma, 1, entrada());
    expect(arma.cargador).toBe(ARMAS.fusil.cargador - 2);
    correr(arma, 1, entrada({ recargar: true }));
    expect(arma.estado).toBe('recargando');
    correr(arma, Math.ceil(ARMAS.fusil.tiempoRecarga * 60) + 2, entrada());
    expect(arma.cargador).toBe(ARMAS.fusil.cargador);
    expect(arma.reserva).toBe(ARMAS.fusil.reserva - 2);
    expect(arma.estado).toBe('lista');
    const ev = eventos.vaciar();
    expect(cuenta(ev, 'recarga_inicio')).toBe(1);
    expect(cuenta(ev, 'recarga_fin')).toBe(1);
  });
  it('la pistola tiene reserva infinita', () => {
    const { arma } = montar(ARMAS.pistola);
    expect(arma.reserva).toBe(Infinity);
    for (let i = 0; i < 12; i++) {
      correr(arma, 1, entrada({ gatillo: true }));
      correr(arma, 20, entrada());
    }
    correr(arma, 200, entrada());
    expect(arma.cargador).toBe(12);
    expect(arma.reserva).toBe(Infinity);
  });
  it('sin balas ni reserva avisa una vez por pulsación', () => {
    const { arma, eventos } = montar({ ...ARMAS.fusil, cargador: 2, reserva: 0 });
    correr(arma, 120, entrada({ gatillo: true }));
    expect(cuenta(eventos.vaciar(), 'sin_municion')).toBe(1);
    expect(arma.cargador).toBe(0);
  });
  it('cambiar de arma cancela la recarga', () => {
    const { eventos, mundo } = montar(ARMAS.fusil);
    const ars = new Arsenal(eventos, mundo, () => [], new Azar(1));
    ars.cambiar('fusil');
    const fusil = ars.actual;
    correr(fusil, 60, entrada());
    fusil.paso(DT, entrada({ gatillo: true }));
    fusil.paso(DT, entrada({ recargar: true }));
    expect(fusil.estado).toBe('recargando');
    ars.cambiar('escopeta');
    expect(fusil.estado).not.toBe('recargando');
    ars.cambiar('fusil');
    for (let i = 0; i < 300; i++) ars.paso(DT, entrada());
    expect(fusil.cargador).toBe(ARMAS.fusil.cargador - 1); // la recarga cancelada no se completó
  });
});

describe('arsenal', () => {
  it('cambio con su tiempo: no dispara mientras saca el arma', () => {
    const { eventos, mundo } = montar(ARMAS.fusil);
    const ars = new Arsenal(eventos, mundo, () => [], new Azar(1));
    eventos.vaciar();
    ars.cambiar('fusil');
    expect(ars.actual.estado).toBe('cambiando');
    // Gatillo soltado y vuelto a pulsar: dispara solo tras tiempoCambio.
    ars.paso(DT, entrada());
    let frames = 0;
    while (cuenta(eventos.vaciar(), 'disparo') === 0 && frames < 200) {
      ars.paso(DT, entrada({ gatillo: frames % 2 === 0 }));
      frames++;
    }
    expect(frames * DT).toBeGreaterThanOrEqual(ARMAS.fusil.tiempoCambio - 2 * DT);
  });
  it('recoger munición respeta el máximo', () => {
    const { eventos, mundo } = montar(ARMAS.fusil);
    const ars = new Arsenal(eventos, mundo, () => [], new Azar(1));
    const { reserva, reservaMax } = ARMAS.fusil;
    expect(ars.recogerMunicion('fusil', 50)).toBe(50);
    expect(ars.recogerMunicion('fusil', reservaMax)).toBe(reservaMax - reserva - 50);
    expect(ars.arma('fusil')!.reserva).toBe(reservaMax);
    expect(ars.recogerMunicion('pistola', 10)).toBe(0);
  });
  it('emite cambio_arma y siguiente rota', () => {
    const { eventos, mundo } = montar(ARMAS.fusil);
    const ars = new Arsenal(eventos, mundo, () => [], new Azar(1));
    eventos.vaciar();
    ars.siguiente();
    const ev = eventos.vaciar();
    expect(ev).toHaveLength(1);
    expect(ev[0]).toMatchObject({ tipo: 'cambio_arma', de: 'pistola', a: 'fusil' });
  });
});

describe('dispersión y daño', () => {
  it('es determinista con la misma semilla y distinta con otra', () => {
    const run = (s: number) => {
      const { arma, eventos } = montar(grande('escopeta'), [{ min: [-50, -50, -11], max: [50, 50, -10] }], [], s);
      correr(arma, 1, entrada({ gatillo: true }));
      return JSON.stringify(eventos.vaciar());
    };
    expect(run(7)).toBe(run(7));
    expect(run(7)).not.toBe(run(8));
  });
  it('perdigones de la escopeta dentro de su cono', () => {
    const d = grande('escopeta');
    const pared: CajaColision = { min: [-50, -50, -11], max: [50, 50, -10] };
    const { arma, eventos } = montar(d, [pared]);
    correr(arma, 1, entrada({ gatillo: true }));
    const imp = eventos.vaciar().filter((e) => e.tipo === 'impacto');
    expect(imp).toHaveLength(d.perdigones);
    const lim = Math.tan(d.dispersion.quieto + d.dispersion.sostenida / d.dispersion.disparosParaMaximo * 0) + 1e-9;
    let fuera = 0;
    for (const e of imp) {
      if (e.tipo !== 'impacto') continue;
      const r = Math.hypot(e.punto[0], e.punto[1] - 1.65) / 10;
      if (r > lim) fuera++;
    }
    expect(fuera).toBe(0);
    const xs = imp.map((e) => (e.tipo === 'impacto' ? e.punto[0] : 0));
    expect(Math.max(...xs) - Math.min(...xs)).toBeGreaterThan(0); // se reparten
  });
  it('la dispersión crece al sostener el fuego y se recupera', () => {
    const { arma } = montar(grande('fusil'));
    const inicial = arma.dispersionActual(false);
    correr(arma, 60, entrada({ gatillo: true }));
    const alta = arma.dispersionActual(false);
    expect(alta).toBeGreaterThan(inicial);
    expect(alta).toBeLessThanOrEqual(inicial + ARMAS.fusil.dispersion.sostenida + 1e-12);
    correr(arma, 60, entrada());
    expect(arma.dispersionActual(false)).toBeCloseTo(inicial, 9);
    expect(arma.dispersionActual(true)).toBeGreaterThan(inicial);
  });
  it('el daño cae con la distancia', () => {
    const d = ARMAS.fusil;
    expect(factorCaida(d, 5)).toBe(1);
    expect(factorCaida(d, d.caida.fin + 10)).toBe(d.caida.minimo);
    const medio = factorCaida(d, (d.caida.inicio + d.caida.fin) / 2);
    expect(medio).toBeGreaterThan(d.caida.minimo);
    expect(medio).toBeLessThan(1);
    const cerca = new Dron(1, [0, 1.65, -5]);
    const lejos = new Dron(2, [0, 1.65, -80], 2);
    for (const t of [cerca, lejos]) {
      const { arma } = montar({ ...grande('fusil'), dispersion: { ...d.dispersion, quieto: 0, sostenida: 0 } }, [], [t]);
      correr(arma, 1, entrada({ gatillo: true }));
    }
    expect(cerca.recibido[0]).toBe(d.dano);
    expect(lejos.recibido[0]).toBeLessThan(d.dano);
    expect(lejos.recibido[0]).toBeCloseTo(d.dano * factorCaida(d, 78), 5);
  });
  it('disparo emite evento con empuje opuesto a la mira e impacto en objetivo', () => {
    const dron = new Dron(1, [0, 1.65, -4]);
    const { arma, eventos } = montar(grande('escopeta'), [], [dron]);
    correr(arma, 1, entrada({ gatillo: true }));
    const ev = eventos.vaciar();
    const disp = ev.find((e) => e.tipo === 'disparo')!;
    expect(disp.tipo === 'disparo' && disp.empuje[2]).toBeGreaterThan(0);
    expect(ev.some((e) => e.tipo === 'impacto' && e.objetivo && e.dano > 0)).toBe(true);
    expect(dron.recibido.length).toBeGreaterThan(0);
  });
});

describe('ayuda de puntería', () => {
  const o: Vec3 = [0, 1.65, 0];
  it('dispara solo con objetivo en el cono y línea de visión', () => {
    const m = new MundoRayos([]);
    const r = evaluarPunteria(o, [0, 0, -1], [new Dron(1, [0, 1.65, -10])], m);
    expect(r.disparoAutomatico).toBe(true);
    expect(r.friccion).toBeLessThan(0.5);
    expect(r.objetivo?.id).toBe(1);
  });
  it('no dispara si hay una pared en medio', () => {
    const m = new MundoRayos([{ min: [-3, 0, -6], max: [3, 4, -5] }]);
    const r = evaluarPunteria(o, [0, 0, -1], [new Dron(1, [0, 1.65, -10])], m);
    expect(r.disparoAutomatico).toBe(false);
    expect(r.objetivo).toBeNull();
    expect(r.friccion).toBe(1);
  });
  it('fuera del cono, muertos o detrás no ayudan', () => {
    const m = new MundoRayos([]);
    expect(evaluarPunteria(o, [0, 0, -1], [new Dron(1, [5, 1.65, -10])], m).friccion).toBe(1);
    expect(evaluarPunteria(o, [0, 0, -1], [new Dron(1, [0, 1.65, -10], 0.5, false)], m).objetivo).toBeNull();
    expect(evaluarPunteria(o, [0, 0, -1], [new Dron(1, [0, 1.65, 10])], m).objetivo).toBeNull();
  });
  it('cerca del borde frena menos que en el centro, pero sin disparo automático', () => {
    const m = new MundoRayos([]);
    const dist = 10;
    const cerca = new Dron(1, [Math.tan(0.07) * dist, 1.65, -dist], 0.3);
    const r = evaluarPunteria(o, [0, 0, -1], [cerca], m);
    expect(r.disparoAutomatico).toBe(false);
    expect(r.friccion).toBeLessThan(1);
    expect(r.friccion).toBeGreaterThan(0.4);
  });
});
