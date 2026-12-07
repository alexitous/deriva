import { describe, expect, it } from 'vitest';
import estacion from '../../nivel/estacion.json';
import type { DatosNivel, Vec3 } from '../../nivel/tipos';
import { Azar } from '../azar';
import { ENEMIGOS, type TipoEnemigo } from '../datos/enemigos';
import type { DatosOleada } from '../datos/oleadas';
import { Rejilla } from '../nav/rejilla';
import { Director, Marcador } from '../oleadas';
import { AlmacenMemoria } from '../oleadas/simular';
import { admiteTipo, HOLGURA_APARICION, puntosAparicion, radioLibre, tiposAdmitidos } from './apariciones';

const nivel = estacion as unknown as DatosNivel;

describe('radio libre de los puntos de aparición', () => {
  it('el dato de estacion.json coincide con el calculado con las colisiones del nivel', () => {
    for (const a of nivel.apariciones!) {
      expect(a.radioLibre, a.zona).toBeDefined();
      const r = radioLibre(a.pos, nivel.colisiones);
      // Redondeado hacia abajo al milímetro: nunca promete más sitio del que hay.
      expect(a.radioLibre!, a.zona).toBeLessThanOrEqual(r + 1e-9);
      expect(r - a.radioLibre!, a.zona).toBeLessThan(0.002);
    }
  });

  it('el coloso no cabe en los dos puntos del oeste y sí en los demás', () => {
    const coloso = nivel.apariciones!.filter((a) => admiteTipo(a, 'coloso')).map((a) => a.zona);
    expect(coloso).not.toContain('conducto_suroeste');
    expect(coloso).not.toContain('rejilla_oeste');
    expect(coloso.sort()).toEqual(['conducto_pasillo', 'conducto_sureste', 'esclusa_pasillo', 'rejilla_este']);
    // Reptador y escupidor (0,4 m) caben en todos.
    for (const a of nivel.apariciones!) expect(tiposAdmitidos(a), a.zona).toEqual(expect.arrayContaining(['reptador', 'escupidor']));
  });

  it('donde admite a un tipo, su rejilla de navegación lo deja pasar (no se queda bloqueado)', () => {
    for (const t of Object.keys(ENEMIGOS) as TipoEnemigo[]) {
      const r = new Rejilla(nivel, { radio: ENEMIGOS[t].radio, altura: ENEMIGOS[t].altura });
      for (const a of nivel.apariciones!) {
        if (admiteTipo(a, t)) expect(r.esTransitable(a.pos[0], a.pos[2]), `${t} en ${a.zona}`).toBe(true);
      }
    }
  });

  it('un punto pegado a una caja tiene radio libre pequeño; lo que queda bajo los pies no cuenta', () => {
    const cajas = [
      { min: [-5, -0.5, -5] as Vec3, max: [5, 0, 5] as Vec3 }, // suelo
      { min: [1, 0, -1] as Vec3, max: [2, 2, 1] as Vec3 }, // columna a 1 m en +X
      { min: [-3, 0, -1] as Vec3, max: [-0.2, 0.2, 1] as Vec3 }, // escalón bajo: se pisa
    ];
    expect(radioLibre([0, 0, 0], cajas)).toBeCloseTo(1, 6);
    expect(radioLibre([1.5, 0, 0], cajas)).toBe(0);
    expect(admiteTipo({ radioLibre: ENEMIGOS.coloso.radio + HOLGURA_APARICION }, 'coloso')).toBe(true);
    expect(admiteTipo({ radioLibre: ENEMIGOS.coloso.radio + HOLGURA_APARICION - 0.01 }, 'coloso')).toBe(false);
    expect(admiteTipo({}, 'coloso')).toBe(true);
  });

  it('los puntos de reserva también traen su radio libre', () => {
    const sin = { ...nivel, apariciones: undefined };
    const r = new Rejilla(sin, { radio: ENEMIGOS.reptador.radio, altura: ENEMIGOS.reptador.altura });
    const pts = puntosAparicion(sin, r);
    expect(pts.length).toBeGreaterThan(0);
    for (const p of pts) expect(p.radioLibre).toBeGreaterThan(0);
  });
});

describe('elección del punto según el tipo', () => {
  /** Lanza `n` apariciones de `tipo` con el director, el jugador en sitios y miradas al azar (con semilla). */
  function apariciones(tipo: TipoEnemigo, n: number, semilla: number): string[] {
    const comp = { reptador: 0, escupidor: 0, coloso: 0 };
    comp[tipo] = n;
    const oleada: DatosOleada = { composicion: comp, intervalo: 0.05, maxSimultaneo: 15, jefe: false, objetivoExterior: false, pausa: 20 };
    const d = new Director({ semilla, marcador: new Marcador(new AlmacenMemoria()), preparacion: 0, oleadas: [oleada] });
    const puntos = puntosAparicion(nivel, new Rejilla(nivel, { radio: 0.4, altura: 0.6 }));
    const azar = new Azar(semilla ^ 0x51);
    const zonas: string[] = [];
    for (let i = 0; i < 100 * n && zonas.length < n; i++) {
      const pos: Vec3 = [azar.entre(-2.5, 2.5), 0, azar.entre(-13, 2.5)];
      d.paso(0.1, {
        vivos: 0, jugador: { pos, yaw: azar.entre(-Math.PI, Math.PI), vivo: true }, puntos,
        aparecer: (t, _p, zona) => { expect(t).toBe(tipo); zonas.push(zona); return true; },
      });
    }
    return zonas;
  }

  it('100 colosos con semilla: nunca en un punto donde no cabe y repartidos por los que sí', () => {
    const zonas = apariciones('coloso', 100, 4242);
    expect(zonas).toHaveLength(100);
    const prohibidas = new Set(nivel.apariciones!.filter((a) => !admiteTipo(a, 'coloso')).map((a) => a.zona));
    expect(prohibidas.size).toBe(2);
    expect(zonas.filter((z) => prohibidas.has(z))).toEqual([]);
    expect(new Set(zonas).size).toBeGreaterThanOrEqual(3);
  });

  it('los reptadores siguen usando también los puntos del oeste', () => {
    const zonas = new Set(apariciones('reptador', 100, 77));
    expect(zonas.has('conducto_suroeste') || zonas.has('rejilla_oeste')).toBe(true);
  });
});
