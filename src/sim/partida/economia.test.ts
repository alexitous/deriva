import { describe, expect, it } from 'vitest';
import estacion from '../../nivel/estacion.json';
import type { DatosNivel, Vec3 } from '../../nivel/tipos';
import { ARTICULOS, MUNICION_COMPRA, RECOGIDAS } from '../datos/economia';
import { CONO_VISTA_CERCA, DIST_MIN_CERCA, type DatosOleada } from '../datos/oleadas';
import { ENEMIGOS } from '../datos/enemigos';
import { Rejilla } from '../nav/rejilla';
import { Director, Marcador } from '../oleadas';
import { AlmacenMemoria } from '../oleadas/simular';
import { Partida, type EntradaPartida } from './partida';

const DT = 1 / 60;
const nivel = estacion as unknown as DatosNivel;
const terminal = nivel.terminales![0].pos;

function entrada(pos: Vec3, mira: Vec3 = [0, 0, -1], extra: Partial<EntradaPartida> = {}): EntradaPartida {
  return { pos, ojos: [pos[0], pos[1] + 1.65, pos[2]], mira, moviendose: false, gatillo: false, recargar: false, ...extra };
}
const nueva = (extra = {}) => new Partida(nivel, { preparacion: 1e9, armas: ['pistola', 'fusil'], armaInicial: 'fusil', ...extra });
/** Una oleada vacía que acaba al instante: la partida queda en la pausa larga de después. */
const OLEADA_VACIA: DatosOleada = { composicion: { reptador: 0, escupidor: 0, coloso: 0 }, intervalo: 1, maxSimultaneo: 1, jefe: false, objetivoExterior: false, pausa: 1e9 };
/** Partida ya en la pausa tras la oleada 1 (la tienda solo abre entonces). */
function enPausa(): Partida {
  const p = new Partida(nivel, { preparacion: 0, armas: ['pistola', 'fusil'], armaInicial: 'fusil', oleadas: [OLEADA_VACIA, OLEADA_VACIA] });
  p.paso(DT, entrada(nivel.inicio.pos));
  p.paso(DT, entrada(nivel.inicio.pos));
  expect(p.fase).toBe('pausa');
  return p;
}

describe('arma inicial', () => {
  it('la partida empieza con el fusil en la mano y dispara en el primer paso', () => {
    const p = nueva();
    expect(p.arsenal.actual.datos.id).toBe('fusil');
    expect(p.arsenal.actual.estado).toBe('lista');
    p.paso(DT, entrada(nivel.inicio.pos, [0, 0, -1], { gatillo: true }));
    expect(p.eventos.vaciar().some((e) => e.tipo === 'disparo')).toBe(true);
    expect(p.estado().cargador).toBe(44);
  });
  it('sin arma inicial se saca la primera, como antes', () => {
    const p = new Partida(nivel, { preparacion: 1e9 });
    expect(p.arsenal.actual.datos.id).toBe('pistola');
    expect(p.arsenal.actual.estado).toBe('cambiando');
  });
});

describe('recogidas', () => {
  it('los drones muertos sueltan recogidas con la semilla y se cogen al pasar por encima', () => {
    const p = nueva({ vidaMax: 1e9 });
    const fusil = p.arsenal.arma('fusil')!;
    fusil.reserva = 10;
    const pos: Vec3 = [0, 0, 2];
    let soltada = null;
    for (let k = 0; k < 40 && !soltada; k++) {
      const d = p.gestor.aparecer('reptador', [0, 0, -2])!;
      d.recibirDano(1000, d.centro);
      p.paso(DT, entrada(pos));
      soltada = p.recogidas.activas.find((r) => r.clase === 'municion') ?? null;
      for (let i = 0; i < 60; i++) p.paso(DT, entrada(pos)); // el cuerpo libera su hueco
    }
    expect(soltada).not.toBeNull();
    expect(soltada!.arma).toBe('fusil');
    expect(soltada!.cantidad).toBe(Math.round(fusil.datos.reservaMax * RECOGIDAS.fraccionMunicion));
    const antes = fusil.reserva;
    const sitio: Vec3 = [soltada!.pos[0], soltada!.pos[1], soltada!.pos[2]];
    p.eventos.vaciar();
    p.paso(DT, entrada(sitio));
    expect(fusil.reserva).toBe(antes + soltada!.cantidad);
    expect(p.eventos.vaciar().some((e) => e.tipo === 'recogida_tomada' && e.clase === 'municion')).toBe(true);
  });
  it('es determinista con la semilla', () => {
    const ids = (semilla: number) => {
      const p = nueva({ semilla });
      p.arsenal.arma('fusil')!.reserva = 0;
      const r: string[] = [];
      for (let k = 0; k < 15; k++) {
        const d = p.gestor.aparecer('reptador', [0, 0, -2])!;
        d.recibirDano(1000, d.centro);
        p.paso(DT, entrada([0, 0, 2]));
        for (let i = 0; i < 60; i++) p.paso(DT, entrada([0, 0, 2]));
      }
      for (const x of p.recogidas.activas) r.push(`${x.clase}${x.cantidad}`);
      return r.join();
    };
    expect(ids(5)).toBe(ids(5));
    expect(ids(5).length).toBeGreaterThan(0);
  });
});

