/** Sensibilidad de giro (radianes por píxel) y ajustes de usuario, guardados en localStorage. */
export type Dispositivo = 'raton' | 'tactil';

export const POR_DEFECTO: Record<Dispositivo, number> = { raton: 0.0022, tactil: 0.0045 };
/** Límites del ajuste, como multiplicador del valor por defecto. */
export const RANGO = { min: 0.25, max: 4 };
const CLAVE = 'deriva.ajustes';

export interface Ajustes {
  /** Multiplicador sobre el valor por defecto de cada dispositivo. */
  sensibilidad: Record<Dispositivo, number>;
  balanceo: boolean;
  /** Disparo automático al tener un dron en la mira (solo con controles táctiles). */
  disparoAuto: boolean;
  /** Sacudida de la cámara por golpes, pisadas del coloso, daño y retroceso. */
  sacudida: boolean;
}

export interface Almacen {
  getItem(k: string): string | null;
  setItem(k: string, v: string): void;
}

export const ajustesPorDefecto = (): Ajustes => ({ sensibilidad: { raton: 1, tactil: 1 }, balanceo: true, disparoAuto: true, sacudida: true });

const limitar = (v: number) => Math.max(RANGO.min, Math.min(RANGO.max, v));

/** Lee los ajustes tolerando datos ausentes, rotos o fuera de rango. */
export function cargarAjustes(almacen: Almacen | null): Ajustes {
  const a = ajustesPorDefecto();
  try {
    const t = almacen?.getItem(CLAVE);
    if (!t) return a;
    const o = JSON.parse(t) as Partial<Ajustes>;
    for (const d of ['raton', 'tactil'] as const) {
      const v = o.sensibilidad?.[d];
      if (typeof v === 'number' && Number.isFinite(v)) a.sensibilidad[d] = limitar(v);
    }
    if (typeof o.balanceo === 'boolean') a.balanceo = o.balanceo;
    if (typeof o.disparoAuto === 'boolean') a.disparoAuto = o.disparoAuto;
    if (typeof o.sacudida === 'boolean') a.sacudida = o.sacudida;
  } catch { /* datos corruptos: valores por defecto */ }
  return a;
}

export function guardarAjustes(almacen: Almacen | null, a: Ajustes): void {
  try { almacen?.setItem(CLAVE, JSON.stringify(a)); } catch { /* sin almacenamiento */ }
}

/** Radianes por píxel efectivos para un dispositivo. */
export const radianesPorPixel = (a: Ajustes, d: Dispositivo): number => POR_DEFECTO[d] * limitar(a.sensibilidad[d]);

export function almacenLocal(): Almacen | null {
  try { return window.localStorage; } catch { return null; }
}
