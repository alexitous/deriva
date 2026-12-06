import { describe, expect, it } from 'vitest';
import type { Vec3 } from '../../nivel/tipos';
import { Arma } from '../armas/arma';
import { MundoRayos } from '../armas/rayos';
import { Azar } from '../azar';
import { ARMAS } from '../datos/armas';
import {
  ARTICULOS, CATALOGO, GRANADA, RECOGIDAS, TORRETA, type ArticuloId,
} from '../datos/economia';
import { OLEADAS } from '../datos/oleadas';
import { Marcador } from '../oleadas/marcador';
import { AlmacenMemoria, simularPartida } from '../oleadas/simular';
import { ColaEventos, type Objetivo } from '../tipos';
import type { EventoEconomia } from './eventos';
import { Granada, danoGranada } from './granada';
import { aplicarAArma, datosEfectivos, mejorasParaArma, nivelesIniciales } from './mejoras';
import { Recogidas, type EstadoEscasez } from './recogidas';
import { Tienda } from './tienda';
import { Torreta, Torretas } from './torreta';

class Dron implements Objetivo {
  vida = 100;
  recibido: number[] = [];
  constructor(readonly id: number, public centro: Vec3, readonly radio = 0.3) {}
  get vivo() { return this.vida > 0; }
  recibirDano(c: number) { this.vida -= c; this.recibido.push(c); }
}

const AQUI: Vec3 = [0, 0, 0];
const tipos = (c: ColaEventos<EventoEconomia>) => c.vaciar().map((e) => e.tipo);

function tiendaCon(creditos: number) {
  const m = new Marcador(new AlmacenMemoria());
  m.creditos = creditos;
  const cola = new ColaEventos<EventoEconomia>();
  const t = new Tienda(m, [[0, 0, 0], [20, 0, 0]], cola);
  return { m, t, cola };
}

describe('tabla de economía', () => {
  it('tiene todos los artículos pedidos y precios crecientes por nivel', () => {
    for (const id of ['municion', 'botiquin', 'oxigeno', 'fusil', 'escopeta', 'torreta'] as const) expect(ARTICULOS[id]).toBeDefined();
    for (const m of ['dano', 'cargador', 'cadencia']) {
      const p = [1, 2, 3].map((n) => ARTICULOS[`${m}_${n}` as ArticuloId].precio);
      expect(p[0]).toBeLessThan(p[1]);
      expect(p[1]).toBeLessThan(p[2]);
    }
  });
});

