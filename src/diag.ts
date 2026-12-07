// Diagnóstico de rendimiento en el propio dispositivo (`?diag`): recorre varias configuraciones,
// mide en cada una los fps reales y el tiempo de CPU de simulación y de dibujo, y muestra una tabla
// para copiarla. Sirve para saber qué parte hunde los fps en un móvil que no tenemos delante.
import type { Vista } from './vista/vista';
import type { NivelCalidad } from './vista/calidad';

interface Deps {
  vista: Vista;
  avanzar(dt: number): void;
  dibujar(): void;
}

interface Medida {
  nombre: string;
  fps: number;
  sim: number;
  dib: number;
  peor: number;
  llamadas: number;
  triangulos: number;
  px: string;
}

const ESPERA = 1.2; // s que se descartan tras cada cambio (recompilación de sombreadores)
const MEDIDA = 2.5; // s medidos por fase

export function diagnostico(d: Deps): void {
  /* eslint-disable @typescript-eslint/no-explicit-any */
  const v = d.vista as any;
  const lab = (window as any).lab;
  v.fija = true; // sin calidad adaptativa: cada fase fija la suya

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
  const ext = gl.getExtension('WEBGL_debug_renderer_info');
  const gpu = ext ? String(gl.getParameter(ext.UNMASKED_RENDERER_WEBGL)) : 'desconocida';
  const cabecera = [
    `DERIVA diagnóstico · ${new Date().toISOString().slice(0, 16)}`,
    `GPU: ${gpu}`,
    `Pantalla: ${innerWidth}×${innerHeight} css · dpr ${devicePixelRatio} · núcleos ${navigator.hardwareConcurrency ?? '?'} · mem ${(navigator as any).deviceMemory ?? '?'} GB`,
    `Navegador: ${navigator.userAgent.replace(/Mozilla\/5\.0 /, '').slice(0, 110)}`,
    '',
    'fase                         fps   sim ms  dib ms  peor ms  llam   tri     búfer',
  ];
  const lineas: string[] = [];
  const pintar = (extra = '') => { texto.textContent = [...cabecera, ...lineas, extra].join('\n'); };

  let superpuesta = v.superpuesta;
  const tamBufer = () => { const c = d.vista.gl.domElement; return `${c.width}×${c.height}`; };
  const escala = (k: number) => {
    const r = d.vista.gl;
    r.setPixelRatio(Math.min(devicePixelRatio || 1, 2) * k);
    r.setSize(r.domElement.clientWidth || innerWidth, r.domElement.clientHeight || innerHeight, false);
    v.post.tamaño(r.domElement.width, r.domElement.height);
  };
  const calidad = (n: NivelCalidad) => { d.vista.calidad(n); };
  const drones = () => {
    lab.empezar({ sinOleadas: true });
    lab.invulnerable(true);
    const tipos = ['reptador', 'reptador', 'reptador', 'reptador', 'reptador', 'reptador', 'reptador', 'reptador', 'escupidor', 'escupidor', 'escupidor', 'coloso'];
    tipos.forEach((t, i) => lab.aparecer(t, -2.4 + (i % 4) * 1.6, 0, -2 - Math.floor(i / 4) * 2.2));
  };

  const fases: { nombre: string; preparar(): void }[] = [
    { nombre: 'alto (como se publica)', preparar: () => calidad('alto') },
    { nombre: 'medio', preparar: () => calidad('medio') },
    { nombre: 'bajo', preparar: () => calidad('bajo') },
    { nombre: 'bajo, sin arma', preparar: () => { d.vista.superponer(null); } },
    { nombre: 'bajo, sin arma, ½ resolución', preparar: () => escala(0.3) },
    { nombre: 'bajo, sin nivel (solo arma)', preparar: () => { calidad('bajo'); d.vista.superponer(superpuesta); if (v.nivel) v.nivel.grupo.visible = false; } },
    { nombre: 'bajo + 12 drones', preparar: () => { if (v.nivel) v.nivel.grupo.visible = true; drones(); } },
    { nombre: 'alto + 12 drones', preparar: () => calidad('alto') },
    { nombre: 'bajo + 12 drones, sin dibujar', preparar: () => calidad('bajo') },
  ];

  let i = -1;
  let t0 = performance.now();
  let tFase = 0;
  let cuadros = 0, sim = 0, dib = 0, peor = 0, tMedido = 0;
  const siguiente = () => {
    i++;
    tFase = 0; cuadros = 0; sim = 0; dib = 0; peor = 0; tMedido = 0;
    if (i < fases.length) {
      try { fases[i].preparar(); } catch (e) { lineas.push(`${fases[i].nombre}: error ${String(e).slice(0, 60)}`); }
    }
  };
  const fin = () => {
    pintar('\nTerminado. Pulsa «Copiar resultado» y pégalo en el chat (o haz una captura).');
    boton.style.display = 'block';
    boton.onclick = () => {
      const t = [...cabecera, ...lineas].join('\n');
      navigator.clipboard?.writeText(t).then(() => { boton.textContent = 'Copiado'; }, () => { boton.textContent = 'No se pudo copiar: haz una captura'; });
    };
  };
  const marco = (t: number) => {
    const dt = Math.min((t - t0) / 1000, 0.25);
    t0 = t;
    const sinDibujar = i === fases.length - 1;
    const a = performance.now();
    d.avanzar(dt);
    const b = performance.now();
    if (!sinDibujar) d.dibujar();
    const c = performance.now();
    tFase += dt;
    if (tFase > ESPERA) {
      cuadros++; tMedido += dt; sim += b - a; dib += c - b; peor = Math.max(peor, dt * 1000);
    }
    if (tFase > ESPERA + MEDIDA && cuadros > 0) {
      const inf = d.vista.info();
      const m: Medida = { nombre: fases[i].nombre, fps: cuadros / tMedido, sim: sim / cuadros, dib: dib / cuadros, peor,
        llamadas: inf.llamadas, triangulos: inf.triangulos, px: tamBufer() };
      lineas.push(`${m.nombre.padEnd(28)} ${m.fps.toFixed(0).padStart(4)}  ${m.sim.toFixed(1).padStart(6)}  ${m.dib.toFixed(1).padStart(6)}  ${m.peor.toFixed(0).padStart(6)}  ${String(m.llamadas).padStart(4)}  ${String(m.triangulos).padStart(6)}  ${m.px}`);
      siguiente();
      if (i >= fases.length) { fin(); return; }
    }
    pintar(i < fases.length ? `\nMidiendo ${i + 1}/${fases.length}: ${fases[i].nombre}… (no toques la pantalla)` : '');
    requestAnimationFrame(marco);
  };
  // Espera a que el arma y los drones hayan cargado (como mucho 20 s) para medir lo que se juega.
  const inicio = performance.now();
  const esperar = () => {
    const listo = lab.armaVista().cargado && lab.reptadores().cargado && lab.escupidores().cargado && lab.colosos().cargado;
    if (!listo && performance.now() - inicio < 20000) { pintar('\nCargando modelos…'); setTimeout(esperar, 250); return; }
    if (!listo) {
      const est = (n: string, e: any) => `${n}: ${e.cargado ? 'ok' : 'NO'}${e.error ? ' (' + String(e.error).slice(0, 90) + ')' : ''}`;
      lineas.push('AVISO: algún modelo no cargó en 20 s → ' + [est('arma', lab.armaVista()), est('reptador', lab.reptadores()),
        est('escupidor', lab.escupidores()), est('coloso', lab.colosos())].join(' · '));
    }
    superpuesta = v.superpuesta; // el arma se engancha al terminar de cargar
    t0 = performance.now();
    siguiente();
    requestAnimationFrame(marco);
  };
  esperar();
}
