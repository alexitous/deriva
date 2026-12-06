import './hud.css';
import type { Juego } from '../juego/juego';

export interface AccionesPantallas {
  empezar(): void;
  continuar(): void;
  pausar(): void;
  /** Vuelve al paseo sin partida. */
  abandonar(): void;
}

/** Que tocar una pantalla no llegue al lienzo ni a los controles del juego. */
function aislar(el: HTMLElement): void {
  for (const t of ['pointerdown', 'pointermove', 'pointerup', 'touchstart']) el.addEventListener(t, (e) => e.stopPropagation());
}

const formato = (n: number) => Math.round(n).toLocaleString('es-ES');
const reloj = (s: number) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}`;

/** Pantallas de inicio («Tocar para empezar»), pausa y fin de partida, y el botón de pausa. */
export class Pantallas {
  readonly inicio: HTMLElement;
  readonly pausa: HTMLElement;
  readonly fin: HTMLElement;
  readonly botonPausa: HTMLButtonElement;
  private faseVista = '';
  /** Mostrar la pantalla de inicio en el paseo (no con `?capture`: el paseo se prueba sin ella). */
  mostrarInicio = true;

  constructor(private readonly juego: Juego, acc: AccionesPantallas) {
    this.inicio = document.createElement('div');
    this.inicio.className = 'pantalla inicio';
    this.inicio.id = 'pantalla-inicio';
    this.inicio.innerHTML = `
      <h1>DERIVA</h1>
      <div class="pulso">TOCAR PARA EMPEZAR</div>
      <div class="marca" data-mejor></div>`;
    this.inicio.addEventListener('click', () => acc.empezar());

    this.pausa = document.createElement('div');
    this.pausa.className = 'pantalla pausa';
    this.pausa.id = 'pantalla-pausa';
    this.pausa.innerHTML = `
      <h2>PAUSA</h2>
      <div class="botones">
        <button data-accion="continuar">Continuar</button>
        <button data-accion="reiniciar">Reiniciar</button>
        <button data-accion="abandonar">Abandonar</button>
      </div>`;

    this.fin = document.createElement('div');
    this.fin.className = 'pantalla fin';
    this.fin.id = 'pantalla-fin';
    this.fin.innerHTML = `
      <h2 data-titulo></h2>
      <div class="datos" data-datos></div>
      <div class="marca" data-marca></div>
      <div class="botones"><button id="reintentar" data-accion="reiniciar">Reintentar</button></div>`;

    this.botonPausa = document.createElement('button');
    this.botonPausa.id = 'pausa-boton';
    this.botonPausa.setAttribute('aria-label', 'Pausa');
    this.botonPausa.innerHTML = '<svg viewBox="0 0 24 24" width="18" height="18" fill="currentColor"><rect x="6" y="5" width="4" height="14"/><rect x="14" y="5" width="4" height="14"/></svg>';
    this.botonPausa.addEventListener('click', (e) => { e.stopPropagation(); acc.pausar(); });

    for (const el of [this.inicio, this.pausa, this.fin, this.botonPausa]) {
      aislar(el);
      if (el !== this.botonPausa) el.hidden = true;
    }
    for (const b of [...this.pausa.querySelectorAll('button'), ...this.fin.querySelectorAll('button')]) {
      b.addEventListener('click', (e) => {
        e.stopPropagation();
        const a = (b as HTMLElement).dataset.accion;
        if (a === 'continuar') acc.continuar();
        else if (a === 'reiniciar') acc.empezar();
        else if (a === 'abandonar') acc.abandonar();
      });
    }
    this.botonPausa.hidden = true;
    document.body.append(this.inicio, this.pausa, this.fin, this.botonPausa);
  }

  /** Muestra la pantalla que toca según la fase del juego. Barato si no cambia nada. */
  actualizar(): void {
    const j = this.juego;
    const clave = `${j.fase}|${this.mostrarInicio}`;
    if (clave === this.faseVista) return;
    this.faseVista = clave;
    this.inicio.hidden = !(j.fase === 'paseo' && this.mostrarInicio);
    this.pausa.hidden = j.fase !== 'pausa';
    this.fin.hidden = j.fase !== 'fin';
    this.botonPausa.hidden = j.fase !== 'jugando';
    if (!this.inicio.hidden) {
      const m = j.mejor;
      (this.inicio.querySelector('[data-mejor]') as HTMLElement).textContent = m > 0 ? `MEJOR MARCA ${formato(m)}` : '';
    }
    if (!this.fin.hidden && j.resultado) {
      const r = j.resultado;
      this.fin.classList.toggle('victoria', r.victoria);
      this.fin.classList.toggle('derrota', !r.victoria);
      (this.fin.querySelector('[data-titulo]') as HTMLElement).textContent = r.victoria ? 'ESTACIÓN ASEGURADA' : 'SEÑAL PERDIDA';
      (this.fin.querySelector('[data-datos]') as HTMLElement).innerHTML =
        `PUNTUACIÓN<br><b data-puntuacion>${formato(r.puntuacion)}</b><br>` +
        `OLEADA ${r.oleada} · ${reloj(r.tiempo)} · MEJOR MARCA <span data-mejor>${formato(r.mejor)}</span>`;
      (this.fin.querySelector('[data-marca]') as HTMLElement).textContent = r.nuevaMarca ? '¡NUEVA MEJOR MARCA!' : '';
    }
  }
}
