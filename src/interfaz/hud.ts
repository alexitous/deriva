import './hud.css';
import type { Juego, EventoJuego } from '../juego/juego';
import type { Flecha } from './senales';

/** Segundos que dura cada efecto del HUD (en tiempo de juego, para que `?capture` los reproduzca). */
const T_IMPACTO = 0.16;
const T_DANO = 0.9;
const T_AVISO = 2.6;
/** Aviso pequeño de recogida o compra. */
const T_RECOGIDA = 1.8;
const N_DANOS = 4;
/** Número de daño en el punto débil: dura, y suma los golpes que llegan dentro de esta ventana, s. */
const T_DANO_DEBIL = 0.8;
const VENTANA_DEBIL = 0.3;
/** Fracción del cargador por debajo de la cual se avisa de recargar. */
const CARGADOR_BAJO = 0.25;

const $ = <T extends HTMLElement>(raiz: HTMLElement, sel: string) => raiz.querySelector(sel) as T;

/** HUD de combate en DOM. Lee el estado de la partida en cada fotograma. */
export class Hud {
  readonly raiz: HTMLElement;
  private readonly mira: HTMLElement;
  private readonly trazos: HTMLElement[];
  private readonly impacto: HTMLElement;
  private readonly danos: HTMLElement[];
  private readonly sangre: HTMLElement;
  private readonly vida: HTMLElement;
  private readonly vidaBarra: HTMLElement;
  private readonly vidaNum: HTMLElement;
  private readonly municion: HTMLElement;
  private readonly arma: HTMLElement;
  private readonly cargador: HTMLElement;
  private readonly reserva: HTMLElement;
  private readonly oleadaTitulo: HTMLElement;
  private readonly oleadaSub: HTMLElement;
  private readonly creditos: HTMLElement;
  private readonly puntos: HTMLElement;
  private readonly aviso: HTMLElement;
  private readonly recogida: HTMLElement;
  private tRecogida = -1e9;
  private readonly recarga: HTMLElement;
  private readonly recargaTexto: HTMLElement;
  private readonly recargaProg: HTMLElement;
  private readonly recargaBarra: HTMLElement;
  private readonly flechaEl: HTMLElement;
  private readonly danoDebil: HTMLElement;
  /** Oculta todo el HUD (la tienda abierta lo tapa). */
  ocultar = false;
  private flechaActual: Flecha | null = null;
  private colosoAvisado = false;
  private tAvisoDebil = -1e9;
  private tDebil = -1e9;
  private sumaDebil = 0;

  private tImpacto = -1e9;
  private bajaImpacto = false;
  private tSangre = -1e9;
  private readonly tDanos: { t: number; angulo: number }[] = [];
  private tAviso = -1e9;
  private readonly cache = new Map<HTMLElement, string>();
  private readonly estilos = new WeakMap<HTMLElement, Record<string, string>>();

  constructor() {
    const r = document.createElement('div');
    r.id = 'hud';
    r.hidden = true;
    r.innerHTML = `
      <div class="sangre"></div>
      <div class="danos">${'<i></i>'.repeat(N_DANOS)}</div>
      <div class="mira"><i class="c"></i><i class="t"></i><i class="b"></i><i class="l"></i><i class="r"></i></div>
      <div class="impacto"></div>
      <div class="dano-debil"></div>
      <div class="flecha"><i></i></div>
      <div class="recarga"><span></span><div class="prog"><b></b></div></div>
      <div class="aviso"></div>
      <div class="recogida"></div>
      <div class="oleada"><div class="titulo"></div><div class="sub"></div></div>
      <div class="marcador"><span class="cr"></span> <span class="puntos tenue"></span></div>
      <div class="inferior">
        <div class="vida"><div class="num"></div><div class="barra"><b></b></div></div>
        <div class="municion"><div class="arma"></div><span class="cargador"></span> <span class="reserva"></span></div>
      </div>`;
    document.body.append(r);
    this.raiz = r;
    this.mira = $(r, '.mira');
    this.trazos = ['.t', '.b', '.l', '.r'].map((s) => $(this.mira, s));
    this.impacto = $(r, '.impacto');
    this.danos = [...r.querySelectorAll<HTMLElement>('.danos i')];
    this.sangre = $(r, '.sangre');
    this.vida = $(r, '.vida');
    this.vidaBarra = $(r, '.vida .barra b');
    this.vidaNum = $(r, '.vida .num');
    this.municion = $(r, '.municion');
    this.arma = $(r, '.municion .arma');
    this.cargador = $(r, '.municion .cargador');
    this.reserva = $(r, '.municion .reserva');
    this.oleadaTitulo = $(r, '.oleada .titulo');
    this.oleadaSub = $(r, '.oleada .sub');
    this.creditos = $(r, '.marcador .cr');
    this.puntos = $(r, '.marcador .puntos');
    this.aviso = $(r, '.aviso');
    this.recogida = $(r, '.recogida');
    this.recarga = $(r, '.recarga');
    this.recargaTexto = $(r, '.recarga span');
    this.recargaProg = $(r, '.recarga .prog');
    this.recargaBarra = $(r, '.recarga .prog b');
    this.flechaEl = $(r, '.flecha');
    this.danoDebil = $(r, '.dano-debil');
  }

