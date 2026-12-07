import estacion from './nivel/estacion.json';
import type { DatosNivel } from './nivel/tipos';
import { validarNivel } from './nivel/validar';
import { Mundo } from './fisica/mundo';
import { Jugador } from './jugador/jugador';
import { EntradaJugador } from './entrada/entrada';
import { instalarTecladoRaton } from './entrada/teclado';
import { hayTactil, Tactil } from './entrada/tactil';
import { instalarAjustes } from './entrada/ajustes';
import type { Ajustes } from './entrada/sensibilidad';
import { Vista } from './vista/vista';
import { leerNivel } from './vista/calidad';
import { pantallaCarga } from './vista/carga';
import { PasoFijo } from './sim/pasofijo';
import { EntradaCombate } from './entrada/combate';
import { instalarCombate } from './juego/montaje';
import { instalarLab } from './lab';

const params = new URLSearchParams(location.search);
const captura = params.has('capture');
if (params.has('shot')) document.documentElement.classList.add('shot');

const datos = estacion as unknown as DatosNivel;
const problemas = validarNivel(datos);
if (problemas.length) throw new Error('Nivel inválido: ' + problemas.join('; '));

const lienzo = document.getElementById('lienzo') as HTMLCanvasElement;
const marcadorFps = document.getElementById('fps') as HTMLElement;
// El contador tapaba los créditos del HUD: solo con `?fps` (y abajo a la izquierda, ver index.html).
marcadorFps.hidden = !params.has('fps');

const fovParam = Number(params.get('fov'));
const vista = new Vista(lienzo, {
  calidad: leerNivel(params.get('calidad')) ?? 'alto',
  fovH: fovParam > 20 && fovParam < 140 ? fovParam : undefined,
  fija: captura,
});
const carga = pantallaCarga();
const [mundo] = await Promise.all([
  Mundo.crear(datos),
  vista.cargarNivel(datos, import.meta.env.BASE_URL + 'nivel/', (f, t) => carga.progreso(f, t)).catch((e) => {
    carga.error('No se pudo cargar la estación: ' + (e instanceof Error ? e.message : String(e)));
    throw e;
  }),
]);
carga.ocultar();
const jugador = new Jugador(mundo.crearCapsula(datos.inicio.pos));
const entrada = new EntradaJugador();
const combate = new EntradaCombate();
const ajustes: Ajustes = instalarAjustes((a) => { jugador.balanceo = a.balanceo; });
instalarTecladoRaton(entrada, lienzo, () => ajustes, combate);
// La partida (simulación, HUD, pantallas y vista provisional) vive en `juego/montaje.ts`.
let friccion = () => 1;
// Táctil y teclado conviven: el táctil solo se activa si el dispositivo tiene pantalla táctil.
const tactil = hayTactil() || params.has('tactil')
  ? new Tactil(entrada, lienzo, () => ajustes, { combate, friccion: () => friccion() })
  : null;
const bucle = new PasoFijo();

function reiniciar(): void {
  jugador.teletransportar(...datos.inicio.pos);
  entrada.yaw = datos.inicio.yaw;
  entrada.pitch = 0;
  entrada.soltarTodo();
  tactil?.soltarTodo();
  jugador.yaw = entrada.yaw;
  jugador.pitch = 0;
  combate.soltarTodo();
  bucle.reiniciar();
}
reiniciar();

const combateJuego = instalarCombate({
  datos, vista, jugador, entrada, combate, lienzo, captura,
  tactil: tactil !== null,
  ajustes: () => ajustes,
  reiniciarJugador: reiniciar,
});
friccion = combateJuego.friccion;

let fps = 0;
/** Segundos de juego: animan luces y polvo (con `?capture` solo avanza con `lab.step`). */
let tiempo = 0;

/** Avanza la simulación `dt` segundos con paso fijo. */
function avanzar(dt: number): void {
  tiempo += dt;
  bucle.avanzar(dt, (paso) => {
    if (combateJuego.mueveJugador()) jugador.paso(paso, entrada);
    combateJuego.paso(paso);
  });
}

function dibujar(): void {
  combateJuego.dibujar(tiempo);
  // La sacudida solo mueve la cámara dibujada; la mira de la simulación sigue con yaw y pitch del jugador.
  vista.render(combateJuego.camara({ pos: jugador.ojos, yaw: jugador.yaw, pitch: jugador.pitch }), tiempo);
}

// Linterna: tecla F o botón en pantalla.
const botonLinterna = document.createElement('button');
botonLinterna.id = 'linterna-boton';
// icono en SVG: no depende de que el sistema tenga fuente de emojis
botonLinterna.innerHTML = '<svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round"><path d="M7 3h10v4l-3 4v10h-4V11L7 7z"/><path d="M12 14v2"/></svg>';
botonLinterna.setAttribute('aria-label', 'Linterna');
botonLinterna.setAttribute('aria-pressed', 'false');
function linterna(on: boolean): void {
  vista.linterna(on);
  botonLinterna.setAttribute('aria-pressed', String(on));
}
botonLinterna.addEventListener('click', (e) => { e.stopPropagation(); linterna(!vista.linterna()); });
for (const t of ['pointerdown', 'pointermove', 'pointerup']) botonLinterna.addEventListener(t, (e) => e.stopPropagation());
document.body.append(botonLinterna);
addEventListener('keydown', (e) => { if (e.code === 'KeyF' && !e.repeat) linterna(!vista.linterna()); });

if (captura) {
  // Reloj manual: nada avanza hasta que `window.lab.step` lo pide.
  instalarLab({ jugador, entrada, tactil, vista, avanzar, dibujar, reiniciar: combateJuego.reiniciarTodo, linterna, fps: () => fps, combate: combateJuego });
  dibujar();
} else {
  let t0 = performance.now();
  let acum = 0, cuadros = 0;
  const marco = (t: number) => {
    const dt = Math.min((t - t0) / 1000, 0.25);
    t0 = t;
    avanzar(dt);
    dibujar();
    vista.cuadro(dt);
    acum += dt; cuadros++;
    if (acum >= 0.5) {
      fps = cuadros / acum;
      if (!marcadorFps.hidden) {
        const i = vista.info();
        marcadorFps.textContent = `${fps.toFixed(0)} fps · ${i.llamadas} dib · ${i.triangulos} tri · ${vista.calidad()}`;
      }
      acum = 0; cuadros = 0;
    }
    requestAnimationFrame(marco);
  };
  instalarLab({ jugador, entrada, tactil, vista, avanzar, dibujar, reiniciar: combateJuego.reiniciarTodo, linterna, fps: () => fps, combate: combateJuego });
  // `?diag`: en lugar de jugar, mide el rendimiento por fases en este dispositivo y muestra una tabla.
  if (params.has('diag')) void import('./diag').then((m) => m.diagnostico({ vista, avanzar, dibujar }));
  else requestAnimationFrame(marco);
}
