import { describe, expect, it } from 'vitest';
import type { Vec3 } from '../../nivel/tipos';
import { DIST_MIN_APARICION, MAX_VIVOS, OLEADAS, type TipoEnemigo } from '../datos/oleadas';
import { Director, type ContextoDirector, type PuntoAparicion } from './director';
import { Marcador } from './marcador';
import { AlmacenMemoria, puntosPorDefecto, simularPartida } from './simular';

describe('tabla de oleadas', () => {
  it('es coherente con el diseño', () => {
    expect(OLEADAS.length).toBeGreaterThanOrEqual(8);
    for (const o of OLEADAS) {
      expect(o.maxSimultaneo).toBeLessThanOrEqual(MAX_VIVOS);
      expect(o.pausa).toBeGreaterThanOrEqual(20);
      expect(o.pausa).toBeLessThanOrEqual(30);
      if (o.jefe) expect(o.composicion.coloso).toBeGreaterThan(0);
      else expect(o.composicion.coloso).toBe(0);
    }
    // Primeros compases solo con reptadores; coloso como jefe a mitad y al final.
    expect(OLEADAS.slice(0, 2).every((o) => o.composicion.escupidor + o.composicion.coloso === 0)).toBe(true);
    const jefes = OLEADAS.map((o, i) => (o.jefe ? i + 1 : 0)).filter(Boolean);
    expect(jefes).toContain(Math.ceil(OLEADAS.length / 2));
    expect(jefes).toContain(OLEADAS.length);
    expect(OLEADAS.some((o) => o.objetivoExterior)).toBe(true);
  });
});

/** Juego mínimo: lleva la cuenta de lo que aparece y mata a todos cuando se le pide. */
function montar(semilla = 7, puntos: readonly PuntoAparicion[] = puntosPorDefecto(), jugadorPos: Vec3 = [0, 0, 0]) {
  const almacen = new AlmacenMemoria();
  const marcador = new Marcador(almacen);
  const director = new Director({ semilla, marcador });
  const vivos: TipoEnemigo[] = [];
  const apariciones: { tipo: TipoEnemigo; pos: Vec3; oleada: number }[] = [];
  const jugador = { pos: jugadorPos, vivo: true, yaw: 0 };
  const ctx: ContextoDirector = {
    get vivos() { return vivos.length; },
    jugador,
    puntos,
    aparecer: (tipo, pos) => {
      vivos.push(tipo);
      apariciones.push({ tipo, pos, oleada: director.numero });
    },
  };
  return { director, marcador, almacen, vivos, apariciones, jugador, ctx };
}