  /** Flecha del borde hacia el dron más cercano fuera de cuadro (null: no se muestra). */
  flecha(f: Flecha | null): void {
    this.flechaActual = f;
  }

  /** Se ve la flecha del borde ahora (pruebas). */
  get flechaVisible(): boolean {
    return !this.raiz.hidden && this.flechaActual !== null;
  }

  /** Texto del aviso grande (pruebas). */
  get textoAviso(): string {
    return this.aviso.textContent ?? '';
  }

  /** Borra avisos y marcadores pendientes (partida nueva). */
  limpiar(): void {
    this.tImpacto = this.tSangre = this.tAviso = this.tRecogida = this.tDebil = this.tAvisoDebil = -1e9;
    this.tDanos.length = 0;
    this.colosoAvisado = false;
    this.flechaActual = null;
    this.texto(this.aviso, '');
  }

  /**
   * `escalaMira`: píxeles CSS por unidad de tangente (para la dispersión). `moviendose`:
   * el jugador se desplaza (el arma usa la dispersión de andando).
   */
  actualizar(juego: Juego, eventos: readonly EventoJuego[], tiempo: number, escalaMira: number, moviendose: boolean): void {
    const p = juego.partida;
    const visible = !!p && (juego.fase === 'jugando' || juego.fase === 'pausa') && !this.ocultar;
    if (this.raiz.hidden === visible) this.raiz.hidden = !visible;
    if (!p) return;
    for (const e of eventos) this.evento(e, tiempo);
    if (!visible) return;

    const est = p.estado();
    const arma = p.arsenal.actual;

    // Mira: el hueco es la dispersión actual proyectada en pantalla.
    const hueco = Math.max(4, Math.tan(arma.dispersionActual(moviendose)) * escalaMira) + 3;
    const tr = this.trazos;
    this.estiloNum(tr[0], 'top', -hueco - 8, 'px', 1);
    this.estiloNum(tr[1], 'top', hueco, 'px', 1);
    this.estiloNum(tr[2], 'left', -hueco - 8, 'px', 1);
    this.estiloNum(tr[3], 'left', hueco, 'px', 1);
    this.mira.classList.toggle('fijado', !!p.punteria.objetivo);

    const kImp = (tiempo - this.tImpacto) / T_IMPACTO;
    this.estiloNum(this.impacto, 'opacity', kImp >= 0 && kImp < 1 ? 1 - kImp * kImp : 0, '', 3);
    this.impacto.classList.toggle('baja', this.bajaImpacto);
    // En el núcleo de la espalda: marcador ámbar más grande y el daño en un número pequeño.
    this.impacto.classList.toggle('debil', !this.bajaImpacto && this.tDebil >= this.tImpacto - 1e-9);
    const kD = (tiempo - this.tDebil) / T_DANO_DEBIL;
    if (kD >= 0 && kD < 1) {
      this.texto(this.danoDebil, `−${Math.round(this.sumaDebil)}`);
      this.estiloNum(this.danoDebil, 'opacity', Math.min(1, (1 - kD) * 2.5), '', 3);
      this.estilo(this.danoDebil, 'transform', `translateY(${(-12 * kD).toFixed(1)}px)`);
    } else this.estiloNum(this.danoDebil, 'opacity', 0, '', 3);

    const f = this.flechaActual;
    if (f) {
      this.estilo(this.flechaEl, 'display', 'block');
      this.estilo(this.flechaEl, 'transform', `translate(${f.x.toFixed(1)}px, ${f.y.toFixed(1)}px) rotate(${f.angulo.toFixed(3)}rad)`);
    } else this.estilo(this.flechaEl, 'display', 'none');

    // Daño: arcos hacia el origen de cada golpe y un velo rojo en los bordes.
    for (let i = 0; i < this.danos.length; i++) {
      const el = this.danos[i];
      const d = this.tDanos[i];
      const k = d ? (tiempo - d.t) / T_DANO : 1;
      if (k >= 0 && k < 1) {
        this.estiloNum(el, 'opacity', 1 - k, '', 3);
        this.estiloNum(el, 'transform', d.angulo, 'rad', 4, 'rotate(', ')');
      } else this.estiloNum(el, 'opacity', 0, '', 3);
    }
    const kS = (tiempo - this.tSangre) / 0.5;
    const baja = est.vida / est.vidaMax;
    const velo = Math.max(kS >= 0 && kS < 1 ? 0.8 * (1 - kS) : 0, baja < 0.3 ? 0.35 * (1 - baja / 0.3) : 0);
    this.estiloNum(this.sangre, 'opacity', velo, '', 2);

    this.textoNum(this.vidaNum, Math.ceil(est.vida));
    this.estiloNum(this.vidaBarra, 'width', 100 * baja, '%', 1);
    this.vida.classList.toggle('baja', baja < 0.3);

    this.texto(this.arma, arma.datos.nombre);
    this.textoNum(this.cargador, est.cargador);
    this.texto(this.reserva, est.reserva === Infinity ? '/ ∞' : `/ ${est.reserva}`);
    this.municion.classList.toggle('vacio', est.cargador === 0);

    let aviso = '';
    let alerta = false;
    if (est.recargando) aviso = 'RECARGANDO';
    else if (est.cargador === 0 && est.reserva === 0) { aviso = 'SIN MUNICIÓN · CAMBIA DE ARMA'; alerta = true; }
    else if (est.cargador <= arma.capacidad * CARGADOR_BAJO) { aviso = 'RECARGA'; alerta = true; }
    this.texto(this.recargaTexto, aviso);
    this.recarga.classList.toggle('alerta', alerta);
    this.estilo(this.recargaProg, 'display', est.recargando ? 'block' : 'none');
    if (est.recargando) this.estiloNum(this.recargaBarra, 'width', 100 * arma.progresoRecarga, '%', 0);

    if (est.fase === 'oleada') {
      this.texto(this.oleadaTitulo, `OLEADA ${est.oleada} / ${est.totalOleadas}`);
      const n = est.enemigosVivos + est.enemigosPendientes;
      const obj = juego.objetivoRestante >= 0 ? ` · OBJETIVO EXTERIOR ${Math.ceil(juego.objetivoRestante)} s` : '';
      this.texto(this.oleadaSub, `${n} ${n === 1 ? 'HOSTIL' : 'HOSTILES'}${obj}`);
    } else if (est.fase === 'preparacion' || est.fase === 'pausa') {
      const sig = est.fase === 'preparacion' ? 1 : est.oleada + 1;
      this.texto(this.oleadaTitulo, `OLEADA ${sig} / ${est.totalOleadas}`);
      const n = est.enemigosVivos;
      this.texto(this.oleadaSub, est.restante > 1e6
        ? (n ? `${n} ${n === 1 ? 'HOSTIL' : 'HOSTILES'}` : 'EN ESPERA')
        : `LLEGA EN ${Math.ceil(est.restante)} s`);
    }
    this.texto(this.creditos, `${est.creditos} CR`);
    this.texto(this.puntos, `${est.puntuacion} PTS${est.multiplicador > 1 ? ` ×${est.multiplicador}` : ''}`);

    const kR = (tiempo - this.tRecogida) / T_RECOGIDA;
    this.estiloNum(this.recogida, 'opacity', kR >= 0 && kR < 1 ? Math.min(1, (1 - kR) * 3) : 0, '', 3);

    const kA = (tiempo - this.tAviso) / T_AVISO;
    this.estiloNum(this.aviso, 'opacity', kA >= 0 && kA < 1 ? Math.min(1, (1 - kA) * 4) : 0, '', 3);
  }

