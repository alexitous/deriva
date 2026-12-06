// Botas magnéticas: búsqueda de superficie, atracción, anclaje, andar sobre cualquier cara,
// paso por aristas y despegue. Las superficies llegan por la interfaz `Rayos` (sin Rapier).
import {
  DURACION_GIRO, DURACION_GIRO_FLOTANDO, frenteTransportado, mira, ojosReales, orientarHacia, saltarCentro,
} from './orientacion';
import {
  ARRIBA_ESTACION, MEDIA_ALTURA, RADIO_CUERPO, type EntradaGravedadCero, type EstadoGravedadCero,
  type EventoGravedadCero, type Rayos, type Superficie,
} from './tipos';
import {
  angulo, aproximarV, copia, cruz, rotacionEntre, rotar, esc, largo, limitarLargo, normalizar, proyectarPlano, punto, sub, suma, type Vec3,
} from './vec';

/** Distancia máxima (desde los pies o desde los ojos según la mira) a la que agarran las botas. */
export const ALCANCE_BOTAS = 2;
/** Atracción hacia la superficie (m/s²) y velocidad máxima de acercamiento (m/s). */
export const ATRACCION = 10;
export const VEL_ATRACCION_MAX = 4;
/** Frenado de la deriva lateral mientras atraen (1/s). */
export const TASA_LATERAL_ATRACCION = 6;
/** Andar anclado: botas pesadas, más lento que en interior. */
export const VEL_ANCLADO = 2.5;
export const ACEL_ANCLADO = 12;
/** Velocidad de despegue según la normal al saltar, y al apagar las botas anclado. */
export const VEL_DESPEGUE = 3.5;
export const VEL_SOLTAR = 0.5;
/**
 * Ángulo máximo entre caras para pasar de una a otra en una arista. Se admite el ángulo recto
 * (con 1° de holgura) porque el casco está hecho de cajas; por encima no se pasa.
 */
export const ANGULO_MAX_ARISTA = (91 * Math.PI) / 180;
/** Variación de normal que se sigue sin tratarla como arista (abolladuras, rampas suaves). */
export const ANGULO_SUELO_CONTINUO = (30 * Math.PI) / 180;
/** Distancia extra bajo los pies a la que se sigue pegado a la superficie. */
const PEGADO = 0.35;
/** Altura (desde los pies) del rayo que detecta paredes delante al andar. */
const ALTURA_RODILLA = 0.4;
const EPS_ANG = (0.5 * Math.PI) / 180;

/** Busca superficie a la que anclarse: según los pies o según la mira. La más cercana gana. */
export function buscarSuperficie(e: EstadoGravedadCero, rayos: Rayos): Superficie | null {
  const abajo = esc(e.arriba, -1);
  const porPies = rayos.lanzar(e.centro, abajo, MEDIA_ALTURA + ALCANCE_BOTAS);
  const m = mira(e);
  const porMira = rayos.lanzar(ojosReales(e), m, ALCANCE_BOTAS);
  const validos: { dist: number; s: Superficie }[] = [];
  if (porPies && punto(porPies.normal, abajo) < -0.2) {
    validos.push({ dist: porPies.dist - MEDIA_ALTURA, s: { punto: porPies.punto, normal: normalizar(porPies.normal) } });
  }
  if (porMira && punto(porMira.normal, m) < -0.2) {
    validos.push({ dist: porMira.dist, s: { punto: porMira.punto, normal: normalizar(porMira.normal) } });
  }
  if (validos.length === 0) return null;
  validos.sort((a, b) => a.dist - b.dist);
  return validos[0].s;
}

/** Hueco entre los pies (a lo largo de la normal) y el plano de la superficie. */
export function hueco(e: EstadoGravedadCero, s: Superficie): number {
  return punto(sub(e.centro, s.punto), s.normal) - MEDIA_ALTURA;
}

/** Enciende o apaga las botas según la pulsación. */
export function alternarBotas(e: EstadoGravedadCero, eventos: EventoGravedadCero[]): void {
  if (e.botas === 'apagadas') {
    e.botas = 'buscando';
    eventos.push({ tipo: 'botas', activas: true });
    return;
  }
  if (e.botas === 'ancladas' && e.superficie) {
    e.vel = suma(e.vel, esc(e.superficie.normal, VEL_SOLTAR));
    eventos.push({ tipo: 'despegue', normal: copia(e.superficie.normal) });
  }
  soltar(e);
  eventos.push({ tipo: 'botas', activas: false });
}