describe('tienda', () => {
  it('rechaza por falta de créditos sin gastar nada', () => {
    const { m, t, cola } = tiendaCon(10);
    expect(t.puedeComprar('municion', { pos: AQUI })).toEqual({ ok: false, motivo: 'sin_uso' });
    expect(t.puedeComprar('botiquin', { pos: AQUI })).toEqual({ ok: false, motivo: 'sin_creditos' });
    const r = t.comprar('botiquin', { pos: AQUI });
    expect(r).toEqual({ ok: false, motivo: 'sin_creditos' });
    expect(m.creditos).toBe(10);
    expect(tipos(cola)).toEqual(['compra_rechazada']);
  });

  it('solo se compra a menos de 2 m de una terminal', () => {
    const { t } = tiendaCon(1000);
    expect(t.puedeComprar('botiquin', { pos: [1.9, 0, 0] }).ok).toBe(true);
    expect(t.puedeComprar('botiquin', { pos: [2.1, 0, 0] })).toEqual({ ok: false, motivo: 'lejos' });
    expect(t.puedeComprar('botiquin', { pos: [19, 0, 1] }).ok).toBe(true); // otra terminal
  });

  it('compra una mejora, gasta, avisa y devuelve el efecto; los niveles van en orden', () => {
    const { m, t, cola } = tiendaCon(3000);
    const ctx = { pos: AQUI };
    expect(t.puedeComprar('dano_2', ctx)).toEqual({ ok: false, motivo: 'requiere_anterior' });
    const r = t.comprar('dano_1', ctx);
    expect(r.ok).toBe(true);
    if (r.ok) expect(r.efecto).toMatchObject({ tipo: 'mejora', mejora: 'dano', nivel: 1 });
    expect(m.creditos).toBe(3000 - ARTICULOS.dano_1.precio);
    expect(t.niveles.dano).toBe(1);
    expect(tipos(cola)).toEqual(['compra']);
    expect(t.puedeComprar('dano_1', ctx)).toEqual({ ok: false, motivo: 'ya_comprado' });
    t.comprar('dano_2', ctx);
    t.comprar('dano_3', ctx);
    expect(t.niveles.dano).toBe(3);
    expect(t.puedeComprar('dano_3', ctx)).toEqual({ ok: false, motivo: 'nivel_maximo' });
    expect(t.catalogo(ctx).some((l) => l.articulo.mejora === 'dano')).toBe(false); // nivel máximo: sale del catálogo
  });

  it('armas: empieza con pistola; comprar fusil una sola vez', () => {
    const { t } = tiendaCon(1000);
    const ctx = { pos: AQUI };
    expect([...t.armas]).toEqual(['pistola']);
    const r = t.comprar('fusil', ctx);
    expect(r.ok && r.efecto).toEqual({ tipo: 'arma', arma: 'fusil' });
    expect(t.puedeComprar('fusil', ctx)).toEqual({ ok: false, motivo: 'ya_comprado' });
    expect(t.catalogo(ctx).map((l) => l.articulo.id)).not.toContain('fusil');
  });

  it('la munición solo cubre armas que se llevan y tengan reserva finita', () => {
    const { t } = tiendaCon(1000);
    const ctx = { pos: AQUI };
    t.comprar('escopeta', ctx);
    const r = t.comprar('municion', ctx);
    expect(r.ok && r.efecto).toEqual({ tipo: 'municion', porArma: { escopeta: 12 } });
  });

  it('botiquín no se vende con la vida llena; oxígeno una vez; torretas con tope', () => {
    const { t } = tiendaCon(5000);
    expect(t.puedeComprar('botiquin', { pos: AQUI, vida: 100, vidaMax: 100 })).toEqual({ ok: false, motivo: 'lleno' });
    expect(t.comprar('botiquin', { pos: AQUI, vida: 40, vidaMax: 100 }).ok).toBe(true);
    expect(t.comprar('oxigeno', { pos: AQUI }).ok).toBe(true);
    expect(t.puedeComprar('oxigeno', { pos: AQUI })).toEqual({ ok: false, motivo: 'ya_comprado' });
    for (let i = 0; i < 3; i++) expect(t.comprar('torreta', { pos: AQUI }).ok).toBe(true);
    expect(t.puedeComprar('torreta', { pos: AQUI })).toEqual({ ok: false, motivo: 'maximo' });
    expect(t.torretasPendientes).toBe(3);
    expect(t.usarTorreta()).toBe(true);
    expect(t.torretasPendientes).toBe(2);
  });

  it('el catálogo marca el motivo de cada línea', () => {
    const { t } = tiendaCon(100);
    const lineas = t.catalogo({ pos: AQUI });
    expect(lineas.find((l) => l.articulo.id === 'botiquin')!.motivo).toBeNull();
    expect(lineas.find((l) => l.articulo.id === 'fusil')!.motivo).toBe('sin_creditos');
    const lejos = t.catalogo({ pos: [9, 0, 9] });
    expect(lejos.find((l) => l.articulo.id === 'botiquin')!.motivo).toBe('lejos');
    expect(lejos.find((l) => l.articulo.id === 'fusil')!.motivo).toBe('lejos');
  });
});

