import type { Vec3 } from '../../nivel/tipos';
import type { ArmaId } from '../datos/armas';
import {
  ARTICULOS, CATALOGO, DIST_TERMINAL, MUNICION_COMPRA, NIVEL_MAX_MEJORA, TORRETAS_MAX,
  VIDA_BOTIQUIN, MULT_OXIGENO, type ArticuloId, type DatosArticulo, type MejoraId,
} from '../datos/economia';
import type { ColaEventos } from '../tipos';
import type { EventoEconomia, MotivoRechazo } from './eventos';
import { nivelesIniciales, type NivelesMejora } from './mejoras';

/** Lo único que la tienda necesita del marcador (`Marcador` ya lo cumple). */
export interface MarcadorMinimo {
  readonly creditos: number;
  gastar(cantidad: number): boolean;
}

/** Qué hay que hacer en el juego tras una compra. */
export type EfectoCompra =
  | { tipo: 'municion'; porArma: Partial<Record<ArmaId, number>> }
  | { tipo: 'vida'; cantidad: number }
  | { tipo: 'mejora'; mejora: MejoraId; nivel: number; niveles: NivelesMejora }
  | { tipo: 'oxigeno'; multiplicador: number }
  | { tipo: 'arma'; arma: ArmaId }
  | { tipo: 'torreta' };

/** Situación del jugador al comprar. `vida`/`vidaMax` son opcionales (si faltan, no se comprueba). */
export interface ContextoCompra {
  pos: Vec3;
  vida?: number;
  vidaMax?: number;
}

export type ResultadoPuede = { ok: true } | { ok: false; motivo: MotivoRechazo };
export type ResultadoCompra = { ok: true; efecto: EfectoCompra } | { ok: false; motivo: MotivoRechazo };

export interface LineaCatalogo {
  articulo: DatosArticulo;
  /** null si se puede comprar ahora; si no, el motivo. */
  motivo: MotivoRechazo | null;
}

export class Tienda {
  readonly niveles: NivelesMejora = nivelesIniciales();
  readonly armas = new Set<ArmaId>(['pistola']);
  oxigeno = false;
  /** Torretas compradas en total y las que aún no se han colocado. */
  torretasCompradas = 0;
  torretasPendientes = 0;

  constructor(
    private readonly marcador: MarcadorMinimo,
    /** Posiciones de las terminales. */
    private readonly terminales: readonly Vec3[],
    public cola?: ColaEventos<EventoEconomia>,
  ) {}

  /** ¿Hay una terminal a menos de `DIST_TERMINAL` metros? */
  cercaDeTerminal(pos: Vec3): boolean {
    return this.terminales.some((t) => Math.hypot(t[0] - pos[0], t[1] - pos[1], t[2] - pos[2]) < DIST_TERMINAL);
  }

  /** Artículos que siguen disponibles según el estado (sin mejoras ya compradas ni niveles saltados). */
  catalogo(ctx?: ContextoCompra): LineaCatalogo[] {
    return CATALOGO.filter((a) => this.disponible(a)).map((articulo) => ({
      articulo,
      motivo: this.motivo(articulo, ctx),
    }));
  }

  puedeComprar(id: ArticuloId, ctx?: ContextoCompra): ResultadoPuede {
    const m = this.motivo(ARTICULOS[id], ctx);
    return m ? { ok: false, motivo: m } : { ok: true };
  }

  /** Compra: gasta créditos, anota el estado y devuelve el efecto que el juego debe aplicar. */
  comprar(id: ArticuloId, ctx?: ContextoCompra): ResultadoCompra {
    const a = ARTICULOS[id];
    const m = this.motivo(a, ctx);
    if (m) {
      this.cola?.emitir({ tipo: 'compra_rechazada', articulo: id, motivo: m });
      return { ok: false, motivo: m };
    }
    if (!this.marcador.gastar(a.precio)) {
      this.cola?.emitir({ tipo: 'compra_rechazada', articulo: id, motivo: 'sin_creditos' });
      return { ok: false, motivo: 'sin_creditos' };
    }
    const efecto = this.aplicar(a);
    this.cola?.emitir({ tipo: 'compra', articulo: id, precio: a.precio, creditos: this.marcador.creditos });
    return { ok: true, efecto };
  }

  /** El juego llama a esto al colocar una torreta comprada. Devuelve false si no había. */
  usarTorreta(): boolean {
    if (this.torretasPendientes <= 0) return false;
    this.torretasPendientes--;
    return true;
  }

  /** Reinicia el estado para una partida nueva. */
  reiniciar(): void {
    Object.assign(this.niveles, nivelesIniciales());
    this.armas.clear();
    this.armas.add('pistola');
    this.oxigeno = false;
    this.torretasCompradas = 0;
    this.torretasPendientes = 0;
  }

  private disponible(a: DatosArticulo): boolean {
    if (a.tipo === 'mejora') return a.nivel === this.niveles[a.mejora!] + 1;
    if (a.tipo === 'arma') return !this.armas.has(a.arma!);
    if (a.tipo === 'oxigeno') return !this.oxigeno;
    return true;
  }

  private motivo(a: DatosArticulo, ctx?: ContextoCompra): MotivoRechazo | null {
    if (a.tipo === 'mejora') {
      const actual = this.niveles[a.mejora!];
      if (actual >= NIVEL_MAX_MEJORA) return 'nivel_maximo';
      if (a.nivel! <= actual) return 'ya_comprado';
      if (a.nivel! > actual + 1) return 'requiere_anterior'; // no se pueden saltar niveles
    } else if (a.tipo === 'arma') {
      if (this.armas.has(a.arma!)) return 'ya_comprado';
    } else if (a.tipo === 'oxigeno') {
      if (this.oxigeno) return 'ya_comprado';
    } else if (a.tipo === 'torreta') {
      if (this.torretasCompradas >= TORRETAS_MAX) return 'maximo';
    } else if (a.tipo === 'municion') {
      if (![...this.armas].some((id) => MUNICION_COMPRA[id])) return 'sin_uso';
    } else if (a.tipo === 'botiquin') {
      if (ctx?.vida !== undefined && ctx.vidaMax !== undefined && ctx.vida >= ctx.vidaMax) return 'lleno';
    }
    if (ctx && !this.cercaDeTerminal(ctx.pos)) return 'lejos';
    if (!ctx) return 'lejos';
    if (this.marcador.creditos < a.precio) return 'sin_creditos';
    return null;
  }

  private aplicar(a: DatosArticulo): EfectoCompra {
    switch (a.tipo) {
      case 'municion': {
        const porArma: Partial<Record<ArmaId, number>> = {};
        for (const id of this.armas) if (MUNICION_COMPRA[id]) porArma[id] = MUNICION_COMPRA[id];
        return { tipo: 'municion', porArma };
      }
      case 'botiquin':
        return { tipo: 'vida', cantidad: VIDA_BOTIQUIN };
      case 'mejora':
        this.niveles[a.mejora!] = a.nivel!;
        return { tipo: 'mejora', mejora: a.mejora!, nivel: a.nivel!, niveles: { ...this.niveles } };
      case 'oxigeno':
        this.oxigeno = true;
        return { tipo: 'oxigeno', multiplicador: MULT_OXIGENO };
      case 'arma':
        this.armas.add(a.arma!);
        return { tipo: 'arma', arma: a.arma! };
      case 'torreta':
        this.torretasCompradas++;
        this.torretasPendientes++;
        return { tipo: 'torreta' };
    }
  }
}
