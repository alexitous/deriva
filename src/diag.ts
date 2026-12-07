// Diagnóstico de rendimiento en el propio dispositivo (`?diag`): recorre varias configuraciones,
// mide en cada una los fps reales y el tiempo de CPU de simulación y de dibujo, y muestra una tabla
// para copiarla. Sirve para saber qué parte hunde los fps en un móvil que no tenemos delante.
// Cada fase aísla una parte cara (sombreador, sondas, normales, suciedad, textureGrad, posprocesado,
// MSAA, atmósfera, resolución, arma, nivel, drones) y cabe en una línea de 80 columnas.
import type { Vista, ForzadoDiag } from './vista/vista';
import type { NivelCalidad } from './vista/calidad';

interface Deps {
  vista: Vista;
  avanzar(dt: number): void;
  dibujar(): void;
}

const ESPERA = 1.5; // s que se descartan tras cada cambio (recompilación de sombreadores)
const MEDIDA = 2.5; // s medidos por fase
const BLOQUES = ['externos', 'nivel', 'escena', 'arma', 'post'] as const;

interface Fase {
  /** Como mucho 26 caracteres. */
  nombre: string;
  preparar(): void;
  sinDibujar?: boolean;
}

export function diagnostico(d: Deps): void {
  /* eslint-disable @typescript-eslint/no-explicit-any */
  const v = d.vista as any;
  const lab = (window as any).lab;
  d.vista.fija = true; // sin calidad adaptativa: cada fase fija la suya
  v.guardar = false; // lo que se mida aquí no cambia la calidad guardada del jugador

  const panel = document.createElement('div');
  panel.style.cssText = 'position:fixed;inset:0;z-index:99999;background:rgba(0,0,0,.82);color:#cfe;font:11px/1.35 monospace;'
    + 'padding:8px;overflow:auto;white-space:pre;pointer-events:auto;user-select:text;-webkit-user-select:text';
  const texto = document.createElement('div');
  const boton = document.createElement('button');
  boton.textContent = 'Copiar resultado';
  boton.style.cssText = 'font:14px sans-serif;padding:8px 14px;margin:6px 0;display:none';
  panel.append(texto, boton);
  document.body.append(panel);

  const gl = d.vista.gl.getContext() as WebGL2RenderingContext;
  const prec = (t: number, p: number) => {
    const f = gl.getShaderPrecisionFormat(t, p);
    return f ? `${f.precision}b/2^${f.rangeMax}` : '?';
  };
  const ext = (n: string) => (gl.getExtension(n) ? 'sí' : 'no');
  const cabecera = [
    `DERIVA diagnóstico 2 · ${new Date().toISOString().slice(0, 16)}`,
    `GPU: ${d.vista.gpu || 'desconocida'}`,
    `Pantalla: ${innerWidth}×${innerHeight} css · dpr ${devicePixelRatio} · núcleos ${navigator.hardwareConcurrency ?? '?'} · mem ${(navigator as any).deviceMemory ?? '?'} GB`,
    `Navegador: ${navigator.userAgent.replace(/Mozilla\/5\.0 /, '').slice(0, 110)}`,
    `Precisión frag: highp ${prec(gl.FRAGMENT_SHADER, gl.HIGH_FLOAT)} · mediump ${prec(gl.FRAGMENT_SHADER, gl.MEDIUM_FLOAT)}`,
    `Ext: color_buffer_float ${ext('EXT_color_buffer_float')} · half_float ${ext('EXT_color_buffer_half_float')}`
      + ` · float_linear ${ext('OES_texture_float_linear')} · MSAA ${gl.getParameter(gl.MAX_SAMPLES)}`,
    `Posprocesado en ${d.vista.formatoPost} · calidad que habría elegido: ${d.vista.calidad()}`,
    '',
    'fase                        fps sim ms dib ms peor llam    tri búfer',
  ];
  const lineas: string[] = [];
  const reparto: string[] = [];
  const pintar = (extra = '') => {
    texto.textContent = [...cabecera, ...lineas, '', 'CPU de dib por bloques (ms): externos nivel escena arma post',
      ...reparto, extra].join('\n');
  };

  let superpuesta = v.superpuesta;
  const tamBufer = () => { const c = d.vista.gl.domElement; return `${c.width}×${c.height}`; };
  const calidad = (n: NivelCalidad, f: ForzadoDiag = {}) => { d.vista.calidad(n); d.vista.forzar(f); };
  const drones = () => {
    lab.empezar({ sinOleadas: true });
    lab.invulnerable(true);
    const tipos = ['reptador', 'reptador', 'reptador', 'reptador', 'reptador', 'reptador', 'reptador', 'reptador', 'escupidor', 'escupidor', 'escupidor', 'coloso'];
    tipos.forEach((t, i) => lab.aparecer(t, -2.4 + (i % 4) * 1.6, 0, -2 - Math.floor(i / 4) * 2.2));
  };
  const nivelVisible = (on: boolean) => { if (v.nivel) v.nivel.grupo.visible = on; };
  // Sombreador estándar sin posprocesado: la base con la que se comparan sus partes.
  const altoSinPost = (variante: ForzadoDiag['variante'] = {}) => calidad('alto', { post: false, msaa: 0, variante });

  const fases: Fase[] = [
    { nombre: 'alto (como se publica)', preparar: () => calidad('alto') },
    { nombre: 'alto sin MSAA', preparar: () => calidad('alto', { msaa: 0 }) },
    { nombre: 'alto sin atmósfera', preparar: () => calidad('alto', { atmosfera: false }) },
    { nombre: 'alto sin posprocesado', preparar: () => altoSinPost() },
    { nombre: ' ↳ sin sondas', preparar: () => altoSinPost({ sondas: false }) },
    { nombre: ' ↳ sin normales', preparar: () => altoSinPost({ normales: false }) },
    { nombre: ' ↳ sin suciedad', preparar: () => altoSinPost({ suciedad: false }) },
    { nombre: ' ↳ sin textureGrad', preparar: () => altoSinPost({ grad: false }) },
    { nombre: ' ↳ sombreador medio', preparar: () => calidad('alto', { post: false, msaa: 0, sombreador: 'medio' }) },
    { nombre: ' ↳ sombreador bajo', preparar: () => calidad('alto', { post: false, msaa: 0, sombreador: 'bajo' }) },
    { nombre: 'medio (como se publica)', preparar: () => calidad('medio') },
    { nombre: 'medio sin bloom', preparar: () => calidad('medio', { bloom: false }) },
    { nombre: 'bajo (sombreador barato)', preparar: () => calidad('bajo') },
    { nombre: 'bajo, sombreador alto', preparar: () => calidad('bajo', { sombreador: 'alto' }) },
    { nombre: 'bajo, resolución ×0,75', preparar: () => calidad('bajo', { escala: 0.75 }) },
    { nombre: 'bajo, resolución ×0,5', preparar: () => calidad('bajo', { escala: 0.5 }) },
    { nombre: 'bajo, sin arma', preparar: () => { calidad('bajo'); d.vista.superponer(null); } },
    { nombre: 'bajo, sin nivel', preparar: () => { d.vista.superponer(superpuesta); nivelVisible(false); } },
    { nombre: 'bajo + 12 drones', preparar: () => { nivelVisible(true); drones(); } },
    { nombre: 'medio + 12 drones', preparar: () => calidad('medio') },
    { nombre: 'alto + 12 drones', preparar: () => calidad('alto') },
    { nombre: 'bajo + 12 drones, sin dibujar', preparar: () => calidad('bajo'), sinDibujar: true },
  ];

  let i = -1;
  let t0 = performance.now();
  let tFase = 0;
  let cuadros = 0, sim = 0, dib = 0, peor = 0, tMedido = 0;
  const bloques = { externos: 0, nivel: 0, escena: 0, arma: 0, post: 0 };
  const siguiente = () => {
    i++;
    tFase = 0; cuadros = 0; sim = 0; dib = 0; peor = 0; tMedido = 0;
    for (const k of BLOQUES) bloques[k] = 0;
    if (i < fases.length) {
      try { fases[i].preparar(); } catch (e) { lineas.push(`${fases[i].nombre}: error ${String(e).slice(0, 50)}`); }
    }
  };
  // Control automático: desde alto, con el reloj real, cuánto tarda en estabilizarse.
  let auto: { t: number; cambios: string[] } | null = null;
  const empezarAuto = () => {
    calidad('alto');
    lab.reset();
    d.vista.fija = false;
    auto = { t: 0, cambios: [] };
  };
  const fin = () => {
    pintar('\nTerminado. Pulsa «Copiar resultado» y pégalo en el chat (o haz una captura).');
    boton.style.display = 'block';
    boton.onclick = () => {
      const t = texto.textContent?.replace(/\nTerminado[\s\S]*$/, '') ?? '';
      navigator.clipboard?.writeText(t).then(() => { boton.textContent = 'Copiado'; }, () => { boton.textContent = 'No se pudo copiar: haz una captura'; });
    };
  };
  const marco = (t: number) => {
    const dt = Math.min((t - t0) / 1000, 0.25);
    t0 = t;
    if (auto) {
      // 12 s de juego normal con el control adaptativo encendido (el arma y los drones siguen)
      const antes = d.vista.escalon;
      d.avanzar(dt);
      d.dibujar();
      d.vista.cuadro(dt);
      auto.t += dt;
      if (d.vista.escalon !== antes) auto.cambios.push(`${auto.t.toFixed(1)} s→${d.vista.escalon}`);
      if (auto.t > 12) {
        lineas.push('');
        lineas.push(`automático desde alto: ${auto.cambios.join(' ').slice(0, 56) || 'sin cambios'}`);
        lineas.push(`  acaba en el escalón ${d.vista.escalon} (${d.vista.calidad()}), búfer ${tamBufer()}`);
        try {
          // reparto de CPU del juego (media de los últimos 60 fotogramas, con los 12 drones) y pasos de carga
          const pf = lab.perfil();
          const top = Object.entries(pf.ms as Record<string, number>).sort((x, y) => y[1] - x[1]).slice(0, 12);
          lineas.push('', 'CPU por bloque (ms): ' + top.map(([k, x]) => `${k} ${x.toFixed(2)}`).join(' · '));
          const suma = (o: Record<string, number>) => Object.values(o).reduce((x, y) => x + y, 0);
          const c = pf.carga;
          lineas.push(`Carga (ms): arma ${suma(c.arma).toFixed(0)} · reptador ${suma(c.reptador).toFixed(0)} · escupidor ${suma(c.escupidor).toFixed(0)}`
            + ` · coloso ${suma(c.coloso).toFixed(0)} · sondas arma ${c.sondas.ms.map((x: number) => x.toFixed(0)).join('/')}${c.sondas.reserva ? ' (reserva)' : ''}`);
          lineas.push('Arma: ' + Object.entries(c.arma as Record<string, number>).map(([k, x]) => `${k} ${x.toFixed(0)}`).join(' · '));
        } catch (e) { lineas.push('perfil: error ' + String(e).slice(0, 80)); }
        d.vista.fija = true;
        fin();
        return;
      }
      pintar(`\nMidiendo el control automático… ${auto.t.toFixed(0)} s`);
      requestAnimationFrame(marco);
      return;
    }
    const sinDibujar = !!fases[i]?.sinDibujar;
    const a = performance.now();
    d.avanzar(dt);
    const b = performance.now();
    if (!sinDibujar) d.dibujar();
    const c = performance.now();
    tFase += dt;
    if (tFase > ESPERA) {
      cuadros++; tMedido += dt; sim += b - a; dib += c - b; peor = Math.max(peor, dt * 1000);
      if (!sinDibujar) for (const k of BLOQUES) bloques[k] += d.vista.tiempos[k];
    }
    if (tFase > ESPERA + MEDIDA && cuadros > 0) {
      const inf = d.vista.info();
      const f = (x: number, n: number, dec = 1) => x.toFixed(dec).padStart(n);
      const nombre = fases[i].nombre.slice(0, 26).padEnd(26);
      lineas.push(`${nombre} ${f(cuadros / tMedido, 4, 0)} ${f(sim / cuadros, 6)} ${f(dib / cuadros, 6)} ${f(peor, 4, 0)}`
        + ` ${String(inf.llamadas).padStart(4)} ${String(inf.triangulos).padStart(6)} ${tamBufer()}`);
      if (!sinDibujar) reparto.push(`${nombre} ${BLOQUES.map((k) => f(bloques[k] / cuadros, 6, 2)).join('')}`);
      siguiente();
      if (i >= fases.length) { nivelVisible(true); d.vista.forzar({}); empezarAuto(); }
    }
    pintar(i < fases.length ? `\nMidiendo ${i + 1}/${fases.length}: ${fases[i].nombre}… (no toques la pantalla)` : '');
    requestAnimationFrame(marco);
  };
  // Espera a que el arma y los drones hayan cargado (como mucho 40 s) para medir lo que se juega.
  const inicio = performance.now();
  const esperar = () => {
    const listo = lab.armaVista().cargado && lab.reptadores().cargado && lab.escupidores().cargado && lab.colosos().cargado;
    if (!listo && performance.now() - inicio < 40000) { pintar('\nCargando modelos…'); setTimeout(esperar, 250); return; }
    if (!listo) {
      const est = (n: string, e: any) => `${n}: ${e.cargado ? 'ok' : 'NO'}${e.error ? ' (' + String(e.error).slice(0, 90) + ')' : ''}`;
      lineas.push('AVISO: algún modelo no cargó en 40 s → ' + [est('arma', lab.armaVista()), est('reptador', lab.reptadores()),
        est('escupidor', lab.escupidores()), est('coloso', lab.colosos())].join(' · '));
    }
    lineas.unshift(`Modelos listos a los ${((performance.now() - inicio) / 1000).toFixed(1)} s de abrir el diagnóstico`);
    superpuesta = v.superpuesta; // el arma se engancha al terminar de cargar
    t0 = performance.now();
    siguiente();
    requestAnimationFrame(marco);
  };
  esperar();
}