describe('director', () => {
  it('cada enemigo de cada oleada aparece exactamente una vez y nunca hay más de 15 vivos', () => {
    const m = montar();
    let pico = 0;
    for (let t = 0; t < 3600 && m.director.estado !== 'victoria'; t += 0.1) {
      m.director.paso(0.1, m.ctx);
      pico = Math.max(pico, m.vivos.length);
      if (m.director.objetivoActivo && m.director.pendientes === 0) m.director.completarObjetivo();
      // Un jugador lento: mata uno cada 1,5 s.
      if (Math.round(t * 10) % 15 === 0 && m.vivos.length) m.director.baja(m.vivos.shift()!);
    }
    expect(m.director.estado).toBe('victoria');
    expect(pico).toBeLessThanOrEqual(MAX_VIVOS);
    OLEADAS.forEach((o, i) => {
      const de = m.apariciones.filter((a) => a.oleada === i + 1);
      for (const tipo of ['reptador', 'escupidor', 'coloso'] as const) {
        expect(de.filter((a) => a.tipo === tipo).length).toBe(o.composicion[tipo]);
      }
    });
  });

  it('respeta el máximo simultáneo de cada oleada y no pierde enemigos si el juego rechaza la aparición', () => {
    const m = montar();
    let rechazos = 3;
    const ctx: ContextoDirector = {
      ...m.ctx,
      get vivos() { return m.vivos.length; },
      aparecer: (tipo, pos, zona) => {
        if (rechazos-- > 0) return false;
        return m.ctx.aparecer(tipo, pos, zona);
      },
    };
    for (let i = 0; i < 2000; i++) m.director.paso(0.1, ctx);
    // Sin bajas: se detiene en el tope de la primera oleada y no pasa de ahí.
    expect(m.vivos.length).toBe(OLEADAS[0].maxSimultaneo);
    expect(m.director.pendientes).toBe(OLEADAS[0].composicion.reptador - OLEADAS[0].maxSimultaneo);
    expect(rechazos).toBeLessThan(0);
  });

  it('las apariciones respetan la distancia mínima si hay puntos válidos', () => {
    const puntos: PuntoAparicion[] = [
      { pos: [3, 0, 0], zona: 'cerca' },
      { pos: [DIST_MIN_APARICION - 1, 0, 0], zona: 'casi' },
      { pos: [40, 0, 0], zona: 'a' },
      { pos: [0, 0, 45], zona: 'b' },
      { pos: [-30, 0, -30], zona: 'c' },
    ];
    const m = montar(3, puntos);
    for (let t = 0; t < 3600 && m.director.estado !== 'victoria'; t += 0.1) {
      m.director.paso(0.1, m.ctx);
      if (m.vivos.length > 0) m.director.baja(m.vivos.shift()!);
      if (m.director.objetivoActivo && m.director.pendientes === 0) m.director.completarObjetivo();
    }
    expect(m.apariciones.length).toBeGreaterThan(100);
    for (const a of m.apariciones) {
      expect(Math.hypot(a.pos[0], a.pos[1], a.pos[2])).toBeGreaterThanOrEqual(DIST_MIN_APARICION);
    }
    // Reparte entre varios puntos.
    expect(new Set(m.apariciones.map((a) => a.pos.join())).size).toBe(3);
  });

  it('evita puntos dentro de la vista inmediata del jugador', () => {
    // yaw 0 mira a -Z: el punto (0,0,-25) está de frente y cerca; (0,0,25) a la espalda.
    const puntos: PuntoAparicion[] = [
      { pos: [0, 0, -25], zona: 'frente' },
      { pos: [0, 0, 25], zona: 'espalda' },
    ];
    const m = montar(5, puntos);
    for (let i = 0; i < 300; i++) m.director.paso(0.1, m.ctx);
    expect(m.apariciones.length).toBeGreaterThan(0);
    expect(m.apariciones.every((a) => a.pos[2] === 25)).toBe(true);
  });

  it('si no hay ningún punto válido usa el más lejano', () => {
    const puntos: PuntoAparicion[] = [
      { pos: [2, 0, 0], zona: 'a' },
      { pos: [9, 0, 0], zona: 'b' },
      { pos: [5, 0, 0], zona: 'c' },
    ];
    const m = montar(1, puntos);
    for (let i = 0; i < 200; i++) m.director.paso(0.1, m.ctx);
    expect(m.apariciones.length).toBeGreaterThan(0);
    expect(m.apariciones.every((a) => a.pos[0] === 9)).toBe(true);
  });

  it('es determinista con la misma semilla y distinto con otra', () => {
    const correr = (semilla: number) => {
      const m = montar(semilla);
      for (let i = 0; i < 1500; i++) {
        m.director.paso(0.1, m.ctx);
        if (i % 12 === 0 && m.vivos.length) m.director.baja(m.vivos.shift()!);
      }
      return JSON.stringify(m.apariciones);
    };
    expect(correr(42)).toBe(correr(42));
    expect(correr(42)).not.toBe(correr(43));
  });

  it('emite los eventos del ciclo y salta la pausa', () => {
    const m = montar();
    m.director.paso(0.1, m.ctx);
    expect(m.director.estado).toBe('preparacion');
    m.director.saltarPausa();
    m.director.paso(0.1, m.ctx);
    expect(m.director.estado).toBe('oleada');
    const ev = m.director.eventos.vaciar();
    expect(ev.find((e) => e.tipo === 'oleada_inicio')).toMatchObject({ numero: 1, total: 8 });

    while (m.director.estado === 'oleada') {
      m.director.paso(0.1, m.ctx);
      if (m.vivos.length) m.director.baja(m.vivos.shift()!);
    }
    expect(m.director.estado).toBe('pausa');
    const ev2 = m.director.eventos.vaciar();
    expect(ev2.map((e) => e.tipo)).toContain('oleada_fin');
    expect(ev2.find((e) => e.tipo === 'pausa_inicio')).toMatchObject({ segundos: 20, siguiente: 2 });
    expect(ev2.filter((e) => e.tipo === 'creditos').length).toBeGreaterThan(8);

    m.director.saltarPausa();
    m.director.paso(0.1, m.ctx);
    expect(m.director.numero).toBe(2);
  });

  it('anuncia el jefe y exige el objetivo exterior para cerrar la oleada', () => {
    const m = montar();
    const ev: string[] = [];
    let objetivoAnunciado = 0;
    for (let t = 0; t < 3600 && m.director.numero < 5; t += 0.1) {
      m.director.paso(0.1, m.ctx);
      if (m.vivos.length) m.director.baja(m.vivos.shift()!);
      for (const e of m.director.eventos.vaciar()) {
        ev.push(e.tipo);
        if (e.tipo === 'objetivo_exterior') objetivoAnunciado = e.numero;
      }
      if (m.director.estado === 'oleada' && m.director.numero === 4 && m.director.pendientes === 0 && m.vivos.length === 0) {
        // Todo muerto, pero el objetivo sigue pendiente: la oleada no acaba.
        for (let i = 0; i < 50; i++) m.director.paso(0.1, m.ctx);
        expect(m.director.estado).toBe('oleada');
        m.director.completarObjetivo();
        m.director.paso(0.1, m.ctx);
        expect(m.director.estado).toBe('pausa');
      }
    }
    expect(objetivoAnunciado).toBe(4);
    for (let t = 0; t < 600 && m.director.numero < 5; t += 0.1) {
      m.director.saltarPausa();
      m.director.paso(0.1, m.ctx);
    }
    for (let t = 0; t < 600 && !ev.includes('jefe'); t += 0.1) {
      m.director.paso(0.1, m.ctx);
      if (m.vivos.length) m.director.baja(m.vivos.shift()!);
      for (const e of m.director.eventos.vaciar()) ev.push(e.tipo);
    }
    expect(ev).toContain('jefe');
  });

  it('derrota al morir el jugador y deja de avanzar', () => {
    const m = montar();
    m.director.saltarPausa();
    for (let i = 0; i < 100; i++) m.director.paso(0.1, m.ctx);
    m.jugador.vivo = false;
    m.director.paso(0.1, m.ctx);
    expect(m.director.estado).toBe('derrota');
    const antes = m.apariciones.length;
    m.jugador.vivo = true;
    for (let i = 0; i < 100; i++) m.director.paso(0.1, m.ctx);
    expect(m.apariciones.length).toBe(antes);
    expect(m.director.eventos.vaciar().filter((e) => e.tipo === 'derrota')).toHaveLength(1);
  });
});

