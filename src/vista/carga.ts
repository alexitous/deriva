// Pantalla de carga con barra de progreso (elementos #carga en index.html).

export interface PantallaCarga {
  progreso(fraccion: number, texto: string): void;
  error(texto: string): void;
  ocultar(): void;
}

export function pantallaCarga(): PantallaCarga {
  const caja = document.getElementById('carga');
  const barra = document.getElementById('carga-barra');
  const texto = document.getElementById('carga-texto');
  let maximo = 0;
  return {
    progreso(f, t) {
      maximo = Math.max(maximo, Math.min(1, f)); // la barra nunca retrocede
      if (barra) barra.style.width = `${(maximo * 100).toFixed(1)}%`;
      if (texto) texto.textContent = `Cargando estación… ${Math.round(maximo * 100)} %`;
      if (caja) caja.dataset.ultimo = t;
    },
    error(t) {
      if (texto) texto.textContent = t;
      caja?.classList.add('error');
    },
    ocultar() {
      caja?.classList.add('oculta');
      setTimeout(() => caja?.remove(), 600);
    },
  };
}
