import * as THREE from 'three';
import type { EntradaJugador } from './entrada/entrada';
import type { Tactil, TipoToque } from './entrada/tactil';
import type { Jugador } from './jugador/jugador';
import type { Vista } from './vista/vista';
import type { NivelCalidad } from './vista/calidad';
import type { EstadoNivel } from './vista/nivel';
import type { EstadoArmaVista } from './vista/arma';
import type { EstadoReptadores } from './vista/enemigos/reptadores';
import type { EstadoEscupidores } from './vista/enemigos/escupidores';
import type { EstadoColosos } from './vista/enemigos/colosos';
import type { CombateMontado, ResumenPartida } from './juego/montaje';
import type { ArmaId } from './sim/datos/armas';
import type { TipoEnemigo } from './sim/datos/enemigos';
import type { DatosOleada } from './sim/datos/oleadas';
import type { ArticuloId } from './sim/datos/economia';
import type { CompraPartida } from './sim/partida';
import type { EstadoProyectiles } from './vista/proyectiles';

export interface EstadoLab {
  pos: [number, number, number];
  yaw: number;
  pitch: number;
  ojos: [number, number, number];
  enSuelo: boolean;
  agachado: boolean;
  corriendo: boolean;
  /** Velocidad horizontal real, m/s. */
  vel: number;
  /** Entrada de movimiento que ve el jugador (suma de todas las fuentes). */
  mover: { x: number; z: number };
  /** Llamadas de dibujo y triángulos del fotograma entero (sombras y posprocesado incluidos). */
  drawCalls: number;
  triangulos: number;
  /** Solo la pasada principal de la escena. */
  drawCallsEscena: number;
  triangulosEscena: number;
  fps: number;
  calidad: NivelCalidad;
  /** Escalón de la calidad adaptativa (0 = alto). */
  escalon: number;
  linterna: boolean;
}

export interface Lab {
  ready: boolean;
  step(dt: number, n: number, render?: boolean): void;
  look(yaw: number, pitch: number): void;
  move(x: number, z: number): void;
  jump(): void;
  crouch(activo: boolean): void;
  run(activo: boolean): void;
  /** Simula un puntero táctil en píxeles CSS. Devuelve false si no hay controles táctiles. */
  touch(tipo: TipoToque, id: number, x: number, y: number): boolean;
  teleport(x: number, y: number, z: number): void;
  reset(): void;
  state(): EstadoLab;
  /** Fija el nivel de calidad (y lo devuelve); sin argumento solo lo consulta. */
  calidad(nivel?: NivelCalidad): NivelCalidad;
  linterna(on: boolean): boolean;
  /** Qué se ha cargado del nivel: mallas, materiales, lightmap, sondas, texturas que fallaron. */
  nivel(): EstadoNivel;
  /** Ajuste fino de la imagen (ver `Vista.ajuste`); sin valor solo lo consulta. */
  ajuste(nombre: string, valor?: number): number | null;

