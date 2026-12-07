// Terminal de suministros entre oleadas: botón «Comprar» junto a la consola, panel táctil con lo que
// ofrece `sim/economia` (precios y créditos reales) y botón para saltarse la pausa.

import './tienda.css';
import type { Juego } from '../juego/juego';
import {
  MULT_MEJORA, MUNICION_COMPRA, TORRETA, VIDA_BOTIQUIN, type ArticuloId, type DatosArticulo,
} from '../sim/datos/economia';
import { ARMAS, type ArmaId } from '../sim/datos/armas';
import type { MotivoRechazo } from '../sim/economia';

export interface AccionesTienda {
  abrir(): void;
  cerrar(): void;
  comprar(id: ArticuloId): void;
  saltar(): void;
}

const MOTIVOS: Readonly<Record<MotivoRechazo, string>> = {
  sin_creditos: 'Faltan créditos',
  nivel_maximo: 'Al máximo',
  requiere_anterior: 'Antes el nivel anterior',
  ya_comprado: 'Ya lo tienes',
  lejos: 'Acércate a la terminal',
  lleno: 'Al completo',
  sin_uso: 'Sin arma para ella',
  maximo: 'Máximo alcanzado',
};

const coma = (n: number) => n.toLocaleString('es-ES', { maximumFractionDigits: 2 });

/** Qué da cada artículo, en una línea corta. */
function descripcion(a: DatosArticulo, armas: readonly ArmaId[]): string {
  switch (a.tipo) {
    case 'municion': {
      const partes = armas.filter((id) => MUNICION_COMPRA[id]).map((id) => `${id === 'fusil' ? 'Fusil' : 'Escopeta'} +${MUNICION_COMPRA[id]}`);
      return partes.join(' · ') || 'Reserva de las armas';
    }
    case 'botiquin': return `+${VIDA_BOTIQUIN} de vida`;
    case 'mejora': {
      const m = a.mejora!;
      const nombre = m === 'dano' ? 'daño' : m === 'cargador' ? 'cargador' : 'cadencia';
      return `${nombre} ×${coma(MULT_MEJORA[m][a.nivel!])} (todas las armas)`;
    }
    case 'arma': return a.arma === 'escopeta' ? `Corto alcance · ${ARMAS.escopeta.perdigones} remaches por disparo` : ARMAS[a.arma!].nombre;
    case 'torreta': return `Dispara sola · ${TORRETA.municion} disparos`;
    case 'oxigeno': return 'Más tiempo fuera';
  }
}

/** Botón de comprar, botón de saltar la pausa y el panel de la terminal. */
export class Tienda {
  readonly boton: HTMLButtonElement;
  readonly saltar: HTMLButtonElement;
  readonly panel: HTMLElement;
  abierta = false;
  private readonly lista: HTMLElement;
  private readonly creditos: HTMLElement;
  private readonly cuenta: HTMLElement;
  private readonly saltarPanel: HTMLButtonElement;
  private clave = '';

  constructor(private readonly juego: Juego, acc: AccionesTienda) {
    this.boton = document.createElement('button');
    this.boton.id = 'tienda-boton';
    this.boton.innerHTML = 'Comprar<small>Suministros<span class="tecla"> · E</span></small>';
    this.boton.hidden = true;

    this.saltar = document.createElement('button');
    this.saltar.id = 'saltar-pausa';
    this.saltar.textContent = 'Empezar oleada ▶';
    this.saltar.hidden = true;

    this.panel = document.createElement('div');
    this.panel.id = 'tienda';
    this.panel.hidden = true;
    this.panel.innerHTML = `
      <div class="cabecera">
        <h2>SUMINISTROS</h2>
        <span class="cr" data-creditos></span>
        <button class="cerrar" data-cerrar aria-label="Cerrar">✕</button>
      </div>
      <div class="lista" data-lista></div>
      <div class="pie"><span data-cuenta></span><button class="saltar" data-saltar>Empezar oleada ▶</button></div>`;
    this.lista = this.panel.querySelector('[data-lista]') as HTMLElement;
    this.creditos = this.panel.querySelector('[data-creditos]') as HTMLElement;
    this.cuenta = this.panel.querySelector('[data-cuenta]') as HTMLElement;
    this.saltarPanel = this.panel.querySelector('[data-saltar]') as HTMLButtonElement;

    for (const el of [this.boton, this.saltar, this.panel]) {
      // Tocar la tienda no llega al lienzo (no gira la vista ni crea el joystick).
      for (const t of ['pointerdown', 'pointermove', 'pointerup', 'touchstart', 'mousedown']) el.addEventListener(t, (e) => e.stopPropagation());
    }
    this.boton.addEventListener('click', (e) => { e.stopPropagation(); acc.abrir(); });
    this.saltar.addEventListener('click', (e) => { e.stopPropagation(); acc.saltar(); });
    this.saltarPanel.addEventListener('click', (e) => { e.stopPropagation(); acc.saltar(); });
    (this.panel.querySelector('[data-cerrar]') as HTMLElement).addEventListener('click', (e) => { e.stopPropagation(); acc.cerrar(); });
    this.lista.addEventListener('click', (e) => {
      e.stopPropagation();
      const b = (e.target as HTMLElement).closest<HTMLButtonElement>('button[data-articulo]');
      if (b && !b.disabled) acc.comprar(b.dataset.articulo as ArticuloId);
    });
    document.body.append(this.boton, this.saltar, this.panel);
  }

  /** Cada fotograma: qué botones se ven y el contenido del panel (solo toca el DOM si cambia). */
  actualizar(): void {
    const j = this.juego;
    const p = j.partida;
    const disponible = j.tiendaDisponible;
    if (this.abierta && !disponible) this.abierta = false;
    this.boton.hidden = !disponible || this.abierta;
    this.panel.hidden = !this.abierta;
    const saltable = j.fase === 'jugando' && j.pausaSaltable;
    this.saltar.hidden = !saltable || this.abierta;
    if (!this.abierta || !p) {
      this.clave = '';
      return;
    }
    const est = p.estado();
    const lineas = p.catalogo();
    const segundos = saltable ? Math.ceil(est.restante) : -1;
    const clave = JSON.stringify([est.creditos, segundos, lineas.map((l) => [l.articulo.id, l.motivo]), p.arsenal.llevadas]);
    if (clave === this.clave) return;
    this.clave = clave;
    this.creditos.textContent = `${est.creditos} CR`;
    this.cuenta.textContent = segundos >= 0 ? `Oleada ${est.oleada + 1} en ${segundos} s` : '';
    this.saltarPanel.hidden = !saltable;
    this.lista.innerHTML = lineas.map(({ articulo: a, motivo }) => `
      <button class="articulo${motivo ? ' no' : ''}" data-articulo="${a.id}" ${motivo ? 'disabled' : ''}>
        <span class="nombre">${a.nombre}</span>
        <span class="desc">${descripcion(a, p.arsenal.llevadas)}</span>
        <span class="precio">${a.precio} CR${motivo ? ` · <em>${MOTIVOS[motivo]}</em>` : ''}</span>
      </button>`).join('');
  }
}
