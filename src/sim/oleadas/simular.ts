import type { Vec3 } from '../../nivel/tipos';
import type { DatosOleada, TipoEnemigo } from '../datos/oleadas';
import { OLEADAS } from '../datos/oleadas';
import { Director, type PuntoAparicion } from './director';
import type { EventoOleadas } from './eventos';
import { Marcador, type AlmacenMarca } from './marcador';

export interface OpcionesSimulacion {
  semilla: number;
  /** Capacidad del jugador ficticio, en "bajas de reptador" por segundo. */
  bajasPorSegundo: number;
  /** Segundos que tarda un enemigo en llegar hasta el jugador antes de poder morir. */
  llegada?: number;
  /** Segundos tras empezar una oleada con objetivo exterior hasta que se cumple. */
  tiempoObjetivo?: number;
  /** Si se da, el jugador muere en ese segundo de partida. */
  muereEn?: number;
  /** Segundos que espera en la pausa antes de saltarla (por omisión, la agota). */
  saltaPausaTras?: number;
  oleadas?: readonly DatosOleada[];
  puntos?: readonly PuntoAparicion[];
  almacen?: AlmacenMarca;
  /** Corte de seguridad (s). */
  maxDuracion?: number;
  dt?: number;
}

export interface ResultadoSimulacion {
  resultado: 'victoria' | 'derrota' | 'tiempo_agotado';
  /** Segundos de partida. */
  duracion: number;
  enemigosTotales: number;
  picoVivos: number;
  oleadasSuperadas: number;
  puntuacion: number;
  creditos: number;
  /** Todos los eventos emitidos, en orden. */
  eventos: EventoOleadas[];
}

/** Cuántas bajas de reptador "cuesta" matar a cada tipo. */
export const COSTE_BAJA: Record<TipoEnemigo, number> = { reptador: 1, escupidor: 1.5, coloso: 8 };

/** Seis puntos en un círculo de 30 m alrededor del origen. */
export function puntosPorDefecto(): PuntoAparicion[] {
  return Array.from({ length: 6 }, (_, i) => {
    const a = (i / 6) * Math.PI * 2;
    return { pos: [Math.cos(a) * 30, 0, Math.sin(a) * 30] as Vec3, zona: `zona${i}` };
  });
}

/** Almacén en memoria, para pruebas y simulaciones. */
export class AlmacenMemoria implements AlmacenMarca {
  constructor(public valor: number | null = null) {}
  leer(): number | null {
    return this.valor;
  }
  escribir(p: number): void {
    this.valor = p;
  }
}

/** Juega una partida entera sin navegador con un jugador ficticio que elimina enemigos a ritmo fijo. */
export function simularPartida(op: OpcionesSimulacion): ResultadoSimulacion {
  const dt = op.dt ?? 1 / 20;
  const llegada = op.llegada ?? 3;
  const tiempoObjetivo = op.tiempoObjetivo ?? 25;
  const maxDuracion = op.maxDuracion ?? 3600;
  const puntos = op.puntos ?? puntosPorDefecto();
  const marcador = new Marcador(op.almacen ?? new AlmacenMemoria());
  const director = new Director({ semilla: op.semilla, marcador, oleadas: op.oleadas ?? OLEADAS });

  const vivos: { tipo: TipoEnemigo; edad: number }[] = [];
  const todos: EventoOleadas[] = [];
  let total = 0, pico = 0, superadas = 0, t = 0, presupuesto = 0, enOleada = 0;
  let jugadorVivo = true;

  while (director.estado !== 'victoria' && director.estado !== 'derrota' && t < maxDuracion) {
    if (op.muereEn !== undefined && t >= op.muereEn) jugadorVivo = false;
    director.paso(dt, {
      vivos: vivos.length,
      jugador: { pos: [0, 0, 0], vivo: jugadorVivo },
      puntos,
      aparecer: (tipo) => {
        vivos.push({ tipo, edad: 0 });
        total++;
      },
    });
    t += dt;
    pico = Math.max(pico, vivos.length);

    if (director.estado === 'oleada') {
      enOleada += dt;
      for (const v of vivos) v.edad += dt;
      presupuesto = Math.min(presupuesto + op.bajasPorSegundo * dt, 8);
      for (;;) {
        const i = vivos.findIndex((v) => v.edad >= llegada && COSTE_BAJA[v.tipo] <= presupuesto);
        if (i < 0) break;
        presupuesto -= COSTE_BAJA[vivos[i].tipo];
        director.baja(vivos[i].tipo);
        vivos.splice(i, 1);
      }
      if (director.objetivoActivo && enOleada >= tiempoObjetivo) director.completarObjetivo();
    } else {
      enOleada = 0;
      presupuesto = 0;
      if (director.estado === 'pausa' && op.saltaPausaTras !== undefined) {
        const duracion = (op.oleadas ?? OLEADAS)[director.numero - 1].pausa;
        if (duracion - director.restante >= op.saltaPausaTras) director.saltarPausa();
      }
    }
    for (const e of director.eventos.vaciar()) {
      if (e.tipo === 'oleada_fin') superadas++;
      todos.push(e);
    }
  }

  return {
    resultado: director.estado === 'victoria' ? 'victoria' : director.estado === 'derrota' ? 'derrota' : 'tiempo_agotado',
    duracion: marcador.tiempo,
    enemigosTotales: total,
    picoVivos: pico,
    oleadasSuperadas: superadas,
    puntuacion: marcador.puntuacion,
    creditos: marcador.creditos,
    eventos: todos,
  };
}
