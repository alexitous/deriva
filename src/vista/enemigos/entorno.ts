// Luz de la zona y reflejos para los drones (común a los tres tipos): sonda de reflejos según dónde
// está la cámara (el panorama recortado de `sondasRecortadas`, el de las referencias), tinte de la
// zona con las luminarias de techo (`luzZona.ts`), el parpadeo de la averiada y el pulso de la
// baliza, y la calidad (en baja sin reflejos: menos metal y una luz ambiente).
import * as THREE from 'three';
import type { DatosNivel } from '../../nivel/tipos';
import type { Vista } from '../vista';
import { baliza, factorAveriada } from '../parpadeo';
import { tinte } from '../arma/luz';
import { sondasRecortadas } from '../arma/sondasRecortadas';
import { irradiancia, zonaDe, type CajaZona, type LuzTecho, type V3 } from './luzZona';
import type { UniformesReptador } from './material';

export class EntornoDrones {
  /** Materiales que reciben el mapa de la sonda y el ajuste de calidad. */
  readonly materiales: THREE.MeshStandardMaterial[] = [];
  /** Mallas que se compilan aunque estén ocultas (para no dar un tirón con el primer dron). */
  readonly mallas: THREE.Object3D[] = [];
  private nivelPreparado: unknown = null;
  private recortadas: (THREE.Texture | null)[] = [];
  private bajo: boolean | null = null;
  private sonda = -1;
  private luces: LuzTecho[] = [];
  private zonaLuces: number[] = [];
  private cajas: CajaZona[] = [];
  private factores: number[] = [];
  private refZonas: THREE.Color[] = [];
  private iAveriada = -1;
  private readonly irr: V3 = [0, 0, 0];
  private readonly cLocal = new THREE.Color();
  private tiempo = 0;
  private emerg: DatosNivel['luces'][number] | null | undefined;

  /**
   * `altura`: altura sobre los pies a la que se mide la luz del dron (y la de referencia en el punto
   * de captura de cada sonda).
   */
  constructor(
    private readonly vista: Vista, private readonly nivel: DatosNivel,
    private readonly uniformes: UniformesReptador, private readonly altura: number, private readonly nombre: string,
  ) {}

  get reflejos(): boolean {
    return !!this.materiales[0]?.envMap;
  }

  /** Mapa de reflejos de la sonda `i`: el recortado de las referencias, o el del nivel mientras tanto. */
  private mapaSonda(i: number): THREE.Texture | null {
    return this.recortadas[i] ?? this.vista.nivelCargado?.sondas[i]?.mapa ?? null;
  }

  private ponerEntorno(mapa: THREE.Texture | null): void {
    for (const m of this.materiales) m.envMap = mapa;
  }

  /** Luminarias de techo y zonas de las sondas para la luz aproximada de cada dron. */
  private prepararLuz(): void {
    const n = this.vista.nivelCargado;
    this.nivelPreparado = n;
    this.recortadasPedidas = false;
    this.luces = this.nivel.luces.filter((l) => l.tipo === 'techo').map((l) => ({ pos: l.pos, color: l.color }));
    this.cajas = n?.sondas.map((s) => s.caja) ?? [];
    this.zonaLuces = this.luces.map((l) => zonaDe(l.pos[0], l.pos[2], this.cajas));
    this.factores = this.luces.map(() => 1);
    const ip = n?.indiceParpadeo ?? -1;
    this.iAveriada = ip >= 0 ? this.luces.findIndex((l) => l.pos === this.nivel.luces[ip].pos) : -1;
    // referencia: la luz en el punto de captura de cada sonda, a la altura del dron
    this.refZonas = (n?.sondas ?? []).map((s) => {
      const r = irradiancia([s.pos[0], this.altura, s.pos[2]], this.luces, this.cajas, this.factores, [0, 0, 0], this.zonaLuces);
      return new THREE.Color(r[0], r[1], r[2]);
    });
  }

  /**
   * Sondas recortadas (prefiltrado con PMREM, caro): solo hacen falta con reflejos, así que en calidad
   * baja no se generan; se piden la primera vez que la calidad las usa.
   */
  private pedirRecortadas(): void {
    if (this.recortadasPedidas || !this.vista.nivelCargado) return;
    this.recortadasPedidas = true;
    sondasRecortadas(this.nivel, import.meta.env.BASE_URL + 'nivel/', this.vista.gl).then((t) => {
      this.recortadas = t;
      this.aplicarCalidad(true);
    }, (e) => console.error(`${this.nombre}: sin sondas recortadas`, e));
  }
  private recortadasPedidas = false;