  // Combate.
  /** Estado resumido de la partida (fase `paseo` si no hay ninguna). */
  partida(): ResumenPartida;
  /** Empieza una partida nueva. `sinOleadas`: el director no lanza drones (pruebas). */
  empezar(op?: { sinOleadas?: boolean }): ResumenPartida;
  /** Mantiene (true) o suelta (false) el gatillo. */
  disparar(on: boolean): void;
  recargar(): void;
  /** Arma por número (1-3, como las teclas) o por id. */
  arma(n: number | ArmaId): void;
  /** Pone un dron con los pies en (x, y, z); empieza una partida sin oleadas si no la hay. */
  aparecer(tipo: TipoEnemigo, x: number, y: number, z: number): boolean;
  invulnerable(on: boolean): void;
  /** Gira la mira hacia un punto desde los ojos. */
  apuntarA(x: number, y: number, z: number): { yaw: number; pitch: number };
  /** Empieza una partida con una tabla de oleadas propia (pruebas). */
  empezarOleadas(oleadas: DatosOleada[]): ResumenPartida;
  /** Abre (true) o cierra (false) la tienda; solo se abre entre oleadas junto a la terminal. */
  tienda(on: boolean): ResumenPartida;
  /** Compra un artículo en la terminal. */
  comprar(id: ArticuloId): CompraPartida;
  /** Artículos a la venta: id, precio y motivo por el que no se puede comprar (null si se puede). */
  catalogo(): { id: ArticuloId; precio: number; motivo: string | null }[];
  /** Salta la pausa entre oleadas. */
  saltarPausa(): boolean;
  /** Pausa (true) o reanuda (false) la partida. */
  pausar(on: boolean): ResumenPartida;
  /** Arma en primera persona: carga, encuadre, retroceso, fogonazo, recarga, contador y luz. */
  armaVista(): EstadoArmaVista & { llamadas: number; triangulosDibujados: number };
  /** Reptadores con su modelo: carga, drones dibujados, pies, coste y luz. */
  reptadores(): EstadoReptadores & { provisionalOculto: boolean };
  /** Ajuste fino del material de los reptadores (`especular`, `difuso`, `luzRoja`, `halo`). */
  ajusteReptador(nombre: string, valor?: number): number | null;
  /**
   * `n` pasos de 1/60 s animando los reptadores en cada uno pero sin dibujar (con swiftshader cada
   * fotograma dibujado cuesta segundos). Devuelve lo peor medido: deslizamiento de un pie apoyado
   * entre pasos, distancia pie-apoyo, pies apoyados y milisegundos de CPU de la animación.
   */
  pasosReptadores(n: number): { deslizamiento: number; errorPies: number; apoyadosMin: number; apoyadosMax: number; msMedia: number; msMax: number };
  /** Escupidores con su modelo: carga, drones, pies, depósito, retroceso, proyectil y coste. */
  escupidores(): EstadoEscupidores & { provisionalOculto: boolean };
  /** Colosos con su modelo: carga, drones, pies, núcleo, golpe y sacudidas. */
  colosos(): EstadoColosos & { provisionalOculto: boolean };
  /**
   * Como `pasosReptadores`, pero animando los tres tipos en cada paso (sin dibujar). Devuelve lo peor
   * de cada tipo y la suma de milisegundos de CPU de las tres animaciones.
   */
  pasosEnemigos(n: number): Record<'reptador' | 'escupidor' | 'coloso', MedidaPasos> & { msMedia: number; msMax: number };
  /** Daña un dron vivo (pruebas). `espalda`: el impacto llega por detrás (punto débil del coloso). */
  danar(id: number, cantidad: number, espalda?: boolean): boolean;
  /** Punto del mundo en píxeles CSS con la última cámara dibujada (null si queda detrás). */
  proyectar(x: number, y: number, z: number): [number, number] | null;
  /** Sacudida (0-1) que notaría la cámara ahora por las pisadas y golpes de los colosos. */
  sacudida(): number;

  // Pulido de combate (H2.8).
  /** Proyectiles del escupidor dibujados: glóbulos (y su radio), estelas, manchas y anillo del área. */
  proyectiles(): EstadoProyectiles;
  /** Impulso de sacudida de cámara (0-1), como el de un golpe; sin dirección, una al azar. */
  sacudir(fuerza: number): void;
  /**
   * Cámara dibujada (con la sacudida) frente a la de la simulación: ojos, yaw y pitch del jugador.
   * `magnitud`: desplazamiento + alabeo del muelle ahora; `activa`: el ajuste está encendido.
   */
  camara(): { dibujada: { pos: [number, number, number]; yaw: number; pitch: number; alabeo: number }; ojos: [number, number, number]; yaw: number; pitch: number; activa: boolean; magnitud: number; impulsos: number };
  /** Reparto del director: `n` apariciones de `tipo` con semilla; zona, radio libre y si el punto admite al tipo. */
  probarApariciones(tipo: TipoEnemigo, n: number, semilla: number): { zona: string; radioLibre: number; admite: boolean }[];
}

export interface MedidaPasos { deslizamiento: number; errorPies: number; apoyadosMin: number; apoyadosMax: number; msMedia: number; msMax: number; peorPie: string }

declare global {
  interface Window { lab: Lab }
}

interface Deps {
  jugador: Jugador;
  entrada: EntradaJugador;
  tactil: Tactil | null;
  vista: Vista;
  avanzar(dt: number): void;
  dibujar(): void;
  reiniciar(): void;
  linterna(on: boolean): void;
  fps(): number;
  combate: CombateMontado;
}

