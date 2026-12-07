import { describe, expect, it } from 'vitest';
import estacion from '../nivel/estacion.json';
import type { DatosNivel } from '../nivel/tipos';
import { Juego } from './juego';
import { jugarBot } from './bot';

const nivel = estacion as unknown as DatosNivel;
const SEMILLAS = [1, 2, 3, 4, 5, 6];

// Bot de `bot.ts`: 60 % de puntería, coge las recogidas y compra munición siempre que puede.
describe('equilibrio de la economía', () => {
  it('el bot llega a la oleada 6 sin quedarse sin munición de fusil y sin acumular créditos', () => {
    for (const semilla of SEMILLAS) {
      const inf = jugarBot(new Juego(nivel, { semilla }), { semilla, hastaOleada: 6 });
      const id = `semilla ${semilla}: ${JSON.stringify({ cr: inf.creditosPorOleada, min: inf.municionMinPorOleada })}`;
      expect(inf.oleadaSuperada, id).toBe(6);
      expect(inf.sinMunicionEn, id).toBeNull();
      // La munición se compra de verdad (la tienda forma parte del bucle)...
      expect(inf.compras, id).toBeGreaterThanOrEqual(5);
      // ...y se lleva casi todo lo que se gana: al empezar cada oleada no hay más de 600 CR ahorrados.
      for (const cr of inf.creditosPorOleada) expect(cr, id).toBeLessThanOrEqual(600);
      expect(inf.creditosMax, id).toBeLessThan(1000);
    }
  }, 120000);

  it('sin comprar, el mismo bot se queda sin munición antes de la oleada 6 en alguna partida', () => {
    const sinTienda = SEMILLAS.map((semilla) => jugarBot(new Juego(nivel, { semilla }), { semilla, hastaOleada: 6, comprar: false }));
    expect(sinTienda.some((inf) => inf.sinMunicionEn !== null && inf.sinMunicionEn <= 6)).toBe(true);
  }, 120000);
});
