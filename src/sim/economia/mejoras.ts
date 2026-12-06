import type { ArmaId, DatosArma } from '../datos/armas';
import { MEJORAS_IDS, MULT_MEJORA, NIVEL_MAX_MEJORA, type MejoraId } from '../datos/economia';
import type { MejorasArma } from '../armas/arma';

/** Nivel (0-3) de cada mejora. Se aplican a todas las armas que se lleven. */
export type NivelesMejora = Record<MejoraId, number>;

export const nivelesIniciales = (): NivelesMejora => ({ dano: 0, cargador: 0, cadencia: 0 });

const limitar = (n: number): number => Math.max(0, Math.min(NIVEL_MAX_MEJORA, Math.floor(n)));

/** Multiplicador de una mejora a un nivel dado. */
export function multiplicador(m: MejoraId, nivel: number): number {
  return MULT_MEJORA[m][limitar(nivel)];
}

/** Cargador efectivo (entero, nunca menor que el base). */
export function cargadorEfectivo(base: number, nivel: number): number {
  return Math.max(base, Math.round(base * multiplicador('cargador', nivel)));
}

/**
 * Datos efectivos de un arma: copia con daño, cadencia y cargador multiplicados.
 * No muta la tabla original. Para el `Arma` del módulo de armas, que ya aplica sus propios
 * multiplicadores sobre los datos base, usa `mejorasParaArma` (no apliques ambos).
 */
export function datosEfectivos(base: DatosArma, niveles: NivelesMejora): DatosArma {
  return {
    ...base,
    dano: base.dano * multiplicador('dano', niveles.dano),
    cadencia: base.cadencia * multiplicador('cadencia', niveles.cadencia),
    cargador: cargadorEfectivo(base.cargador, niveles.cargador),
  };
}

/** Los mismos niveles en la forma que espera `Arma.mejoras` (se asigna campo a campo). */
export function mejorasParaArma(base: DatosArma, niveles: NivelesMejora): MejorasArma {
  return {
    dano: multiplicador('dano', niveles.dano),
    cadencia: multiplicador('cadencia', niveles.cadencia),
    cargadorExtra: cargadorEfectivo(base.cargador, niveles.cargador) - base.cargador,
  };
}

/** Atajo: aplica los niveles a un arma viva (`Arma.mejoras`). */
export function aplicarAArma(arma: { datos: DatosArma; mejoras: MejorasArma }, niveles: NivelesMejora): void {
  Object.assign(arma.mejoras, mejorasParaArma(arma.datos, niveles));
}

export function esMejoraId(x: string): x is MejoraId {
  return (MEJORAS_IDS as readonly string[]).includes(x);
}

export type { ArmaId };