describe('marcador', () => {
  it('suma créditos y puntos con multiplicador por rachas, y la racha caduca', () => {
    const mar = new Marcador(new AlmacenMemoria());
    mar.baja('reptador');
    expect(mar.puntuacion).toBe(100);
    for (let i = 0; i < 4; i++) mar.baja('reptador');
    expect(mar.multiplicador).toBe(1.5);
    expect(mar.creditos).toBe(50);
    mar.paso(10);
    expect(mar.racha).toBe(0);
    expect(mar.multiplicador).toBe(1);
    mar.oleadaSuperada();
    expect(mar.creditos).toBeGreaterThan(50);
  });

  it('gastar solo funciona si alcanzan los créditos', () => {
    const mar = new Marcador(new AlmacenMemoria());
    mar.baja('coloso');
    expect(mar.gastar(1000)).toBe(false);
    expect(mar.gastar(100)).toBe(true);
    expect(mar.creditos).toBe(50);
  });

  it('la mejor marca solo se escribe si se supera', () => {
    let escrituras = 0;
    const almacen = { v: 500 as number | null, leer() { return this.v; }, escribir(p: number) { escrituras++; this.v = p; } };
    const peor = new Marcador(almacen);
    peor.baja('reptador');
    expect(peor.finalizar()).toMatchObject({ nuevaMarca: false, mejor: 500 });
    expect(escrituras).toBe(0);

    const mejor = new Marcador(almacen);
    for (let i = 0; i < 10; i++) mejor.baja('escupidor');
    const r = mejor.finalizar();
    expect(r.nuevaMarca).toBe(true);
    expect(escrituras).toBe(1);
    expect(almacen.v).toBe(mejor.puntuacion);
    mejor.finalizar();
    expect(escrituras).toBe(1);
    // Igualar no cuenta como superar.
    const igual = new Marcador(almacen);
    igual.puntuacion = almacen.v!;
    igual.finalizar();
    expect(escrituras).toBe(1);
  });
});

describe('partida simulada', () => {
  it('con un jugador medio dura entre 10 y 15 minutos', () => {
    for (const semilla of [1, 2, 3]) {
      const r = simularPartida({ semilla, bajasPorSegundo: 0.7 });
      expect(r.resultado).toBe('victoria');
      expect(r.duracion).toBeGreaterThanOrEqual(10 * 60);
      expect(r.duracion).toBeLessThanOrEqual(15 * 60);
      expect(r.picoVivos).toBeLessThanOrEqual(MAX_VIVOS);
      expect(r.oleadasSuperadas).toBe(OLEADAS.length);
      const esperados = OLEADAS.reduce((s, o) => s + o.composicion.reptador + o.composicion.escupidor + o.composicion.coloso, 0);
      expect(r.enemigosTotales).toBe(esperados);
    }
  });

  it('un jugador lento tarda más y uno muy rápido no baja de 10 minutos', () => {
    const lento = simularPartida({ semilla: 1, bajasPorSegundo: 0.35 });
    const rapido = simularPartida({ semilla: 1, bajasPorSegundo: 3 });
    expect(lento.duracion).toBeGreaterThan(rapido.duracion);
    expect(rapido.duracion).toBeGreaterThanOrEqual(10 * 60);
  });

  it('termina en derrota si el jugador muere', () => {
    const r = simularPartida({ semilla: 1, bajasPorSegundo: 0.7, muereEn: 200 });
    expect(r.resultado).toBe('derrota');
    expect(r.eventos.filter((e) => e.tipo === 'derrota')).toHaveLength(1);
    expect(r.eventos.some((e) => e.tipo === 'victoria')).toBe(false);
    expect(r.duracion).toBeLessThan(205);
  });

  it('saltar las pausas acorta la partida y es determinista', () => {
    const normal = simularPartida({ semilla: 9, bajasPorSegundo: 0.7 });
    const corta = simularPartida({ semilla: 9, bajasPorSegundo: 0.7, saltaPausaTras: 2 });
    expect(corta.duracion).toBeLessThan(normal.duracion - 100);
    expect(simularPartida({ semilla: 9, bajasPorSegundo: 0.7 }).duracion).toBe(normal.duracion);
  });
});
