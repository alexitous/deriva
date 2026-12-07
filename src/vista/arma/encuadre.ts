// Encuadre del arma: misma óptica y colocación que el render de referencia de Blender
// (`tools/armas/prueba/primera_persona.png`, 75° horizontales en 16:9), anclada abajo a la derecha
// en cualquier proporción de pantalla.

import * as THREE from 'three';

/** Proporción y campo de visión horizontal del render de referencia. */
export const ASPECTO_REF = 16 / 9;
export const FOV_H_REF = 75;

/**
 * Cámara del render `primera_persona` en coordenadas del arma (origen en la empuñadura, cañón
 * hacia −z): `fusil.py` la pone en (−0,115, −0,125, 0,215) mirando a (−0,05, 0,55, 0,045) en
 * coordenadas de construcción de Blender, menos el punto `mano` (0, −0,0255, −0,01275), y
 * pasada a ejes del juego (x, z, −y).
 */
export const OJO_REF = new THREE.Vector3(-0.115, 0.22775, 0.0995);
export const MIRA_REF = new THREE.Vector3(-0.05, 0.05775, -0.5755);

/** Campo de visión vertical del render de referencia, en grados. */
export function fovVerticalRef(): number {
  return THREE.MathUtils.radToDeg(2 * Math.atan(Math.tan(THREE.MathUtils.degToRad(FOV_H_REF) / 2) / ASPECTO_REF));
}

/**
 * Pose del arma en el espacio de la cámara de primera persona (la inversa de la cámara de
 * referencia). `alejar` la retrasa a lo largo de la visual (m) y `bajar` la desplaza hacia abajo.
 */
export function poseBase(alejar = 0, bajar = 0, derecha = 0): THREE.Matrix4 {
  const cam = new THREE.Object3D();
  cam.position.copy(OJO_REF);
  // Object3D.lookAt orienta +z hacia el objetivo; las cámaras miran por −z: se mira al punto opuesto.
  cam.up.set(0, 1, 0);
  cam.lookAt(OJO_REF.clone().multiplyScalar(2).sub(MIRA_REF));
  cam.updateMatrix();
  const m = cam.matrix.clone().invert();
  const t = new THREE.Matrix4().makeTranslation(derecha, -bajar, -alejar);
  return t.multiply(m);
}

/**
 * Corrección en NDC para una pantalla de proporción `aspecto` dibujada con la proyección de la
 * referencia (16:9): x' = sx·x + tx, y' = sy·y + ty. Más ancha: misma altura, pegada al borde
 * derecho. Más estrecha (o vertical): mismo ancho, pegada al borde de abajo.
 */
export function anclaje(aspecto: number): { sx: number; sy: number; tx: number; ty: number } {
  if (aspecto >= ASPECTO_REF) {
    const sx = ASPECTO_REF / aspecto;
    return { sx, sy: 1, tx: 1 - sx, ty: 0 };
  }
  const sy = aspecto / ASPECTO_REF;
  return { sx: 1, sy, tx: 0, ty: -(1 - sy) };
}

/** Proyección del arma para una pantalla de proporción `aspecto` (en el sitio, en `destino`). */
export function proyeccion(destino: THREE.Matrix4, aspecto: number, cerca = 0.01, lejos = 4): THREE.Matrix4 {
  const fov = THREE.MathUtils.degToRad(fovVerticalRef());
  const top = cerca * Math.tan(fov / 2);
  const right = top * ASPECTO_REF;
  destino.makePerspective(-right, right, top, -top, cerca, lejos);
  const a = anclaje(aspecto);
  // En coordenadas de recorte: x_c' = sx·x_c + tx·w_c (w_c es la cuarta fila).
  const c = new THREE.Matrix4().set(
    a.sx, 0, 0, a.tx,
    0, a.sy, 0, a.ty,
    0, 0, 1, 0,
    0, 0, 0, 1,
  );
  return destino.premultiply(c);
}
