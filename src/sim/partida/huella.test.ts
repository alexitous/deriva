// Huella de la simulación (H5.2): las optimizaciones de CPU no deben cambiar el comportamiento. Una
// partida con semilla, con el jugador moviéndose y disparando al dron más cercano, produce siempre las
// mismas posiciones (bit a bit) y los mismos eventos; la huella se tomó con el código anterior a las
// optimizaciones. (Con límite de tiempo holgado: en un servidor cargado tarda varios segundos.)
import { describe, expect, it } from 'vitest';
import type { Vec3 } from '../../nivel/tipos';
import { nivelEstacion60 } from '../nav/nivelPrueba';
import { Partida } from './partida';

const DT = 1 / 60;

function huella(semilla: number, pasos: number, amontonar = false): string {
  const n = nivelEstacion60();
  const p = new Partida({ inicio: { pos: [-25, 0, -24], yaw: 0 }, limites: n.limites, colisiones: n.colisiones }, { semilla });
  const f = new Float64Array(1);
  const u = new Uint32Array(f.buffer);
  if (amontonar) {
    // Doce drones alrededor del jugador (como `?diag`): se separan y le rodean.
    const tipos = ['reptador', 'reptador', 'reptador', 'reptador', 'reptador', 'reptador', 'reptador', 'reptador', 'escupidor', 'escupidor', 'escupidor', 'coloso'] as const;
    tipos.forEach((t, i) => p.gestor.aparecer(t, [-27.4 + (i % 4) * 1.6, 0, -27 - Math.floor(i / 4) * 2.2]));
  }
  let h = 0x811c9dc5;
  const mezclar = (x: number) => {
    f[0] = x;
    h = Math.imul(h ^ u[0], 0x01000193) >>> 0;
    h = Math.imul(h ^ u[1], 0x01000193) >>> 0;
  };
  let eventos = 0;
  for (let i = 0; i < pasos; i++) {
    const a = i * 0.004;
    const pos: Vec3 = [-25 + Math.cos(a) * 3, 0, -24 + Math.sin(a) * 3];
    const ojos: Vec3 = [pos[0], 1.65, pos[2]];
    let mira: Vec3 = [0, 0, -1];
    let dMin = Infinity;
    for (const d of p.gestor.vivos) {
      const v: Vec3 = [d.centro[0] - ojos[0], d.centro[1] - ojos[1], d.centro[2] - ojos[2]];
      const l = Math.hypot(...v);
      if (l < dMin) { dMin = l; mira = [v[0] / l, v[1] / l, v[2] / l]; }
    }
    p.paso(DT, { pos, ojos, mira, moviendose: true, gatillo: dMin < 25 && i % 3 !== 0, recargar: false });
    eventos += p.eventos.vaciar().length;
    if (i % 30 === 0) {
      for (const d of p.gestor.drones) {
        if (d.estado === 'inactivo') continue;
        mezclar(d.id); mezclar(d.pos[0]); mezclar(d.pos[1]); mezclar(d.pos[2]); mezclar(d.yaw); mezclar(d.vida);
      }
      mezclar(eventos);
    }
  }
  const e = p.estado();
  return `${h.toString(16)}·${eventos}·${e.oleada}·${e.puntuacion}·${p.gestor.activos}`;
}

describe('huella de la simulación', () => {
  it('una partida con semilla da exactamente lo mismo que antes de optimizar', () => {
    expect(huella(7, 60 * 120)).toBe('ae0cea8a·473·2·3100·0');
  }, 60000);

  it('doce drones amontonados alrededor del jugador dan exactamente lo mismo que antes de optimizar', () => {
    expect(huella(11, 60 * 20, true)).toBe('8cb906c0·192·1·1000·6');
  }, 60000);
});
