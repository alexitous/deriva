import type { Vec3 } from '../../nivel/tipos';
import type { Objetivo } from '../tipos';
import type { MundoRayos } from './rayos';
import { largo, normalizar, punto, sub } from './vec';

export interface OpcionesPunteria {
  /** Semiángulo (rad) del cono del disparo automático, además del tamaño angular del objetivo. */
  conoAuto: number;
  /** Semiángulo (rad) en el que la mira se frena. */
  conoFriccion: number;
  /** Factor de giro mínimo (en el centro del objetivo): 1 = sin ayuda. */
  friccionMin: number;
  /** Distancia máxima a la que se ayuda (alcance del arma). */
  alcance: number;
}

export const PUNTERIA_POR_DEFECTO: OpcionesPunteria = {
  conoAuto: (1.5 * Math.PI) / 180,
  conoFriccion: (7 * Math.PI) / 180,
  friccionMin: 0.35,
  alcance: 60,
};

export interface ResultadoPunteria {
  /** Objetivo vivo, visible y más centrado en la mira, dentro del cono de fricción; o null. */
  objetivo: Objetivo | null;
  /** Hay un objetivo dentro del cono de disparo automático y con línea de visión. */
  disparoAutomatico: boolean;
  /** Multiplicador de la velocidad de giro de la mira, de `friccionMin` a 1. */
  friccion: number;
}

/**
 * Ayuda de puntería para móvil. `direccion` es la mira. Un objetivo cuenta si está vivo,
 * a menos de `alcance` y sin pared entre el origen y su centro.
 */
export function evaluarPunteria(
  origen: Vec3,
  direccion: Vec3,
  objetivos: readonly Objetivo[],
  mundo: MundoRayos,
  opc: OpcionesPunteria = PUNTERIA_POR_DEFECTO,
): ResultadoPunteria {
  const dir = normalizar(direccion);
  let mejor: Objetivo | null = null;
  let mejorMargen = Infinity; // ángulo al centro menos tamaño angular del objetivo
  let friccion = 1;
  let auto = false;

  for (const t of objetivos) {
    if (!t.vivo) continue;
    const v = sub(t.centro, origen);
    const dist = largo(v);
    if (dist < 1e-6 || dist > opc.alcance) continue;
    const cos = punto(v, dir) / dist;
    if (cos <= 0) continue;
    const ang = Math.acos(Math.min(1, cos));
    const tam = Math.asin(Math.min(1, t.radio / dist));
    const margen = ang - tam; // <= 0: la mira ya está sobre el objetivo
    if (margen > opc.conoFriccion) continue;
    // Línea de visión hasta el borde cercano del objetivo.
    const vd: Vec3 = [v[0] / dist, v[1] / dist, v[2] / dist];
    const pared = mundo.lanzarNivel(origen, vd, dist);
    if (pared && pared.dist < dist - t.radio) continue;

    if (margen <= opc.conoAuto) auto = true;
    const k = Math.max(0, margen) / opc.conoFriccion; // 0 centro, 1 borde del cono
    const f = opc.friccionMin + (1 - opc.friccionMin) * k * k * (3 - 2 * k);
    if (f < friccion) friccion = f;
    if (margen < mejorMargen) {
      mejorMargen = margen;
      mejor = t;
    }
  }
  return { objetivo: mejor, disparoAutomatico: auto, friccion };
}
