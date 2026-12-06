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
import { PasoFijo } from './sim/pasofijo';
import { instalarLab } from './lab';

const params = new URLSearchParams(location.search);
const captura = params.has('capture');
if (params.has('shot')) document.documentElement.classList.add('shot');

const datos = estacion as unknown as DatosNivel;
const problemas = validarNivel(datos);
if (problemas.length) throw new Error('Nivel inválido: ' + problemas.join('; '));

const lienzo = document.getElementById('lienzo') as HTMLCanvasElement;
const marcadorFps = document.getElementById('fps') as HTMLElement;

const vista = new Vista(lienzo);
vista.cargarNivel(datos);
const mundo = await Mundo.crear(datos);
const jugador = new Jugador(mundo.crearCapsula(datos.inicio.pos));
const entrada = new EntradaJugador();
const ajustes: Ajustes = instalarAjustes((a) => { jugador.balanceo = a.balanceo; });
instalarTecladoRaton(entrada, lienzo, () => ajustes);
// Táctil y teclado conviven: el táctil solo se activa si el dispositivo tiene pantalla táctil.
const tactil = hayTactil() || params.has('tactil') ? new Tactil(entrada, lienzo, () => ajustes) : null;
const bucle = new PasoFijo();

function reiniciar(): void {
  jugador.teletransportar(...datos.inicio.pos);
  entrada.yaw = datos.inicio.yaw;
  entrada.pitch = 0;
  entrada.soltarTodo();
  tactil?.soltarTodo();
  jugador.yaw = entrada.yaw;
  jugador.pitch = 0;
  bucle.reiniciar();
}
reiniciar();

let fps = 0;

/** Avanza la simulación `dt` segundos con paso fijo. */
function avanzar(dt: number): void {
  bucle.avanzar(dt, (paso) => jugador.paso(paso, entrada));
}

function dibujar(): void {
  vista.render({ pos: jugador.ojos, yaw: jugador.yaw, pitch: jugador.pitch });
}

if (captura) {
  // Reloj manual: nada avanza hasta que `window.lab.step` lo pide.
  instalarLab({ jugador, entrada, tactil, vista, avanzar, dibujar, reiniciar, fps: () => fps });
  dibujar();
} else {
  let t0 = performance.now();
  let acum = 0, cuadros = 0;
  const marco = (t: number) => {
    const dt = Math.min((t - t0) / 1000, 0.25);
    t0 = t;
    avanzar(dt);
    dibujar();
    acum += dt; cuadros++;
    if (acum >= 0.5) {
      fps = cuadros / acum;
      marcadorFps.textContent = `${fps.toFixed(0)} fps · ${vista.info().llamadas} dib · ${vista.info().triangulos} tri`;
      acum = 0; cuadros = 0;
    }
    requestAnimationFrame(marco);
  };
  requestAnimationFrame(marco);
  instalarLab({ jugador, entrada, tactil, vista, avanzar, dibujar, reiniciar, fps: () => fps });
}
