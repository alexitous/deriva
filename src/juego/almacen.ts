import type { AlmacenMarca } from '../sim/oleadas';

const CLAVE = 'deriva.mejor';

/** Mejor marca en `localStorage`; si no hay almacenamiento, en memoria. */
export function almacenMarcaLocal(clave = CLAVE): AlmacenMarca {
  let memoria: number | null = null;
  const ls = (): Storage | null => {
    try { return window.localStorage; } catch { return null; }
  };
  return {
    leer() {
      try {
        const v = Number(ls()?.getItem(clave));
        if (Number.isFinite(v) && v > 0) return v;
      } catch { /* sin almacenamiento */ }
      return memoria;
    },
    escribir(p) {
      memoria = p;
      try { ls()?.setItem(clave, String(Math.round(p))); } catch { /* sin almacenamiento */ }
    },
  };
}
