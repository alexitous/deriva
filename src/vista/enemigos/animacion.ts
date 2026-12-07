// Poses del reptador por estado: funciones puras del tiempo (sin three). Ángulos en radianes,
// desplazamientos en metros del modelo (sin escala). Convenciones del JSON: cabeceo y elevación
// positivos = arriba; guiñada positiva = a su izquierda; abertura positiva gira a su izquierda
// (abre el brazo izquierdo, cierra el derecho).

const GRAD = Math.PI / 180;
const clamp = (x: number, a: number, b: number) => (x < a ? a : x > b ? b : x);
const suave = (x: number) => { const k = clamp(x, 0, 1); return k * k * (3 - 2 * k); };

/** Ruido suave determinista en [-1, 1] (suma de senos inconmensurables). */
export function ruido(t: number, semilla: number): number {
  const s = semilla * 12.9898;
  return (Math.sin(t * 1.31 + s) * 0.5 + Math.sin(t * 2.17 + s * 1.7) * 0.3 + Math.sin(t * 3.73 + s * 2.3) * 0.2);
}

/** Hash determinista en [0, 1). */
export function azar01(n: number): number {
  const x = Math.sin(n * 127.1 + 311.7) * 43758.5453;
  return x - Math.floor(x);
}

/** Pose de las partes móviles respecto al reposo. */
export interface PoseReptador {
  /** Cuerpo: desplazamiento (x, y, z) y giros (cabeceo, alabeo, guiñada). */
  cuerpo: { x: number; y: number; z: number; cabeceo: number; alabeo: number; guinada: number };
  /** Cabeza: guiñada y cabeceo. */
  cabeza: { guinada: number; cabeceo: number };
  /** Brazos: elevación y abertura (abertura positiva = hacia fuera en ambos). */
  brazoI: { elevacion: number; abertura: number };
  brazoD: { elevacion: number; abertura: number };
  /** Patas recogidas (0 = marcha normal, 1 = encogidas del todo, al morir). */
  encogido: number;
  /** Multiplicador del emisivo del ojo (1 = el del atlas) y del testigo. */
  ojo: number;
  testigo: number;
}

export function poseNeutra(): PoseReptador {
  return {
    cuerpo: { x: 0, y: 0, z: 0, cabeceo: 0, alabeo: 0, guinada: 0 },
    cabeza: { guinada: 0, cabeceo: 0 },
    brazoI: { elevacion: 0, abertura: 0 },
    brazoD: { elevacion: 0, abertura: 0 },
    encogido: 0,
    ojo: 1,
    testigo: 1,
  };
}

/** Brillo del ojo en reposo y persiguiendo: un latido lento, nunca apagado. */
export function brilloOjo(t: number, semilla: number): number {
  return 1.6 + 0.25 * Math.sin(t * 2.1 + semilla) + 0.1 * Math.sin(t * 7.3 + semilla * 3);
}

/** Testigo ámbar: destello corto una vez por segundo (más rápido si está aturdido). */
export function testigo(t: number, semilla: number, rapido = false): number {
  const f = rapido ? 6 : 1.1;
  const fase = (t * f + azar01(semilla)) % 1;
  return fase < (rapido ? 0.5 : 0.12) ? 2.2 : 0.08;
}

/**
 * Anticipación del golpe (`carga` 0-1, la de la simulación): se encoge, echa los brazos atrás y
 * arriba, y el ojo se enciende con un parpadeo cada vez más rápido.
 */
export function poseCarga(carga: number, t: number, p: PoseReptador): void {
  const k = suave(carga);
  // agazapado para saltar: grupa arriba y morro abajo (las patas traseras no se recogen más)
  p.cuerpo.y -= 0.008 * k;
  p.cuerpo.z += 0.014 * k;
  p.cuerpo.cabeceo -= 5 * GRAD * k;
  p.brazoI.elevacion = 62 * GRAD * k;
  p.brazoD.elevacion = 62 * GRAD * k;
  p.brazoI.abertura = 18 * GRAD * k;
  p.brazoD.abertura = 18 * GRAD * k;
  p.cabeza.cabeceo += 10 * GRAD * k; // la cabeza sigue mirando al jugador
  const f = 4 + 16 * carga;
  const pulso = 0.5 + 0.5 * Math.sin(t * Math.PI * 2 * f);
  p.ojo = 2 + 4 * k + 2.5 * k * pulso;
}

/** Duración de la animación del golpe tras la carga, s. */
export const DURACION_GOLPE = 0.38;

/**
 * Golpe (`tg` s desde el final de la carga): los brazos bajan de golpe en 60 ms, el cuerpo se lanza
 * hacia delante y abajo, y todo vuelve a su sitio.
 */
export function poseGolpe(tg: number, p: PoseReptador): void {
  if (tg < 0 || tg >= DURACION_GOLPE) return;
  const bajada = 0.06;
  let elev: number, lanz: number;
  if (tg < bajada) {
    const k = tg / bajada;
    elev = 62 + (-38 - 62) * k * k;
    lanz = k;
  } else {
    const k = suave((tg - bajada) / (DURACION_GOLPE - bajada));
    elev = -38 * (1 - k);
    lanz = 1 - k;
  }
  p.brazoI.elevacion = elev * GRAD;
  p.brazoD.elevacion = elev * GRAD;
  p.brazoI.abertura = -6 * GRAD * lanz;
  p.brazoD.abertura = -6 * GRAD * lanz;
  p.cuerpo.z -= 0.035 * lanz;
  p.cuerpo.y -= 0.006 * lanz;
  p.cuerpo.cabeceo -= 6 * GRAD * lanz;
  p.ojo = Math.max(p.ojo, 2 + 5 * (1 - clamp(tg / 0.2, 0, 1)));
}