describe('mejoras de arma', () => {
  it('multiplican sin mutar la tabla original', () => {
    const copia = JSON.stringify(ARMAS);
    const n = { dano: 3, cargador: 2, cadencia: 1 };
    const e = datosEfectivos(ARMAS.fusil, n);
    expect(e.dano).toBeCloseTo(14 * 1.5);
    expect(e.cadencia).toBeCloseTo(10 * 1.1);
    expect(e.cargador).toBe(Math.round(ARMAS.fusil.cargador * 1.5));
    expect(e).not.toBe(ARMAS.fusil);
    expect(JSON.stringify(ARMAS)).toBe(copia);
    expect(datosEfectivos(ARMAS.pistola, nivelesIniciales())).toEqual(ARMAS.pistola);
  });

  it('se aplican a un Arma viva y cambian su daño y su capacidad', () => {
    const arma = new Arma(ARMAS.pistola, {
      eventos: new ColaEventos(), mundo: new MundoRayos([]), objetivos: () => [], azar: new Azar(1),
    });
    aplicarAArma(arma, { dano: 2, cargador: 3, cadencia: 3 });
    expect(arma.mejoras).toEqual(mejorasParaArma(ARMAS.pistola, { dano: 2, cargador: 3, cadencia: 3 }));
    expect(arma.capacidad).toBe(24);
    expect(arma.mejoras.dano).toBeCloseTo(1.3);
  });

  it('el nivel se limita a 0-3', () => {
    expect(datosEfectivos(ARMAS.pistola, { dano: 9, cargador: -2, cadencia: 0 }).dano).toBeCloseTo(24 * 1.5);
    expect(datosEfectivos(ARMAS.pistola, { dano: 9, cargador: -2, cadencia: 0 }).cargador).toBe(12);
  });
});

describe('recogidas', () => {
  const sano: EstadoEscasez = { vida: 100, vidaMax: 100, armas: [{ id: 'fusil', reserva: 150, reservaMax: 180 }] };
  const escaso: EstadoEscasez = { vida: 100, vidaMax: 100, armas: [{ id: 'fusil', reserva: 10, reservaMax: 180 }] };

  function tasa(e: EstadoEscasez, n = 4000) {
    const r = new Recogidas(new Azar(42));
    let c = 0;
    for (let i = 0; i < n; i++) if (r.alMorirDron(AQUI, e)) c++;
    return c / n;
  }

  it('suelta más cuando el jugador va escaso', () => {
    const a = tasa(sano), b = tasa(escaso);
    expect(a).toBeGreaterThan(0.08);
    expect(a).toBeLessThan(0.17);
    expect(b).toBeGreaterThan(a * 2);
  });

  it('es determinista con la misma semilla', () => {
    const seq = (s: number) => {
      const r = new Recogidas(new Azar(s));
      return Array.from({ length: 50 }, () => r.alMorirDron(AQUI, escaso)?.clase ?? '-').join('');
    };
    expect(seq(5)).toBe(seq(5));
  });

  it('la munición va al arma más escasa y la vida se favorece si falta vida', () => {
    const r = new Recogidas(new Azar(1));
    const m = r.crear('municion', AQUI, 'fusil', 45);
    expect(m.arma).toBe('fusil');
    const herido: EstadoEscasez = { vida: 10, vidaMax: 100, armas: [] };
    const r2 = new Recogidas(new Azar(3));
    const clases = new Set<string>();
    for (let i = 0; i < 400; i++) { const x = r2.alMorirDron(AQUI, herido); if (x) clases.add(x.clase); }
    expect([...clases]).toEqual(['vida']);
  });

  it('se recoge al pasar cerca y no si el arma no admite más', () => {
    const cola = new ColaEventos<EventoEconomia>();
    const r = new Recogidas(new Azar(1), cola);
    r.crear('vida', [5, 0, 0], null, 25);
    expect(tipos(cola)).toEqual(['recogida_aparece']);
    expect(r.paso(0.1, [0, 0, 0], true, () => 25)).toHaveLength(0);
    expect(r.paso(0.1, [4.5, 0, 0], true, () => 0)).toHaveLength(0); // lleno: se queda
    expect(r.activas).toHaveLength(1);
    expect(r.paso(0.1, [4.5, 0, 0], false, () => 25)).toHaveLength(0); // muerto: no recoge
    const t = r.paso(0.1, [4.5, 0, 0], true, () => 20);
    expect(t).toHaveLength(1);
    expect(r.activas).toHaveLength(0);
    const ev = cola.vaciar();
    expect(ev.at(-1)).toMatchObject({ tipo: 'recogida_tomada', cantidad: 20 });
  });

  it('caduca a los 30 s', () => {
    const cola = new ColaEventos<EventoEconomia>();
    const r = new Recogidas(new Azar(1), cola);
    r.crear('municion', [9, 0, 9], 'fusil', 10);
    cola.vaciar();
    for (let i = 0; i < 29 * 60; i++) r.paso(1 / 60, AQUI, true, () => 1);
    expect(r.activas).toHaveLength(1);
    for (let i = 0; i < 2 * 60; i++) r.paso(1 / 60, AQUI, true, () => 1);
    expect(r.activas).toHaveLength(0);
    expect(tipos(cola)).toEqual(['recogida_caduca']);
  });

  it('el fondo es fijo: al llenarse reutiliza la más antigua', () => {
    const r = new Recogidas(new Azar(1));
    for (let i = 0; i < RECOGIDAS.fondo; i++) {
      r.crear('vida', [10 + i, 0, 0], null, 1);
      r.paso(0.5, AQUI, true, () => 0);
    }
    expect(r.activas).toHaveLength(RECOGIDAS.fondo);
    const nueva = r.crear('vida', [99, 0, 0], null, 1);
    expect(r.activas).toHaveLength(RECOGIDAS.fondo);
    expect(r.activas.some((x) => x.id === nueva.id)).toBe(true);
    expect(r.activas.some((x) => x.pos[0] === 10)).toBe(false); // se fue la más antigua
  });
});

