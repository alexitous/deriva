import { describe, expect, it } from 'vitest';
import datos from '../nivel/estacion.json';
import { ATLAS, lodMaximoAtlas, MARGEN_ATLAS, PINTADOS, varianteDeCalidad } from './materiales';

describe('materiales del nivel', () => {
  it('el mipmap de los atlas no pasa del nivel en que el filtrado sale del margen de la celda', () => {
    // margen de 4 px en 1024: hasta el nivel 3 (téxel de 8 px, medio téxel = 4 px)
    expect(lodMaximoAtlas(1024)).toBeCloseTo(3, 1);
    const L = lodMaximoAtlas(1024);
    expect((2 ** L) / 2).toBeLessThanOrEqual(MARGEN_ATLAS * 1024 + 1e-9);
    expect(lodMaximoAtlas(512)).toBeCloseTo(2, 1);
  });

  it('los atlas y los pintados existen en estacion.json', () => {
    const nombres = Object.keys(datos.materiales);
    for (const n of [...ATLAS, ...PINTADOS]) expect(nombres).toContain(n);
  });

  it('en calidad baja se quitan el paralaje y la suciedad sobre los reflejos', () => {
    expect(varianteDeCalidad('alto')).toEqual({ paralaje: true, sucReflejos: true });
    expect(varianteDeCalidad('medio')).toEqual({ paralaje: true, sucReflejos: true });
    expect(varianteDeCalidad('bajo')).toEqual({ paralaje: false, sucReflejos: false });
  });
});