/** Vuelve a flotar: botas apagadas y el horizonte regresa poco a poco al de la estación. */
function soltar(e: EstadoGravedadCero): void {
  e.botas = 'apagadas';
  e.superficie = null;
  orientarHacia(e, ARRIBA_ESTACION as Vec3, DURACION_GIRO_FLOTANDO);
}

/** Con las botas buscando: si hay superficie en alcance empieza la atracción. */
export function intentarAgarre(e: EstadoGravedadCero, rayos: Rayos, eventos: EventoGravedadCero[]): boolean {
  const s = buscarSuperficie(e, rayos);
  if (!s) return false;
  e.botas = 'atrayendo';
  e.superficie = s;
  orientarHacia(e, s.normal, DURACION_GIRO);
  eventos.push({ tipo: 'atraccion', superficie: s });
  return true;
}

/** Atracción hacia la superficie elegida hasta tocarla con los pies; entonces ancla. */
export function pasoAtraccion(e: EstadoGravedadCero, rayos: Rayos, dt: number, eventos: EventoGravedadCero[]): void {
  const s = e.superficie!;
  const n = s.normal;
  const vn = punto(e.vel, n);
  let tang = sub(e.vel, esc(n, vn));
  tang = esc(tang, Math.exp(-TASA_LATERAL_ATRACCION * dt));
  const acercamiento = Math.min(VEL_ATRACCION_MAX, Math.max(0, -vn) + ATRACCION * dt);
  e.vel = suma(tang, esc(n, -acercamiento));
  const h = hueco(e, s);
  const avance = acercamiento * dt;
  e.centro = suma(e.centro, esc(tang, dt));
  if (avance < h) {
    e.centro = suma(e.centro, esc(n, -avance));
    return;
  }
  // Toca: ajusta los pies al plano y comprueba que de verdad hay superficie debajo.
  e.centro = suma(e.centro, esc(n, -h));
  const bajo = rayos.lanzar(e.centro, esc(n, -1), MEDIA_ALTURA + PEGADO);
  if (!bajo || angulo(normalizar(bajo.normal), n) > ANGULO_SUELO_CONTINUO) {
    // Los pies cayeron fuera (p. ej. agarre por la mira junto a un borde): sigue buscando.
    e.botas = 'buscando';
    e.superficie = null;
    e.vel = esc(n, 0.3);
    return;
  }
  e.botas = 'ancladas';
  e.superficie = { punto: bajo.punto, normal: n };
  e.vel = [0, 0, 0];
  orientarHacia(e, n, DURACION_GIRO);
  eventos.push({ tipo: 'anclaje', normal: copia(n) });
}

/** Base de movimiento anclado: rumbo y derecha tangentes a la superficie. */
export function marcoAnclado(e: EstadoGravedadCero, n: Vec3): { frente: Vec3; derecha: Vec3 } {
  const frente = frenteTransportado(e, n);
  return { frente, derecha: cruz(frente, n) };
}

/** Pasa a otra cara: nueva normal, recolocación del centro y giro suave de la orientación. */
function cambiarCara(e: EstadoGravedadCero, n2: Vec3, centro: Vec3, puntoCara: Vec3, eventos: EventoGravedadCero[]): void {
  const n1 = e.superficie!.normal;
  // La velocidad de andar acompaña al cuerpo en el giro.
  const r = rotacionEntre(n1, n2);
  e.vel = proyectarPlano(r.ang > 0 ? rotar(e.vel, r.eje, r.ang) : e.vel, n2);
  saltarCentro(e, centro);
  e.superficie = { punto: puntoCara, normal: n2 };
  orientarHacia(e, n2, DURACION_GIRO);
  eventos.push({ tipo: 'cambio_cara', normal: copia(n2) });
}

