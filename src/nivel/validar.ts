import type { DatosNivel, Vec3 } from './tipos';

const dentro = (p: Vec3, min: Vec3, max: Vec3) => p.every((v, i) => v >= min[i] && v <= max[i]);

/** Devuelve la lista de problemas del nivel; vacía si es válido. */
export function validarNivel(n: DatosNivel): string[] {
  const e: string[] = [];
  if (n.version !== 1) e.push(`versión no soportada: ${n.version}`);
  const { min, max } = n.limites;
  for (let i = 0; i < 3; i++) if (!(min[i] < max[i])) e.push(`limites: min < max falla en el eje ${i}`);
  if (!dentro(n.inicio.pos, min, max)) e.push('inicio fuera de limites');
  n.colisiones.forEach((c, k) => {
    for (let i = 0; i < 3; i++) if (!(c.min[i] < c.max[i])) e.push(`colisiones[${k}]: min < max falla en el eje ${i}`);
  });
  if (n.colisiones.length === 0) e.push('sin colisiones');
  n.luces.forEach((l, k) => {
    if (l.tipo !== 'techo' && l.tipo !== 'emergencia') e.push(`luces[${k}]: tipo desconocido`);
    if (!l.color.every((v) => v >= 0 && v <= 1)) e.push(`luces[${k}]: color fuera de 0..1`);
  });
  return e;
}