  private evento(e: EventoJuego, tiempo: number): void {
    switch (e.tipo) {
      case 'impacto':
        if (e.objetivo) { this.tImpacto = tiempo; this.bajaImpacto = false; }
        break;
      case 'herido':
        if (e.espalda) {
          this.sumaDebil = tiempo - this.tDebil < VENTANA_DEBIL ? this.sumaDebil + e.dano : e.dano;
          this.tDebil = tiempo;
          this.tImpacto = tiempo;
          this.bajaImpacto = false;
        }
        break;
      case 'aparece':
        // La primera vez que entra un coloso se explica cómo se le hace daño.
        if (e.enemigo === 'coloso' && !this.colosoAvisado) {
          this.colosoAvisado = true;
          this.tAvisoDebil = tiempo;
          this.avisar(tiempo, 'PUNTO DÉBIL: ESPALDA', 'RODEA AL COLOSO Y DISPARA AL NÚCLEO', true);
        }
        break;
      case 'muerte':
        this.tImpacto = tiempo;
        this.bajaImpacto = true;
        break;
      case 'jugador_herido':
        this.tSangre = tiempo;
        this.tDanos.unshift({ t: tiempo, angulo: e.angulo });
        this.tDanos.length = Math.min(this.tDanos.length, N_DANOS);
        break;
      case 'partida_inicio':
        this.limpiar();
        this.avisar(tiempo, 'PREPARADO', 'LOS DRONES ESTÁN EN CAMINO');
        break;
      case 'oleada_inicio':
        this.avisar(tiempo, `OLEADA ${e.numero}`, `${e.total} HOSTILES DETECTADOS`);
        break;
      case 'pausa_inicio':
        this.avisar(tiempo, 'OLEADA SUPERADA', `SIGUIENTE EN ${Math.round(e.segundos)} s`);
        break;
      case 'jefe':
        // Si a la vez entra el primer coloso, se deja el aviso del punto débil.
        if (this.tAvisoDebil === tiempo) break;
        this.avisar(tiempo, 'COLOSO DETECTADO', 'ATACA EL PUNTO DÉBIL DE LA ESPALDA', true);
        break;
      case 'objetivo_exterior':
        this.avisar(tiempo, 'OBJETIVO EXTERIOR', 'EQUIPO DE APOYO EN CAMINO');
        break;
      case 'recogida_tomada':
        this.notificar(tiempo, e.clase === 'municion' ? `+${e.cantidad} MUNICIÓN` : `+${e.cantidad} VIDA`, e.clase);
        break;
      case 'compra':
        this.notificar(tiempo, `COMPRADO · −${e.precio} CR`, 'compra');
        break;
      case 'compra_rechazada':
        if (e.motivo === 'sin_creditos') this.notificar(tiempo, 'CRÉDITOS INSUFICIENTES', 'rechazo');
        break;
      case 'objetivo_auto':
        this.avisar(tiempo, 'OBJETIVO CUMPLIDO', 'EL EQUIPO DE APOYO HA SELLADO LA BRECHA');
        break;
    }
  }

