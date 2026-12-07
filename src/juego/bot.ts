// Bot de pruebas para el equilibrio de la economía: juega una partida en el nivel real sin física
// (se desplaza en línea recta), dispara con una puntería fija, coge las recogidas y compra munición
// en la terminal siempre que puede. No es una IA de juego: solo mide si las tablas cuadran.

import type { Vec3 } from '../nivel/tipos';
import { EntradaCombate } from '../entrada/combate';
import { Azar } from '../sim/azar';
import { ARMAS_ORDEN } from '../sim/datos/armas';
import type { Juego, CuerpoJugador } from './juego';
import { mirarA } from './mira';

export interface OpcionesBot {
  /** Fracción de disparos que van al dron (el resto se desvía lo justo para fallar). */
  punteria?: number;
  /** Se para al terminar esta oleada (o antes si acaba la partida). */
  hastaOleada?: number;
  semilla?: number;
  /** Dónde espera el bot durante las oleadas (pies). Por omisión, junto a la primera terminal. */
  puesto?: Vec3;
  /** Tiempo máximo de partida, s. */
  maxTiempo?: number;
  /** Compra munición en la terminal (por omisión sí). */
  comprar?: boolean;
}

export interface InformeBot {
  /** Última oleada superada. */
  oleadaSuperada: number;
  /** Oleada en la que el fusil se quedó sin munición (cargador y reserva a 0), o null. */
  sinMunicionEn: number | null;
  /** Créditos máximos que llegó a tener y créditos al final. */
  creditosMax: number;
  creditosFin: number;
  /** Créditos al empezar cada oleada (índice 0 = oleada 1). */
  creditosPorOleada: number[];
  /** Munición del fusil (cargador + reserva) al empezar cada oleada. */
  municionPorOleada: number[];
  /** Lo más bajo que llegó la munición del fusil (cargador + reserva) en cada oleada. */
  municionMinPorOleada: number[];
  compras: number;
  gastado: number;
  recogidas: { municion: number; vida: number; soltadas: number };
  disparos: number;
  tiempo: number;
}

const DT = 1 / 60;
const VEL = 3.6;
const ALCANCE = 30;

