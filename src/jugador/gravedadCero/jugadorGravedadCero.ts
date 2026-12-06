// Controlador en gravedad cero: une propulsores, botas, colisión y orientación en un paso fijo.
import type { Cuerpo } from '../jugador';
import { alternarBotas, intentarAgarre, pasoAnclado, pasoAtraccion } from './botas';
import { moverFlotando, sincronizarCuerpo } from './colision';
import { crearEstado, direccionEmpuje, integrarPropulsion } from './movimiento';
import { arribaCamara, avanzarGiro, mira, mirar, ojos } from './orientacion';
import { aplicarRetroceso } from './retroceso';
import { aInterior, deInterior, type EstadoInterior } from './transicion';
import type { EntradaGravedadCero, EstadoGravedadCero, EventoGravedadCero, Rayos, ResultadoPaso } from './tipos';
import { largo, type Vec3 } from './vec';

/** Lo que el controlador consulta del mundo. Sin `cuerpo` el vuelo no choca (útil en pruebas). */
export interface EntornoGravedadCero {
  rayos: Rayos;
  cuerpo?: Cuerpo;
}

export class JugadorGravedadCero {
  constructor(public estado: EstadoGravedadCero) {}

  static enPosicion(centro: Vec3, yaw = 0, pitch = 0): JugadorGravedadCero {
    return new JugadorGravedadCero(crearEstado(centro, yaw, pitch));
  }

  static desdeInterior(s: EstadoInterior, estabilizacion?: number): JugadorGravedadCero {
    return new JugadorGravedadCero(deInterior(s, estabilizacion));
  }

  aInterior(): EstadoInterior {
    return aInterior(this.estado);
  }

  get anclado(): boolean {
    return this.estado.botas === 'ancladas';
  }

  /** Ajuste de estabilización automática (0 = inercia pura, 1 = máxima). */
  set estabilizacion(s: number) {
    this.estado.estabilizacion = Math.max(0, Math.min(1, s));
  }

  /** Cámara: posición de los ojos, mira y "arriba" (sin alabeo salvo el de la superficie). */
  camara(): { ojos: Vec3; mira: Vec3; arriba: Vec3 } {
    return { ojos: ojos(this.estado), mira: mira(this.estado), arriba: arribaCamara(this.estado) };
  }

  /** Disparo: retroceso según el `empuje` del arma. */
  disparar(empuje: number): boolean {
    return aplicarRetroceso(this.estado, empuje);
  }

  paso(dt: number, entrada: EntradaGravedadCero, entorno: EntornoGravedadCero): ResultadoPaso {
    const e = this.estado;
    const eventos: EventoGravedadCero[] = [];
    let empuje = 0;
    mirar(e, entrada.mirar.yaw, entrada.mirar.pitch);
    if (entrada.botas) alternarBotas(e, eventos);
    if (e.botas === 'buscando') intentarAgarre(e, entorno.rayos, eventos);

    if (e.botas === 'ancladas') {
      pasoAnclado(e, entrada, entorno.rayos, dt, eventos);
      if (e.botas === 'ancladas') sincronizarCuerpo(e, entorno.cuerpo);
      else moverFlotando(e, entorno.cuerpo, dt, eventos); // acaba de despegar
    } else if (e.botas === 'atrayendo') {
      pasoAtraccion(e, entorno.rayos, dt, eventos);
      sincronizarCuerpo(e, entorno.cuerpo);
    } else {
      const dir = direccionEmpuje(e, entrada.mover);
      empuje = Math.min(1, largo(dir));
      e.vel = integrarPropulsion(e.vel, dir, e.estabilizacion, dt);
      moverFlotando(e, entorno.cuerpo, dt, eventos);
    }
    avanzarGiro(e, dt);
    return { empuje, eventos };
  }
}