  /** Aviso pequeño bajo la mira (recogidas y compras). */
  private notificar(tiempo: number, texto: string, clase: string): void {
    this.tRecogida = tiempo;
    this.recogida.textContent = texto;
    this.recogida.className = `recogida ${clase}`;
  }

  /** Último aviso de recogida o compra (pruebas). */
  get ultimaRecogida(): string {
    return this.recogida.textContent ?? '';
  }

  private avisar(tiempo: number, titulo: string, sub: string, alerta = false): void {
    this.tAviso = tiempo;
    this.aviso.innerHTML = `${titulo}<small>${sub}</small>`;
    this.aviso.classList.toggle('alerta', alerta);
    this.cache.delete(this.aviso);
  }

  /** Número como texto: compara el número (sin componer la cadena) y solo toca el DOM si cambia. */
  private textoNum(el: HTMLElement, n: number): void {
    if (this.nums.get(el) === n) return;
    this.nums.set(el, n);
    this.texto(el, String(n));
  }
  private readonly nums = new Map<HTMLElement, number>();

  /**
   * Estilo numérico redondeado a `dec` decimales: compara el número antes de componer la cadena
   * (`antes` + número + `unidad` + `despues`), así que si no cambia ni reserva memoria ni toca el DOM.
   */
  private estiloNum(el: HTMLElement, prop: string, v: number, unidad: string, dec: number, antes = '', despues = ''): void {
    const f = 10 ** dec;
    const r = Math.round(v * f) / f;
    let prev = this.numsEstilo.get(el);
    if (!prev) this.numsEstilo.set(el, (prev = {}));
    if (prev[prop] === r) return;
    prev[prop] = r;
    this.estilo(el, prop, `${antes}${r}${unidad}${despues}`);
  }
  private readonly numsEstilo = new Map<HTMLElement, Record<string, number>>();

  /** Solo toca el DOM si el valor cambia. */
  private texto(el: HTMLElement, v: string): void {
    if (this.cache.get(el) === v) return;
    this.cache.set(el, v);
    el.textContent = v;
  }

  private estilo(el: HTMLElement, prop: string, v: string): void {
    let prev = this.estilos.get(el);
    if (!prev) this.estilos.set(el, (prev = {}));
    if (prev[prop] === v) return;
    prev[prop] = v;
    el.style.setProperty(prop, v);
  }
}
