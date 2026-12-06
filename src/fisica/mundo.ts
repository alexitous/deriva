import RAPIER from '@dimforge/rapier3d-compat';
import type { DatosNivel, Vec3 } from '../nivel/tipos';

export const RADIO = 0.35;
export const ALTURA = 1.8;

/** Cuerpo cinemático de cápsula: el jugador lo mueve pidiendo desplazamientos. */
export interface CapsulaCinematica {
  /** Posición de los pies. */
  pos(): Vec3;
  colocar(x: number, y: number, z: number): void;
  /** Intenta desplazar la cápsula; devuelve si queda apoyada en el suelo. */
  mover(dx: number, dy: number, dz: number): { enSuelo: boolean };
  /** Cambia la altura de la cápsula manteniendo los pies donde están. */
  fijarAltura(altura: number): void;
  /** ¿Cabe una cápsula de esa altura en la posición actual (sin tocar nada)? */
  hayEspacio(altura: number): boolean;
}

/** Escalón máximo que se sube sin saltar. */
export const ESCALON = 0.3;
const TROZO_MAX = 5;

export class Mundo {
  private constructor(private readonly mundo: RAPIER.World) {}

  /** Carga el wasm de Rapier (una sola vez) y construye el mundo desde `colisiones`. */
  static async crear(datos: DatosNivel): Promise<Mundo> {
    await RAPIER.init();
    const w = new RAPIER.World({ x: 0, y: 0, z: 0 }); // la gravedad la aplica el jugador
    for (const c of datos.colisiones) {
      // Las cajas muy grandes se trocean: con un suelo de 20 m el controlador de Rapier hundía
      // la cápsula hasta 25 cm; con trozos de ≤ 5 m no ocurre.
      const n = [0, 1, 2].map((i) => Math.max(1, Math.ceil((c.max[i] - c.min[i]) / TROZO_MAX)));
      for (let ix = 0; ix < n[0]; ix++) for (let iy = 0; iy < n[1]; iy++) for (let iz = 0; iz < n[2]; iz++) {
        const idx = [ix, iy, iz];
        const lo = idx.map((k, i) => c.min[i] + ((c.max[i] - c.min[i]) * k) / n[i]);
        const hi = idx.map((k, i) => c.min[i] + ((c.max[i] - c.min[i]) * (k + 1)) / n[i]);
        w.createCollider(
          RAPIER.ColliderDesc.cuboid((hi[0] - lo[0]) / 2, (hi[1] - lo[1]) / 2, (hi[2] - lo[2]) / 2)
            .setTranslation((hi[0] + lo[0]) / 2, (hi[1] + lo[1]) / 2, (hi[2] + lo[2]) / 2),
        );
      }
    }
    w.step(); // actualiza las estructuras de consulta con los colliders estáticos
    return new Mundo(w);
  }

  crearCapsula(pies: Vec3): CapsulaCinematica {
    const w = this.mundo;
    let altura = ALTURA;
    const mitadDe = (h: number) => (h - 2 * RADIO) / 2; // mitad del tramo cilíndrico
    const cuerpo = w.createRigidBody(RAPIER.RigidBodyDesc.kinematicPositionBased());
    const col = w.createCollider(RAPIER.ColliderDesc.capsule(mitadDe(altura), RADIO), cuerpo);
    const ctl = w.createCharacterController(0.02);
    ctl.setUp({ x: 0, y: 1, z: 0 });
    ctl.enableSnapToGround(0.15);
    ctl.setMaxSlopeClimbAngle(Math.PI / 4);
    ctl.setSlideEnabled(true);
    ctl.enableAutostep(ESCALON, 0.3, false); // con anchura mínima menor la base redonda de la cápsula no sube
    const poner = (x: number, y: number, z: number) => cuerpo.setTranslation({ x, y, z }, true);
    // Propagar la posición al collider basta para las consultas del controlador. No se llama a `step`:
    // con suelos grandes el paso de simulación hundía la cápsula en el suelo (hasta 25 cm).
    const colocar = (x: number, y: number, z: number) => {
      poner(x, y + altura / 2, z);
      w.propagateModifiedBodyPositionsToColliders();
    };
    colocar(...pies);
    return {
      pos: () => {
        const t = cuerpo.translation();
        return [t.x, t.y - altura / 2, t.z];
      },
      colocar,
      mover: (dx, dy, dz) => {
        ctl.computeColliderMovement(col, { x: dx, y: dy, z: dz });
        const m = ctl.computedMovement();
        const t = cuerpo.translation();
        poner(t.x + m.x, t.y + m.y, t.z + m.z);
        w.propagateModifiedBodyPositionsToColliders();
        return { enSuelo: ctl.computedGrounded() };
      },
      fijarAltura: (h) => {
        const t = cuerpo.translation();
        const pies = t.y - altura / 2;
        altura = h;
        col.setHalfHeight(mitadDe(h));
        poner(t.x, pies + h / 2, t.z);
        w.propagateModifiedBodyPositionsToColliders();
      },
      hayEspacio: (h) => {
        const t = cuerpo.translation();
        const pies = t.y - altura / 2;
        // Algo más estrecha y despegada del suelo para no detectar suelo ni paredes rozando.
        const forma = new RAPIER.Capsule(mitadDe(h) - 0.02, RADIO - 0.02);
        const choca = w.intersectionWithShape(
          { x: t.x, y: pies + h / 2 + 0.02, z: t.z }, { x: 0, y: 0, z: 0, w: 1 }, forma,
          undefined, undefined, col,
        );
        return choca === null;
      },
    };
  }
}