/** Reposo: la cabeza otea despacio y de vez en cuando da un respingo. */
export function poseReposo(t: number, semilla: number, p: PoseReptador): void {
  p.cabeza.guinada = 28 * GRAD * ruido(t * 0.55, semilla);
  p.cabeza.cabeceo = 8 * GRAD * ruido(t * 0.7, semilla + 5) - 4 * GRAD;
  // respingo: un giro rápido cada pocos segundos
  const ciclo = Math.floor(t / 2.7 + azar01(semilla));
  const fase = (t / 2.7 + azar01(semilla)) % 1;
  if (fase < 0.08) p.cabeza.guinada += (azar01(ciclo + semilla) - 0.5) * 30 * GRAD * Math.sin((fase / 0.08) * Math.PI);
  p.cuerpo.y += 0.004 * Math.sin(t * 1.9 + semilla);
}

/** Aturdido: tiembla, la cabeza da tirones y el ojo falla. */
export function poseAturdido(t: number, semilla: number, p: PoseReptador): void {
  p.cuerpo.alabeo += 4 * GRAD * Math.sin(t * 31 + semilla);
  p.cuerpo.cabeceo += 2 * GRAD * Math.sin(t * 23 + semilla * 2);
  p.cuerpo.y -= 0.008;
  p.cabeza.guinada += 20 * GRAD * ruido(t * 9, semilla);
  p.cabeza.cabeceo += -12 * GRAD + 8 * GRAD * ruido(t * 11, semilla + 3);
  p.brazoI.elevacion = -20 * GRAD + 15 * GRAD * Math.sin(t * 17);
  p.brazoD.elevacion = -20 * GRAD + 15 * GRAD * Math.sin(t * 19 + 1);
  p.ojo = azar01(Math.floor(t * 24) + semilla) < 0.35 ? 0.15 : 1.4;
}

/** Aparición (`k` 0-1): se despliega desde agachado y el ojo se enciende con titubeos. */
export function poseAparicion(k: number, t: number, semilla: number, p: PoseReptador): void {
  const e = suave(k);
  p.cuerpo.y -= 0.1 * (1 - e);
  p.encogido = 0.6 * (1 - e);
  p.cabeza.cabeceo = -15 * GRAD * (1 - e);
  const on = k > 0.25 && (k > 0.7 || azar01(Math.floor(t * 30) + semilla) > 0.5);
  p.ojo = on ? 0.6 + 1.2 * e : 0.05;
  p.testigo = k > 0.5 ? 1 : 0.1;
}

/**
 * Patas encogidas (muerte): rodillas arriba y puntas apenas apoyadas con el cuerpo en el suelo.
 * (Con la tibia más recogida la punta atravesaría el suelo: no cabe más dentro de los rangos.)
 */
export const PATA_ENCOGIDA = { femur: 40 * GRAD, tibia: 10 * GRAD };

/** Duraciones de la muerte, s: caída, cuerpo quieto en el suelo y hundimiento final. */
export const MUERTE = { caida: 0.45, quieto: 4.2, hundir: 0.6 };
export const DURACION_MUERTE = MUERTE.caida + MUERTE.quieto + MUERTE.hundir;

/** Brillo del ojo al morir: parpadea cada vez más débil y se apaga del todo hacia 1,6 s. */
export function ojoMuerte(tm: number, semilla: number): number {
  if (tm >= 1.6) return 0;
  const vida = 1 - tm / 1.6;
  const on = azar01(Math.floor(tm * 18) + semilla * 7) < 0.25 + 0.6 * vida;
  return on ? 3 * vida * vida + 0.2 * vida : 0.02 * vida;
}

/**
 * Muerte (`tm` s desde que murió): se desploma con un rebote, las patas se encogen, queda ladeado y,
 * al final, se hunde en el suelo. `lado` (-1 o 1) decide hacia dónde se ladea.
 */
export function poseMuerte(tm: number, semilla: number, lado: number, p: PoseReptador): void {
  const c = clamp(tm / MUERTE.caida, 0, 1);
  // caída con gravedad y un rebote pequeño
  const caida = c < 0.75 ? (c / 0.75) ** 2 : 1 - 0.12 * Math.sin(((c - 0.75) / 0.25) * Math.PI);
  p.cuerpo.y -= 0.115 * caida;
  p.cuerpo.alabeo += lado * (9 + 6 * azar01(semilla)) * GRAD * caida;
  p.cuerpo.cabeceo += (-6 + 4 * azar01(semilla + 1)) * GRAD * caida;
  p.encogido = suave(tm / (MUERTE.caida * 1.4));
  p.cabeza.cabeceo = -22 * GRAD * caida;
  p.cabeza.guinada = lado * 20 * GRAD * caida;
  // los brazos quedan apoyados en el suelo (más abajo atravesarían el suelo)
  p.brazoI.elevacion = 10 * GRAD * caida;
  p.brazoD.elevacion = 16 * GRAD * caida;
  p.brazoI.abertura = 12 * GRAD * caida;
  p.brazoD.abertura = 8 * GRAD * caida;
  // un último estertor de las patas
  if (tm > 0.5 && tm < 1.4) p.encogido -= 0.15 * Math.max(0, Math.sin((tm - 0.5) * 22)) * (1.4 - tm);
  const tHundir = tm - MUERTE.caida - MUERTE.quieto;
  if (tHundir > 0) p.cuerpo.y -= 0.35 * suave(tHundir / MUERTE.hundir);
  p.ojo = ojoMuerte(tm, semilla);
  p.testigo = tm < 0.3 ? 2 : 0;
}
