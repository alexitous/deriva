# Reptador KM-07

Enemigo básico: dron de mantenimiento de Kepler-9 reprogramado. Seis patas de tres segmentos, cabeza
con ojo-cámara rojo, soldador de plasma (brazo izquierdo) y pinza de corte (brazo derecho), carcasa de
chapa amarilla y gris, batería en el lomo con testigo ámbar. Todo se genera por código en Blender con
la misma cadena que el fusil (`tools/armas/`), importando `geo.py` y `sombreado.py` sin modificarlos.

## Regenerar

```sh
nice blender -b -P tools/enemigos/reptador.py -- prueba   # unos 10 min: atlas 1024, pocas muestras
nice blender -b -P tools/enemigos/reptador.py             # unos 75 min: 48 de horneado y 26 de renders
```

Hornea y renderiza con 2 hilos de Cycles como mucho (`DERIVA_HILOS`, que no puede pasar de 2).
Otras variables: `DERIVA_PYTHON` (python3 con Pillow, para las máscaras), `DERIVA_UNIDAD` (número
pintado, `07` por defecto), `DERIVA_EXPOSICION`, `DERIVA_GUARDAR_BLEND=1`.

Si la comprobación final falla (nodos, jerarquía, pivotes, materiales, triángulos, tamaño de texturas,
alto, radio), el script sale con código 1 y lo explica en `prueba/informe.json`.

## Archivos

- `piezas.py`: geometría y medidas (pivotes, patas, puntos, rótulos proyectados).
- `pintura.py`: zonas de material (pintura desconchada, metal, goma, emisivos), quemaduras, suciedad y
  horneado al atlas.
- `marcas.py`: máscaras de los rótulos (`KM-07`, número del lomo, aviso de popa, placa de la batería).
- `reptador.py`: orquesta todo: UV, horneado, texturas, jerarquía, GLB, JSON, renders y comprobación.
- `prueba/`: renders de comprobación, hoja de texturas (`atlas.webp`) e `informe.json`.

## Salida

- `public/enemigos/reptador.glb`: sin imágenes, un material (`reptador`). Nodo raíz `reptador`
  (origen en el suelo bajo el centro del cuerpo, mira hacia -z, arriba +y, metros) → `cuerpo` →
  `cabeza`, `brazo_i`, `brazo_d`, `testigo`, `pata<N>_coxa` → `pata<N>_femur` → `pata<N>_tibia`.
  Cada parte tiene su origen en la articulación y ninguna rotación en reposo. Vacíos: `ojo`,
  `punta_soldador`, `punta_pinza`, `testigo_luz`, `pata<N>_pie`.
- `public/enemigos/tex/reptador_{col,nor,orm,emi}.webp`: color 2048, normales, ORM (oclusión,
  rugosidad, metal) y emisivo a 1024.
- `public/enemigos/reptador.json`: pivotes, ejes y rangos de giro, longitudes de las patas,
  posiciones de reposo, puntos, materiales y rutas.

## Presupuesto

- 17.124 triángulos (límite 18.000): cuerpo 5,6 k, cabeza 1,8 k, brazos 2,1 k, patas 1,25 k cada una.
- 1 material y 23 mallas (una por parte). Ojo: 23 llamadas de dibujo por dron; con 15 drones son 345.
  El juego debe instanciar por parte (`InstancedMesh` por cada una de las 23 mallas, 23 llamadas en
  total) o convertir el dron en una malla con huesos.
- Texturas: 815 KB en total (límite 3 MB). GLB: 1,16 MB.
- Atlas aprovechado al 41 % (empaquetado de Blender): 1,05 téxeles/mm en las caras visibles.

## Medidas

Radio de colisión 0,30 m y altura 0,45 m (tabla de `src/sim/datos/enemigos.ts`). El diseño de
0,75 × 0,45 × 0,35 m se ha encogido para caber: cuerpo, cabeza y herramientas dentro de 0,30 m en
planta; pies en reposo entre 0,24 y 0,29 m del centro; las rodillas traseras sobresalen hasta 0,35 m
(sus cubos). Alto 0,44 m con la antena (0,36 m sin ella).