describe('torreta', () => {
  const pared = (x: number) => new MundoRayos([{ min: [x, 0, -5], max: [x + 0.5, 5, 5] }]);
  const libre = new MundoRayos([]);

  it('dispara al dron vivo más cercano con visión y alcance', () => {
    const cola = new ColaEventos<EventoEconomia>();
    const t = new Torreta(1, [0, 0, 0], libre, cola);
    const lejos = new Dron(1, [0, 0.6, TORRETA.alcance + 5]);
    const medio = new Dron(2, [0, 0.6, 10]);
    const cerca = new Dron(3, [0, 0.6, 4]);
    const muerto = new Dron(4, [0, 0.6, 2]); muerto.vida = 0;
    t.paso(0.01, [lejos, medio, cerca, muerto]);
    expect(cerca.recibido).toEqual([TORRETA.dano]);
    expect(medio.recibido).toEqual([]);
    expect(lejos.recibido).toEqual([]);
    expect(muerto.recibido).toEqual([]);
    expect(tipos(cola)).toEqual(['torreta_disparo']);
  });

  it('no dispara a través de paredes y elige otro objetivo visible', () => {
    const t = new Torreta(1, [0, 0, 0], pared(2));
    const tapado = new Dron(1, [5, 0.6, 0]);
    const visible = new Dron(2, [0, 0.6, 12]);
    t.paso(0.01, [tapado, visible]);
    expect(tapado.recibido).toEqual([]);
    expect(visible.recibido).toHaveLength(1);
  });

  it('respeta la cadencia', () => {
    const t = new Torreta(1, [0, 0, 0], libre);
    const d = new Dron(1, [0, 0.6, 5]); d.vida = 1e6;
    for (let i = 0; i < 60; i++) t.paso(1 / 60, [d]);
    expect(d.recibido.length).toBeGreaterThanOrEqual(TORRETA.cadencia - 1);
    expect(d.recibido.length).toBeLessThanOrEqual(TORRETA.cadencia + 1);
  });

  it('se agota, avisa una sola vez y deja de disparar', () => {
    const cola = new ColaEventos<EventoEconomia>();
    const t = new Torreta(7, [0, 0, 0], libre, cola);
    const d = new Dron(1, [0, 0.6, 5]); d.vida = 1e9;
    for (let i = 0; i < 60 * 60; i++) t.paso(1 / 60, [d]);
    expect(t.municion).toBe(0);
    expect(d.recibido).toHaveLength(TORRETA.municion);
    const ev = cola.vaciar();
    expect(ev.filter((e) => e.tipo === 'torreta_agotada')).toHaveLength(1);
    expect(ev.filter((e) => e.tipo === 'torreta_disparo')).toHaveLength(TORRETA.municion);
  });

  it('el gestor limita las torretas activas', () => {
    const g = new Torretas(libre);
    for (let i = 0; i < TORRETA.maxActivas; i++) expect(g.colocar([i, 0, 0])).not.toBeNull();
    expect(g.colocar([9, 0, 0])).toBeNull();
  });
});