describe('tienda en la partida', () => {
  it('no se ofrece antes de la oleada 1, ni siquiera junto a la terminal', () => {
    const p = nueva();
    p.marcador.creditos = 1000;
    p.paso(DT, entrada(terminal));
    expect(p.fase).toBe('preparacion');
    expect(p.tiendaDisponible).toBe(false);
    expect(p.comprar('botiquin')).toEqual({ ok: false, motivo: 'cerrada' });
  });
  it('vende entre oleadas junto a la terminal: resta créditos y suma reserva', () => {
    const p = enPausa();
    const fusil = p.arsenal.arma('fusil')!;
    fusil.reserva = 0;
    p.marcador.creditos = 200;
    p.paso(DT, entrada(nivel.inicio.pos));
    expect(p.tiendaDisponible).toBe(false); // el inicio queda a más de 2 m de la consola
    p.paso(DT, entrada(terminal));
    expect(p.tiendaDisponible).toBe(true);
    const r = p.comprar('municion');
    expect(r.ok).toBe(true);
    expect(p.marcador.creditos).toBe(200 - ARTICULOS.municion.precio);
    expect(fusil.reserva).toBe(MUNICION_COMPRA.fusil);
  });
  it('sin créditos no deja comprar y con la reserva llena tampoco', () => {
    const p = enPausa();
    p.paso(DT, entrada(terminal));
    p.arsenal.arma('fusil')!.reserva = 0;
    p.marcador.creditos = ARTICULOS.municion.precio - 1;
    expect(p.comprar('municion')).toEqual({ ok: false, motivo: 'sin_creditos' });
    expect(p.marcador.creditos).toBe(ARTICULOS.municion.precio - 1);
    p.marcador.creditos = 1000;
    p.arsenal.arma('fusil')!.reserva = p.arsenal.arma('fusil')!.datos.reservaMax;
    expect(p.comprar('municion')).toEqual({ ok: false, motivo: 'lleno' });
    expect(p.catalogo().find((l) => l.articulo.id === 'municion')?.motivo).toBe('lleno');
    expect(p.marcador.creditos).toBe(1000);
  });
  it('mejoras, escopeta y torreta se aplican a la partida; el oxígeno no se vende', () => {
    const p = enPausa();
    p.paso(DT, entrada(terminal));
    p.marcador.creditos = 5000;
    expect(p.catalogo().map((l) => l.articulo.id)).not.toContain('oxigeno');
    expect(p.catalogo().map((l) => l.articulo.id)).not.toContain('fusil');
    expect(p.comprar('dano_1').ok).toBe(true);
    expect(p.arsenal.arma('fusil')!.mejoras.dano).toBeCloseTo(1.15);
    expect(p.comprar('escopeta').ok).toBe(true);
    expect(p.arsenal.llevadas).toContain('escopeta');
    expect(p.arsenal.arma('escopeta')!.mejoras.dano).toBeCloseTo(1.15);
    expect(p.comprar('torreta').ok).toBe(true);
    expect(p.torretas.lista).toHaveLength(1);
    expect(p.gestor.rejilla.esTransitable(p.torretas.lista[0].pos[0], p.torretas.lista[0].pos[2])).toBe(true);
  });
  it('durante la oleada la terminal está cerrada', () => {
    const p = new Partida(nivel, { preparacion: 0, armas: ['pistola', 'fusil'] });
    p.paso(DT, entrada(terminal));
    expect(p.fase).toBe('oleada');
    p.marcador.creditos = 1000;
    expect(p.tiendaDisponible).toBe(false);
    expect(p.comprar('botiquin')).toEqual({ ok: false, motivo: 'cerrada' });
  });
});

describe('apariciones en la estación', () => {
  it('los puntos del nivel son transitables para reptador y escupidor; los del pasillo, también para el coloso', () => {
    for (const t of ['reptador', 'escupidor', 'coloso'] as const) {
      const r = new Rejilla(nivel, { radio: ENEMIGOS[t].radio, altura: ENEMIGOS[t].altura });
      // El oeste de la sala apenas deja sitio a un coloso (0,75 m de radio): entra por el pasillo o el este.
      const puntos = t === 'coloso' ? nivel.apariciones!.filter((a) => a.pos[2] < -3 || a.pos[0] > 0) : nivel.apariciones!;
      for (const a of puntos) expect(r.esTransitable(a.pos[0], a.pos[2]), `${t} en ${a.zona}`).toBe(true);
    }
  });
  it('nunca aparece un dron dentro del campo visual a menos de 6 m', () => {
    const puntos = nivel.apariciones!.map((a) => ({ pos: a.pos as Vec3, zona: a.zona }));
    const d = new Director({ semilla: 9, marcador: new Marcador(new AlmacenMemoria()), preparacion: 0 });
    let apariciones = 0;
    let lejos = 0;
    // El jugador recorre la sala y el pasillo mirando en todas las direcciones.
    for (let i = 0; i < 60 * 400 && d.estado !== 'victoria'; i++) {
      const t = i * DT;
      const pos: Vec3 = [Math.sin(t * 0.3) * 2.5, 0, 1.5 - 14 * (0.5 + 0.5 * Math.sin(t * 0.07))];
      const yaw = t * 0.9;
      d.paso(DT, {
        vivos: 0, jugador: { pos, yaw, vivo: true }, puntos,
        aparecer: (_tipo, p) => {
          apariciones++;
          const dx = p[0] - pos[0], dz = p[2] - pos[2];
          const dist = Math.hypot(dx, dz);
          const ang = Math.acos((dx * -Math.sin(yaw) + dz * -Math.cos(yaw)) / dist);
          expect(dist >= DIST_MIN_CERCA || ang >= CONO_VISTA_CERCA).toBe(true);
          expect(dist).toBeGreaterThanOrEqual(DIST_MIN_CERCA);
          if (dist > 9) lejos++;
          return true;
        },
      });
    }
    expect(apariciones).toBeGreaterThan(50);
    expect(lejos / apariciones).toBeGreaterThan(0.5);
  });
});
