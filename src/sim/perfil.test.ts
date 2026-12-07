import { describe, expect, it } from 'vitest';
import { perfil, VENTANA } from './perfil';

describe('perfil de CPU por bloques', () => {
  it('media y peor de los últimos fotogramas cerrados', () => {
    const b = perfil.bloque('prueba.contador');
    perfil.reiniciar();
    for (let i = 0; i < 10; i++) {
      b.anadir(i % 2 ? 3 : 1);
      perfil.cerrarCuadro();
    }
    const r = perfil.resumen();
    expect(r.ms['prueba.contador']).toBeCloseTo(2);
    expect(r.peor['prueba.contador']).toBe(3);
    expect(r.cuadros).toBe(10);
  });

  it('solo guarda una ventana de fotogramas', () => {
    const b = perfil.bloque('prueba.ventana');
    perfil.reiniciar();
    for (let i = 0; i < VENTANA; i++) { b.anadir(100); perfil.cerrarCuadro(); }
    for (let i = 0; i < VENTANA; i++) { b.anadir(1); perfil.cerrarCuadro(); }
    expect(perfil.resumen().ms['prueba.ventana']).toBeCloseTo(1);
  });

  it('mide tiempo con `sumar` y el mismo bloque se reutiliza por nombre', () => {
    const b = perfil.bloque('prueba.tiempo');
    expect(perfil.bloque('prueba.tiempo')).toBe(b);
    perfil.reiniciar();
    const t0 = perfil.ahora() - 5;
    b.sumar(t0);
    perfil.cerrarCuadro();
    expect(perfil.resumen().ms['prueba.tiempo']).toBeGreaterThanOrEqual(5);
  });
});