/** Juega con `juego` (ya construido) hasta la oleada pedida. El jugador es invulnerable. */
export function jugarBot(juego: Juego, op: OpcionesBot = {}): InformeBot {
  const punteria = op.punteria ?? 0.6;
  const hasta = op.hastaOleada ?? 6;
  const azar = new Azar(op.semilla ?? 3);
  juego.invulnerable = true;
  juego.disparoAutomatico = false;
  const p = juego.empezar();
  const puesto: Vec3 = op.puesto ?? [0.4, 0, 0.4];
  const pos: Vec3 = [...puesto];
  const c = new EntradaCombate();
  const inf: InformeBot = {
    oleadaSuperada: 0, sinMunicionEn: null, creditosMax: 0, creditosFin: 0, creditosPorOleada: [], municionPorOleada: [], municionMinPorOleada: [],
    compras: 0, gastado: 0, recogidas: { municion: 0, vida: 0, soltadas: 0 }, disparos: 0, tiempo: 0,
  };
  const fusil = p.arsenal.arma('fusil')!;
  let yaw = 0;
  let pitch = 0;
  const maxPasos = (op.maxTiempo ?? 1800) / DT;

  for (let paso = 0; paso < maxPasos && juego.fase === 'jugando'; paso++) {
    const est = p.estado();
    const entreOleadas = est.fase === 'pausa' || est.fase === 'preparacion';

    // 1. Moverse: a la recogida más cercana si la hay (y le sirve); si no, de vuelta al puesto.
    let destino: Vec3 = puesto;
    let dMin = Infinity;
    for (const r of p.recogidas.activas) {
      const util = r.clase === 'vida' ? p.jugador.vida < p.jugador.vidaMax : fusil.reserva < fusil.datos.reservaMax;
      const d = Math.hypot(r.pos[0] - pos[0], r.pos[2] - pos[2]);
      if (util && d < dMin) { dMin = d; destino = r.pos; }
    }
    const dx = destino[0] - pos[0], dz = destino[2] - pos[2];
    const dl = Math.hypot(dx, dz);
    const paso1 = Math.min(dl, VEL * DT);
    if (dl > 1e-6) { pos[0] += (dx / dl) * paso1; pos[2] += (dz / dl) * paso1; }
    const moviendose = paso1 > 1e-6;

    // 2. Comprar munición en la terminal siempre que se pueda; luego, sin nada que coger, saltar la pausa.
    if (entreOleadas && p.tiendaDisponible) {
      for (let k = 0; k < 20 && op.comprar !== false; k++) {
        const cr = p.marcador.creditos;
        const r = juego.comprar('municion');
        if (!r.ok) break;
        inf.compras++;
        inf.gastado += cr - p.marcador.creditos;
      }
      const pendientes = p.recogidas.activas.some((r) => (r.clase === 'municion' ? fusil.reserva < fusil.datos.reservaMax : p.jugador.vida < p.jugador.vidaMax));
      if (!pendientes && dl < 0.1 && juego.pausaSaltable) juego.saltarPausa();
    }

    // 3. Apuntar al dron vivo más cercano con línea de visión; fallar a propósito el 40 % de las veces.
    const ojos: Vec3 = [pos[0], pos[1] + 1.65, pos[2]];
    let blanco: { centro: Vec3; radio: number; d: number } | null = null;
    for (const d of p.gestor.vivos) {
      const v: Vec3 = [d.centro[0] - ojos[0], d.centro[1] - ojos[1], d.centro[2] - ojos[2]];
      const l = Math.hypot(...v);
      if (l > ALCANCE || (blanco && l >= blanco.d)) continue;
      const choque = p.mundo.lanzarNivel(ojos, [v[0] / l, v[1] / l, v[2] / l], l);
      if (choque && choque.dist < l - d.radio) continue;
      blanco = { centro: d.centro, radio: d.radio, d: l };
    }
    if (blanco) {
      const m = mirarA(ojos, blanco.centro);
      yaw = m.yaw;
      pitch = m.pitch;
      if (azar.sig() >= punteria) yaw += Math.atan2(blanco.radio + 0.35, blanco.d) * (azar.sig() < 0.5 ? -1 : 1);
    }
    c.manual = blanco !== null;

    // Arma: el fusil mientras tenga munición; si se queda sin ella, la pistola.
    const actual = p.arsenal.actual.datos.id;
    const fusilVacio = fusil.cargador === 0 && fusil.reserva === 0;
    if (fusilVacio && inf.sinMunicionEn === null) inf.sinMunicionEn = Math.max(1, est.oleada);
    const quiere = fusilVacio ? 'pistola' : 'fusil';
    if (actual !== quiere) c.pedirArma(ARMAS_ORDEN.indexOf(quiere));
    if (!blanco && fusil.cargador < fusil.capacidad * 0.4 && fusil.reserva > 0 && actual === 'fusil') c.pedirRecarga();

    const cuerpo: CuerpoJugador = { pos, ojos, yaw, pitch, vel: moviendose ? VEL : 0 };
    juego.paso(DT, cuerpo, c);
    for (const e of juego.vaciarEventos()) {
      if (e.tipo === 'oleada_inicio') {
        inf.creditosPorOleada.push(p.marcador.creditos);
        inf.municionPorOleada.push(fusil.cargador + fusil.reserva);
        inf.municionMinPorOleada.push(fusil.cargador + fusil.reserva);
      } else if (e.tipo === 'oleada_fin') {
        inf.oleadaSuperada = e.numero;
      } else if (e.tipo === 'disparo') inf.disparos++;
      else if (e.tipo === 'recogida_aparece') inf.recogidas.soltadas++;
      else if (e.tipo === 'recogida_tomada') inf.recogidas[e.clase]++;
    }
    inf.creditosMax = Math.max(inf.creditosMax, p.marcador.creditos);
    const n = inf.municionMinPorOleada.length;
    if (n > 0) inf.municionMinPorOleada[n - 1] = Math.min(inf.municionMinPorOleada[n - 1], fusil.cargador + fusil.reserva);
    if (inf.oleadaSuperada >= hasta) break;
  }
  inf.creditosFin = p.marcador.creditos;
  inf.tiempo = p.marcador.tiempo;
  return inf;
}