/** Un paso anclado: andar, seguir la superficie, aristas cóncavas y convexas, y salto. */
export function pasoAnclado(
  e: EstadoGravedadCero, entrada: EntradaGravedadCero, rayos: Rayos, dt: number, eventos: EventoGravedadCero[],
): void {
  const n = e.superficie!.normal;
  if (entrada.saltar) {
    e.vel = suma(proyectarPlano(e.vel, n), esc(n, VEL_DESPEGUE));
    eventos.push({ tipo: 'despegue', normal: copia(n) });
    soltar(e);
    return;
  }
  const { frente, derecha } = marcoAnclado(e, n);
  const deseo = limitarLargo(suma(esc(derecha, entrada.mover.x), esc(frente, entrada.mover.z)), 1);
  e.vel = aproximarV(proyectarPlano(e.vel, n), esc(deseo, VEL_ANCLADO), ACEL_ANCLADO * dt);
  let d = esc(e.vel, dt);
  const l = largo(d);
  if (l < 1e-9) { pegarASuperficie(e, rayos, n); return; }
  const dir = esc(d, 1 / l);

  // 1) Pared delante: arista cóncava.
  const rodilla = suma(e.centro, esc(n, ALTURA_RODILLA - MEDIA_ALTURA));
  const delante = rayos.lanzar(rodilla, dir, l + RADIO_CUERPO);
  if (delante) {
    const n2 = normalizar(delante.normal);
    const ang = angulo(n, n2);
    if (ang > EPS_ANG && ang <= ANGULO_MAX_ARISTA && punto(n2, dir) < 0) {
      // Mismo punto de apoyo en altura; los pies pasan a la pared, a MEDIA_ALTURA de ella.
      const dist = punto(sub(e.centro, delante.punto), n2);
      cambiarCara(e, n2, suma(e.centro, esc(n2, MEDIA_ALTURA - dist)), delante.punto, eventos);
      return;
    }
    // Obstáculo infranqueable: se desliza a lo largo de él.
    d = proyectarPlano(d, n2);
    e.vel = proyectarPlano(e.vel, n2);
  }
  const nuevo = suma(e.centro, d);

  // 2) Superficie bajo los pies en la nueva posición.
  const bajo = rayos.lanzar(nuevo, esc(n, -1), MEDIA_ALTURA + PEGADO);
  if (bajo && angulo(n, normalizar(bajo.normal)) <= ANGULO_SUELO_CONTINUO) {
    const nb = normalizar(bajo.normal);
    // Pies sobre la superficie, conservando el avance tangente.
    e.centro = suma(bajo.punto, suma(esc(nb, MEDIA_ALTURA), proyectarPlano(sub(nuevo, bajo.punto), nb)));
    if (angulo(n, nb) > EPS_ANG) { e.superficie = { punto: bajo.punto, normal: nb }; orientarHacia(e, nb); }
    else e.superficie = { punto: bajo.punto, normal: n };
    return;
  }

  // 3) Sin suelo: arista convexa. Se busca la cara contigua mirando hacia atrás desde justo
  //    por debajo del plano que se deja, más allá del borde.
  if (largo(d) > 1e-9) {
    const dd = normalizar(d);
    const origen = suma(nuevo, esc(n, -(MEDIA_ALTURA + 0.05)));
    const lado = rayos.lanzar(origen, esc(dd, -1), largo(d) + 0.6);
    if (lado) {
      const n2 = normalizar(lado.normal);
      const ang = angulo(n, n2);
      if (ang > EPS_ANG && ang <= ANGULO_MAX_ARISTA) {
        cambiarCara(e, n2, suma(lado.punto, esc(n2, MEDIA_ALTURA)), lado.punto, eventos);
        return;
      }
    }
  }
  // No hay cara a la que pasar: se queda en el borde.
  e.vel = [0, 0, 0];
}

/** Quieto: corrige la distancia a la superficie si ha cambiado. */
function pegarASuperficie(e: EstadoGravedadCero, rayos: Rayos, n: Vec3): void {
  const bajo = rayos.lanzar(e.centro, esc(n, -1), MEDIA_ALTURA + PEGADO);
  if (bajo) e.centro = suma(bajo.punto, suma(esc(n, MEDIA_ALTURA), proyectarPlano(sub(e.centro, bajo.punto), n)));
}
