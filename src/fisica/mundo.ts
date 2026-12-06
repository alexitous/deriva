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
}

export class Mundo {
  private constructor(private readonly mundo: RAPIER.World) {}

  /** Carga el wasm de Rapier (una sola vez) y construye el mundo desde `colisiones`. */
  static async crear(datos: DatosNivel): Promise<Mundo> {
    await RAPIER.init();
    const w = new RAPIER.World({ x: 0, y: 0, z: 0 }); // la gravedad la aplica el jugador
    for (const c of datos.colisiones) {
      const d = RAPIER.ColliderDesc.cuboid(
        (c.max[0] - c.min[0]) / 2, (c.max[1] - c.min[1]) / 2, (c.max[2] - c.min[2]) / 2,
      ).setTranslation((c.max[0] + c.min[0]) / 2, (c.max[1] + c.min[1]) / 2, (c.max[2] + c.min[2]) / 2);
      w.createCollider(d);
    }
    w.step(); // actualiza las estructuras de consulta con los colliders estáticos
    return new Mundo(w);
  }

  crearCapsula(pies: Vec3): CapsulaCinematica {
    const w = this.mundo;
    const mitad = (ALTURA - 2 * RADIO) / 2; // mitad del tramo cilíndrico
    const centro = mitad + RADIO; // del suelo al centro de la cápsula
    const cuerpo = w.createRigidBody(RAPIER.RigidBodyDesc.kinematicPositionBased());
    const col = w.createCollider(RAPIER.ColliderDesc.capsule(mitad, RADIO), cuerpo);
    const ctl = w.createCharacterController(0.02);
    ctl.setUp({ x: 0, y: 1, z: 0 });
    ctl.enableSnapToGround(0.15);
    ctl.setMaxSlopeClimbAngle(Math.PI / 4);
    ctl.setSlideEnabled(true);
    // `step` propaga la posición del cuerpo a su collider; sin él las consultas usan la posición vieja.
    const colocar = (x: number, y: number, z: number) => {
      cuerpo.setTranslation({ x, y: y + centro, z }, true);
      w.step();
    };
    colocar(...pies);
    return {
      pos: () => {
        const t = cuerpo.translation();
        return [t.x, t.y - centro, t.z];
      },
      colocar,
      mover: (dx, dy, dz) => {
        ctl.computeColliderMovement(col, { x: dx, y: dy, z: dz });
        const m = ctl.computedMovement();
        const t = cuerpo.translation();
        cuerpo.setTranslation({ x: t.x + m.x, y: t.y + m.y, z: t.z + m.z }, true);
        w.step();
        return { enSuelo: ctl.computedGrounded() };
      },
    };
  }
}