/** Ganchos de prueba. `move`: x +1 derecha, z +1 adelante. */
export function instalarLab(d: Deps): void {
  window.lab = {
    ready: true,
    step(dt, n, render = true) {
      for (let i = 0; i < n; i++) d.avanzar(dt);
      if (render) d.dibujar();
    },
    look(yaw, pitch) {
      d.entrada.yaw = yaw;
      d.entrada.pitch = pitch;
      d.jugador.yaw = yaw;
      d.jugador.pitch = pitch;
    },
    move(x, z) {
      d.entrada.manual.x = x;
      d.entrada.manual.z = z;
    },
    jump() {
      d.entrada.pedirSalto();
    },
    crouch(activo) {
      d.entrada.manual.agachar = activo;
    },
    run(activo) {
      d.entrada.manual.correr = activo;
    },
    touch(tipo, id, x, y) {
      if (!d.tactil) return false;
      d.tactil.toque(tipo, id, x, y);
      return true;
    },
    teleport(x, y, z) {
      d.jugador.teletransportar(x, y, z);
    },
    reset() {
      d.reiniciar();
    },
    state() {
      const i = d.vista.info();
      return {
        pos: d.jugador.pos,
        yaw: d.jugador.yaw,
        pitch: d.jugador.pitch,
        ojos: d.jugador.ojos,
        enSuelo: d.jugador.enSuelo,
        agachado: d.jugador.agachado,
        corriendo: d.jugador.corriendo,
        vel: d.jugador.vel,
        mover: d.entrada.mover,
        drawCalls: i.llamadas,
        triangulos: i.triangulos,
        drawCallsEscena: i.llamadasEscena,
        triangulosEscena: i.triangulosEscena,
        fps: d.fps(),
        calidad: d.vista.calidad(),
        escalon: d.vista.escalon,
        linterna: d.vista.linterna(),
      };
    },
    calidad(nivel) {
      return d.vista.calidad(nivel);
    },
    linterna(on) {
      d.linterna(on);
      return d.vista.linterna();
    },
    nivel() {
      return d.vista.estadoNivel();
    },
    ajuste(nombre, valor) {
      return d.vista.ajuste(nombre, valor);
    },
    partida() {
      return d.combate.resumen();
    },
    empezar(op) {
      d.combate.empezar(op);
      return d.combate.resumen();
    },
    disparar(on) {
      d.combate.controles.manual = on;
    },
    recargar() {
      d.combate.controles.pedirRecarga();
    },
    arma(n) {
      d.combate.arma(n);
    },
    aparecer(tipo, x, y, z) {
      return d.combate.aparecer(tipo, [x, y, z]);
    },
    invulnerable(on) {
      d.combate.juego.invulnerable = on;
    },
    apuntarA(x, y, z) {
      return d.combate.apuntarA([x, y, z]);
    },
    empezarOleadas(oleadas) {
      d.combate.empezar({ oleadas });
      return d.combate.resumen();
    },
    tienda(on) {
      d.combate.tienda(on);
      return d.combate.resumen();
    },
    comprar(id) {
      return d.combate.comprar(id);
    },
    catalogo() {
      const p = d.combate.juego.partida;
      return p ? p.catalogo().map((l) => ({ id: l.articulo.id, precio: l.articulo.precio, motivo: l.motivo })) : [];
    },
    saltarPausa() {
      return d.combate.saltarPausa();
    },
    pausar(on) {
      d.combate.pausar(on);
      return d.combate.resumen();
    },
    armaVista() {
      const i = d.vista.info();
      return { ...d.combate.armaVista.estado(), llamadas: i.llamadasArma, triangulosDibujados: i.triangulosArma };
    },
    reptadores() {
      return { ...d.combate.reptadores.estado(), provisionalOculto: d.combate.provisional.ocultar.has('reptador') };
    },
    ajusteReptador(nombre, valor) {
      return d.combate.reptadores.ajuste(nombre, valor);
    },
    pasosReptadores(n) {
      const r = d.combate.reptadores;
      const cam = new THREE.PerspectiveCamera();
      cam.rotation.order = 'YXZ';
      let t = r.ultimoTiempo;
      const res = { deslizamiento: 0, errorPies: 0, apoyadosMin: Infinity, apoyadosMax: 0, msMedia: 0, msMax: 0 };
      for (let i = 0; i < n; i++) {
        d.avanzar(1 / 60);
        t += 1 / 60;
        d.combate.dibujar(t);
        cam.position.set(...d.jugador.ojos);
        cam.rotation.set(d.jugador.pitch, d.jugador.yaw, 0);
        cam.updateMatrixWorld();
        r.actualizar(cam, t);
        const e = r.estado();
        res.deslizamiento = Math.max(res.deslizamiento, e.deslizamiento);
        res.errorPies = Math.max(res.errorPies, e.errorPies);
        res.apoyadosMin = Math.min(res.apoyadosMin, e.apoyados);
        res.apoyadosMax = Math.max(res.apoyadosMax, e.apoyados);
        res.msMedia += e.ms / n;
        res.msMax = Math.max(res.msMax, e.ms);
      }
      return res;
    },
    escupidores() {
      return { ...d.combate.escupidores.estado(), provisionalOculto: d.combate.provisional.ocultar.has('escupidor') };
    },
    colosos() {
      return { ...d.combate.colosos.estado(), provisionalOculto: d.combate.provisional.ocultar.has('coloso') };
    },
    pasosEnemigos(n) {
      const c = d.combate;
      const vistas = { reptador: c.reptadores, escupidor: c.escupidores, coloso: c.colosos } as const;
      const cam = new THREE.PerspectiveCamera();
      cam.rotation.order = 'YXZ';
      let t = Math.max(c.reptadores.ultimoTiempo, c.escupidores.ultimoTiempo, c.colosos.ultimoTiempo);
      const nueva = (): MedidaPasos => ({ deslizamiento: 0, errorPies: 0, apoyadosMin: Infinity, apoyadosMax: 0, msMedia: 0, msMax: 0, peorPie: '' });
      const res = { reptador: nueva(), escupidor: nueva(), coloso: nueva(), msMedia: 0, msMax: 0 };
      for (let i = 0; i < n; i++) {
        d.avanzar(1 / 60);
        t += 1 / 60;
        c.dibujar(t);
        cam.position.set(...d.jugador.ojos);
        cam.rotation.set(d.jugador.pitch, d.jugador.yaw, 0);
        cam.updateMatrixWorld();
        let ms = 0;
        for (const k of ['escupidor', 'coloso', 'reptador'] as const) {
          vistas[k].actualizar(cam, t);
          const e = vistas[k].estado();
          const r = res[k];
          if (e.errorPies > r.errorPies) r.peorPie = e.peorPie;
          r.deslizamiento = Math.max(r.deslizamiento, e.deslizamiento);
          r.errorPies = Math.max(r.errorPies, e.errorPies);
          r.apoyadosMin = Math.min(r.apoyadosMin, e.apoyados);
          r.apoyadosMax = Math.max(r.apoyadosMax, e.apoyados);
          r.msMedia += e.ms / n;
          r.msMax = Math.max(r.msMax, e.ms);
          ms += e.ms;
        }
        res.msMedia += ms / n;
        res.msMax = Math.max(res.msMax, ms);
      }
      return res;
    },
    danar(id, cantidad, espalda = false) {
      return d.combate.danar(id, cantidad, espalda);
    },
    proyectar(x, y, z) {
      return d.combate.proyectar([x, y, z]);
    },
    sacudida() {
      return d.combate.colosos.sacudidaEn(d.jugador.ojos);
    },
    proyectiles() {
      return d.combate.proyectiles.estado();
    },
    sacudir(fuerza) {
      d.combate.sacudida.impulso(fuerza);
    },
    camara() {
      const s = d.combate.sacudida;
      return {
        dibujada: d.combate.camaraDibujada(), ojos: d.jugador.ojos, yaw: d.jugador.yaw, pitch: d.jugador.pitch,
        activa: s.activa, magnitud: s.magnitud, impulsos: s.impulsos,
      };
    },
    probarApariciones(tipo, n, semilla) {
      return d.combate.probarApariciones(tipo, n, semilla);
    },
  };
}
