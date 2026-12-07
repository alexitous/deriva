import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { contarLuces, LuzCompartida, luzCompartida, MAX_LUCES_DINAMICAS, type VistaLuz } from './luzCompartida';

const P = new THREE.Vector3(1, 2, 3);
const ROJO = new THREE.Color(1, 0, 0), AZUL = new THREE.Color(0, 0, 1);

describe('luz puntual compartida', () => {
  it('el fogonazo gana al dron, sea cual sea el orden', () => {
    const l = new LuzCompartida();
    l.empezar();
    expect(l.pedir('reptador', P, ROJO, 1, 3)).toBe(true);
    expect(l.pedir('fogonazo', P, AZUL, 35, 8)).toBe(true);
    expect(l.dueño).toBe('fogonazo');
    expect(l.luz.color.b).toBe(1);
    l.empezar();
    expect(l.pedir('fogonazo', P, AZUL, 35, 8)).toBe(true);
    expect(l.pedir('reptador', P, ROJO, 1, 3)).toBe(false);
    expect(l.luz.intensity).toBe(35);
  });

  it('se apaga al empezar cada fotograma y una intensidad 0 no la reclama', () => {
    const l = new LuzCompartida();
    l.pedir('reptador', P, ROJO, 1, 3);
    l.empezar();
    expect(l.luz.intensity).toBe(0);
    expect(l.dueño).toBe(null);
    expect(l.pedir('fogonazo', P, AZUL, 0, 8)).toBe(false);
    expect(l.pedir('reptador', P, ROJO, 0.5, 3)).toBe(true);
  });

  it('deshabilitada (calidad baja) no da luz y sale de la cuenta', () => {
    const escena = new THREE.Scene();
    const l = new LuzCompartida();
    escena.add(l.luz);
    l.habilitar(false);
    expect(l.pedir('fogonazo', P, AZUL, 35, 8)).toBe(false);
    expect(contarLuces(escena).presentes).toBe(0);
  });

  it('una sola por vista, con su gancho de inicio registrado antes que los demás', () => {
    const escena = new THREE.Scene();
    const ganchos: (() => void)[] = [];
    const vista: VistaLuz = { anadir: (o) => escena.add(o), alDibujar: (fn) => ganchos.push(() => fn(new THREE.PerspectiveCamera(), 0)) };
    const a = luzCompartida(vista);
    expect(luzCompartida(vista)).toBe(a);
    expect(ganchos.length).toBe(1);
    a.pedir('reptador', P, ROJO, 1, 3);
    ganchos[0]();
    expect(a.luz.intensity).toBe(0);
  });

  it('linterna, baliza y la compartida activas a la vez no pasan de 3; la hemisférica no cuenta', () => {
    const escena = new THREE.Scene();
    const linterna = new THREE.SpotLight(0xffffff, 110), baliza = new THREE.SpotLight(0xff0000, 5);
    const l = new LuzCompartida();
    escena.add(linterna, baliza, l.luz, new THREE.HemisphereLight());
    l.empezar();
    l.pedir('reptador', P, ROJO, 1, 3);
    l.pedir('fogonazo', P, AZUL, 35, 8);
    const c = contarLuces(escena, new THREE.Scene());
    expect(c.presentes).toBe(3);
    expect(c.activas).toBeLessThanOrEqual(MAX_LUCES_DINAMICAS);
    linterna.intensity = 0;
    expect(contarLuces(escena).activas).toBe(2);
  });
});