describe('granada de plasma', () => {
  function montar(cajas: { min: Vec3; max: Vec3 }[], drones: Dron[], jugador: Dron | null = null) {
    const cola = new ColaEventos<EventoEconomia>();
    const g = new Granada({
      mundo: new MundoRayos(cajas), objetivos: () => drones, jugador: () => jugador, cola,
    });
    return { g, cola };
  }
  const correr = (g: Granada, seg: number, grav?: number) => {
    for (let i = 0; i < Math.round(seg * 60); i++) g.paso(1 / 60, grav);
  };
  const suelo = { min: [-50, -1, -50] as Vec3, max: [50, 0, 50] as Vec3 };

  it('el daño cae con la distancia y se anula en el radio', () => {
    expect(danoGranada(0)).toBe(GRANADA.dano);
    expect(danoGranada(GRANADA.radio / 2)).toBeCloseTo(GRANADA.dano / 2);
    expect(danoGranada(GRANADA.radio)).toBe(0);
  });

  it('tiene enfriamiento y avisa al lanzar', () => {
    const { g, cola } = montar([suelo], []);
    expect(g.lanzar([0, 1.6, 0], [0, 0, 1])).toBe(true);
    expect(g.lanzar([0, 1.6, 0], [0, 0, 1])).toBe(false);
    expect(tipos(cola)).toEqual(['granada_lanzada']);
    correr(g, GRANADA.enfriamiento - 0.1);
    expect(g.lista).toBe(false);
    correr(g, 0.2);
    expect(g.lista).toBe(true);
    expect(g.progreso).toBe(1);
  });

  it('vuela en parábola, rebota una vez y explota a los 1,5 s', () => {
    const { g, cola } = montar([suelo], []);
    g.lanzar([0, 1.6, 0], [0, 0, 1]);
    const v = g.vuelos[0];
    const ys: number[] = [];
    for (let i = 0; i < 89; i++) { g.paso(1 / 60); ys.push(v.pos[1]); }
    expect(g.vuelos).toHaveLength(1); // 1,483 s: aún no
    expect(Math.min(...ys)).toBeGreaterThan(-0.05);
    expect(v.rebotes).toBe(1);
    cola.vaciar();
    correr(g, 0.05);
    expect(g.vuelos).toHaveLength(0);
    const ev = cola.vaciar();
    expect(ev).toHaveLength(1);
    expect(ev[0]).toMatchObject({ tipo: 'granada_explota' });
  });

  /** Punto donde explota una granada lanzada sin nada más en la escena (para colocar objetivos). */
  function puntoExplosion(cajas: { min: Vec3; max: Vec3 }[], origen: Vec3, dir: Vec3): Vec3 {
    const { g, cola } = montar(cajas, []);
    g.lanzar(origen, dir);
    correr(g, 1.6);
    return (cola.vaciar().find((x) => x.tipo === 'granada_explota') as { pos: Vec3 }).pos;
  }
  const muroFondo = { min: [-50, 0, 8] as Vec3, max: [50, 10, 8.5] as Vec3 };

  it('daña por área según la distancia', () => {
    const cajas = [suelo, muroFondo];
    const c = puntoExplosion(cajas, [0, 1.6, 0], [0, 0.2, 1]);
    const a = new Dron(1, [c[0] + 0.5, c[1] + 0.2, c[2] - 0.4]);
    const b = new Dron(2, [c[0] - 3.5, c[1] + 0.2, c[2] - 0.4]);
    const fuera = new Dron(3, [c[0] + 12, c[1] + 0.2, c[2]]);
    const { g, cola } = montar(cajas, [a, b, fuera]);
    g.lanzar([0, 1.6, 0], [0, 0.2, 1]);
    correr(g, 1.6);
    const e = cola.vaciar().find((x) => x.tipo === 'granada_explota') as { alcanzados: number };
    const total = (d: Dron) => d.recibido.reduce((s2, x) => s2 + x, 0);
    expect(total(a)).toBeGreaterThan(total(b));
    expect(total(b)).toBeGreaterThan(0);
    expect(total(fuera)).toBe(0);
    expect(e.alcanzados).toBe(2);
    expect(total(a)).toBeLessThanOrEqual(GRANADA.dano);
  });

  it('no atraviesa paredes: un dron tapado no recibe daño', () => {
    const cajas = [suelo, muroFondo];
    const c = puntoExplosion(cajas, [0, 1.6, 0], [0, 0.2, 1]);
    // Muro fino entre la explosión y el dron "tapado".
    const tabique = { min: [c[0] + 1.5, 0, c[2] - 3] as Vec3, max: [c[0] + 1.7, 6, c[2] + 3] as Vec3 };
    const tapado = new Dron(1, [c[0] + 2.4, 0.4, c[2] - 0.4]);
    const visible = new Dron(2, [c[0] - 1.0, 0.4, c[2] - 0.4]);
    const { g } = montar([...cajas, tabique], [tapado, visible]);
    g.lanzar([0, 1.6, 0], [0, 0.2, 1]);
    correr(g, 1.6);
    expect(tapado.recibido).toEqual([]);
    expect(visible.recibido.length).toBeGreaterThan(0);
  });

  it('también daña al jugador si está cerca (la mitad) y no si está lejos', () => {
    const cajas = [suelo, muroFondo];
    const c = puntoExplosion(cajas, [0, 1.6, 0], [0, 0.2, 1]);
    const jugador = new Dron(99, [c[0] - 1, 1.0, c[2] - 1], 0.35);
    const a = montar(cajas, [], jugador);
    a.g.lanzar([0, 1.6, 0], [0, 0.2, 1]);
    correr(a.g, 1.6);
    const e = a.cola.vaciar().find((x) => x.tipo === 'granada_explota') as { danoJugador: number };
    expect(e.danoJugador).toBeGreaterThan(0);
    expect(e.danoJugador).toBeLessThanOrEqual(GRANADA.dano * GRANADA.factorJugador);
    expect(jugador.recibido).toEqual([e.danoJugador]);
    const lejano = new Dron(98, [0, 1, 0], 0.35); // en el punto de lanzamiento, a ≥ 6 m
    const b = montar(cajas, [], lejano);
    b.g.lanzar([0, 1.6, 0], [0, 0.2, 1]);
    correr(b.g, 1.6);
    expect(lejano.recibido).toEqual([]);
  });

  it('en gravedad cero no cae', () => {
    const { g } = montar([], []);
    g.lanzar([0, 1, 0], [0, 0, 1]);
    correr(g, 1.0, 0);
    expect(g.vuelos[0].pos[1]).toBeCloseTo(1);
  });
});

