// Tipos mínimos del simplificador de meshoptimizer que trae three (sin .d.ts propio).
declare module 'three/examples/jsm/libs/meshopt_simplifier.module.js' {
  type Indices = Uint32Array | Uint16Array | Int32Array | Int16Array;
  type Bandera = 'LockBorder' | 'Sparse' | 'ErrorAbsolute' | 'Prune' | 'Regularize' | 'Permissive' | 'RegularizeLight';
  export const MeshoptSimplifier: {
    readonly ready: Promise<void>;
    readonly supported: boolean;
    simplify(indices: Indices, posiciones: Float32Array, paso: number, objetivo: number, error: number, banderas?: Bandera[]): [Uint32Array, number];
    simplifyWithAttributes(
      indices: Indices, posiciones: Float32Array, paso: number, atributos: Float32Array, pasoAtributos: number,
      pesos: number[], bloqueo: Uint8Array | null, objetivo: number, error: number, banderas?: Bandera[],
    ): [Uint32Array, number];
    /** Reescribe `indices` en el sitio; devuelve el reordenado (0xffffffff = sin usar) y los vértices únicos. */
    compactMesh(indices: Indices): [Uint32Array, number];
  };
}