  /** Ajusta materiales a la calidad (solo si cambia, salvo `forzar`). */
  aplicarCalidad(forzar: boolean): void {
    if (!this.materiales.length) return;
    const bajo = this.vista.calidad() === 'bajo';
    if (!bajo) this.pedirRecortadas();
    if (bajo === this.bajo && !forzar) return;
    this.bajo = bajo;
    this.ponerEntorno(!bajo ? this.mapaSonda(Math.max(0, this.sonda)) : null);
    // Sin reflejos el metal se vería negro: en bajo, menos metal y una luz ambiente.
    const sinMapa = bajo || !this.materiales[0].envMap;
    for (const m of this.materiales) {
      m.metalness = sinMapa ? 0.45 : 1;
      m.needsUpdate = true;
    }
    this.uniformes.uAmbiente.value.setRGB(0.05, 0.055, 0.06).multiplyScalar(sinMapa ? 1 : 0);
    // compila también los programas de las mallas aún ocultas (sin drones)
    const ocultas = this.mallas.filter((m) => !m.visible);
    for (const m of ocultas) m.visible = true;
    this.vista.precompilar();
    for (const m of ocultas) m.visible = false;
  }

  /** Al empezar cada fotograma: nivel recién cargado, calidad, sonda de la cámara y luminaria averiada. */
  fotograma(cam: THREE.Camera, tiempo: number): void {
    this.tiempo = tiempo;
    // el modelo puede cargar antes que el nivel: la luz de la zona se prepara cuando llega
    if (this.vista.nivelCargado !== this.nivelPreparado) {
      this.prepararLuz();
      this.aplicarCalidad(true);
    }
    this.aplicarCalidad(false);
    this.elegirSonda(cam);
    if (this.iAveriada >= 0) this.factores[this.iAveriada] = factorAveriada(tiempo);
  }

  /** Sonda para los reflejos: la que contiene a la cámara (o la más cercana). */
  private elegirSonda(cam: THREE.Camera): void {
    const sondas = this.vista.nivelCargado?.sondas ?? [];
    const p = cam.position;
    let mejor = -1, dMejor = Infinity;
    for (let i = 0; i < sondas.length; i++) {
      const s = sondas[i];
      const dentro = p.x >= s.caja.min[0] && p.x <= s.caja.max[0] && p.z >= s.caja.min[2] && p.z <= s.caja.max[2];
      const d = (dentro ? 0 : 100) + Math.hypot(p.x - s.pos[0], p.z - s.pos[2]);
      if (d < dMejor) { dMejor = d; mejor = i; }
    }
    if (mejor !== this.sonda) {
      this.sonda = mejor;
      if (!this.bajo && mejor >= 0) this.ponerEntorno(this.mapaSonda(mejor));
    }
  }

  /** Tinte de la luz de la zona para un dron con los pies en (x, y, z), en `out`, con el pulso de la baliza. */
  tinte(x: number, y: number, z: number, out: THREE.Color): THREE.Color {
    out.setRGB(1, 1, 1);
    if (this.sonda >= 0 && this.refZonas[this.sonda]) {
      const r = irradiancia([x, y + this.altura, z], this.luces, this.cajas, this.factores, this.irr, this.zonaLuces);
      tinte(this.cLocal.setRGB(r[0], r[1], r[2]), this.refZonas[this.sonda], out, 0.12, 1.8);
    }
    const emerg = (this.emerg ??= this.nivel.luces.find((l) => l.tipo === 'emergencia') ?? null);
    if (emerg) {
      const d2 = (x - emerg.pos[0]) ** 2 + (y + this.altura - emerg.pos[1]) ** 2 + (z - emerg.pos[2]) ** 2;
      const k = d2 < 90 ? (0.35 * baliza(this.tiempo).pulso) / (1 + d2 * 0.12) * (1 - d2 / 90) : 0;
      out.r += k * emerg.color[0];
      out.g += k * emerg.color[1];
      out.b += k * emerg.color[2];
    }
    return out;
  }
}
