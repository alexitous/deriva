import { almacenLocal, cargarAjustes, guardarAjustes, RANGO, type Ajustes } from './sensibilidad';

/** Panel mínimo de ajustes (sensibilidad, balanceo, disparo automático y sacudida). Guarda en localStorage al cambiar. */
export function instalarAjustes(alCambiar: (a: Ajustes) => void): Ajustes {
  const almacen = almacenLocal();
  const ajustes = cargarAjustes(almacen);
  const cambio = () => { guardarAjustes(almacen, ajustes); alCambiar(ajustes); };

  const boton = document.createElement('button');
  boton.id = 'ajustes-boton';
  boton.textContent = '⚙';
  boton.setAttribute('aria-label', 'Ajustes');
  const panel = document.createElement('div');
  panel.id = 'ajustes';
  panel.hidden = true;
  const fila = (texto: string, entrada: HTMLElement) => {
    const l = document.createElement('label');
    l.append(texto, entrada);
    panel.append(l);
  };
  for (const [d, nombre] of [['tactil', 'Sensibilidad táctil'], ['raton', 'Sensibilidad ratón']] as const) {
    const r = document.createElement('input');
    r.type = 'range';
    r.min = String(RANGO.min); r.max = String(RANGO.max); r.step = '0.05';
    r.value = String(ajustes.sensibilidad[d]);
    r.dataset.ajuste = d;
    r.addEventListener('input', () => { ajustes.sensibilidad[d] = Number(r.value); cambio(); });
    fila(nombre, r);
  }
  const b = document.createElement('input');
  b.type = 'checkbox';
  b.checked = ajustes.balanceo;
  b.dataset.ajuste = 'balanceo';
  b.addEventListener('change', () => { ajustes.balanceo = b.checked; cambio(); });
  fila('Balanceo de cámara', b);
  const auto = document.createElement('input');
  auto.type = 'checkbox';
  auto.checked = ajustes.disparoAuto;
  auto.dataset.ajuste = 'disparoAuto';
  auto.addEventListener('change', () => { ajustes.disparoAuto = auto.checked; cambio(); });
  fila('Disparo automático (táctil)', auto);
  const sac = document.createElement('input');
  sac.type = 'checkbox';
  sac.checked = ajustes.sacudida;
  sac.dataset.ajuste = 'sacudida';
  sac.addEventListener('change', () => { ajustes.sacudida = sac.checked; cambio(); });
  fila('Sacudida de cámara', sac);

  boton.addEventListener('click', (e) => { e.stopPropagation(); panel.hidden = !panel.hidden; });
  // Que tocar el panel no mueva ni dispare nada del juego.
  for (const el of [boton, panel]) for (const t of ['pointerdown', 'pointermove', 'pointerup']) el.addEventListener(t, (e) => e.stopPropagation());
  document.body.append(boton, panel);
  alCambiar(ajustes);
  return ajustes;
}
