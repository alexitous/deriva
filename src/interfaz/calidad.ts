// Selector de calidad en el panel de ajustes (#ajustes, lo crea `entrada/ajustes.ts`).
// Automática: empieza según el dispositivo y se adapta; Alta/Media/Baja: fija el sombreador y los
// efectos, y solo la resolución se adapta dentro del nivel. La elección se guarda (`deriva.calidad`).
import type { ModoCalidad } from '../vista/calidad';

interface VistaCalidad {
  modoCalidad(m?: ModoCalidad): ModoCalidad;
  calidad(): string;
}

const OPCIONES: [ModoCalidad, string][] = [['auto', 'Automática'], ['alto', 'Alta'], ['medio', 'Media'], ['bajo', 'Baja']];

/** Añade el selector al panel de ajustes en cuanto exista. */
export function instalarSelectorCalidad(vista: VistaCalidad): void {
  const poner = (panel: HTMLElement) => {
    if (panel.querySelector('[data-ajuste="calidad"]')) return;
    const sel = document.createElement('select');
    sel.dataset.ajuste = 'calidad';
    for (const [v, t] of OPCIONES) {
      const o = document.createElement('option');
      o.value = v;
      o.textContent = t;
      sel.append(o);
    }
    const nota = document.createElement('small');
    const refrescar = () => {
      sel.value = vista.modoCalidad();
      nota.textContent = `ahora: ${vista.calidad()}`;
    };
    sel.addEventListener('change', () => { vista.modoCalidad(sel.value as ModoCalidad); refrescar(); });
    // el control automático puede cambiar el nivel mientras el panel está abierto
    panel.addEventListener('pointerenter', refrescar);
    new MutationObserver(refrescar).observe(panel, { attributes: true, attributeFilter: ['hidden'] });
    const l = document.createElement('label');
    l.append('Calidad gráfica', sel, nota);
    panel.append(l);
    refrescar();
  };
  const panel = document.getElementById('ajustes');
  if (panel) { poner(panel); return; }
  const obs = new MutationObserver(() => {
    const p = document.getElementById('ajustes');
    if (p) { obs.disconnect(); poner(p); }
  });
  obs.observe(document.body, { childList: true });
}