describe('equilibrio de la economía', () => {
  /** Compra lo más barato primero hasta quedarse sin créditos; devuelve cuántos artículos distintos. */
  function comprables(creditos: number): { n: number; total: number } {
    const { t } = tiendaCon(creditos);
    const ctx = { pos: AQUI };
    let n = 0;
    for (;;) {
      const disp = t.catalogo(ctx).filter((l) => !l.motivo && !l.articulo.repetible)
        .sort((a, b) => a.articulo.precio - b.articulo.precio);
      if (!disp.length) break;
      t.comprar(disp[0].articulo.id, ctx);
      n++;
    }
    // Los repetibles cuentan una vez si sobra para el más barato.
    const rep = t.catalogo(ctx).filter((l) => !l.motivo && l.articulo.repetible);
    n += rep.length ? 1 : 0;
    return { n, total: CATALOGO.length };
  }

  it('los ingresos de una partida media compran entre 1/3 y 2/3 del catálogo', () => {
    // Partida media: varias semillas, jugador que muere hacia la oleada 6-7.
    const ingresos: number[] = [];
    for (let s = 1; s <= 5; s++) {
      const r = simularPartida({ semilla: s, bajasPorSegundo: 1.6, muereEn: 450 });
      ingresos.push(r.creditos);
    }
    const media = ingresos.reduce((a, b) => a + b, 0) / ingresos.length;
    const { n, total } = comprables(media);
    expect(n / total).toBeGreaterThanOrEqual(1 / 3);
    expect(n / total).toBeLessThanOrEqual(2 / 3);
  });

  it('con una victoria completa no se compra todo, y con muy poco se compra poco', () => {
    const maximo = OLEADAS.reduce((a, o) => a + o.composicion.reptador * 10 + o.composicion.escupidor * 20 + o.composicion.coloso * 150 + 50, 0) + 200;
    const todo = CATALOGO.filter((a) => !a.repetible).reduce((a, x) => a + x.precio, 0);
    expect(maximo).toBeLessThan(todo * 1.2);
    expect(maximo).toBeGreaterThan(todo * 0.6);
    expect(comprables(150).n / CATALOGO.length).toBeLessThan(1 / 3);
  });
});
