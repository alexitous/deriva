# Fusil de fusión M74-A «Cerbero»

Arma principal del jugador, modelada por código a partir del arte conceptual de Alex
(`ref/concepto.jpg`, vista lateral izquierda grande). Las piezas de `forma.py` están
definidas en píxeles de esa imagen y se convierten a metros (0,75 mm por píxel), así que
las proporciones son las del dibujo.

## Regenerar

```sh
nice blender -b -P tools/armas/fusil.py -- prueba   # unos 4 min: atlas a la mitad, pocas muestras
nice blender -b -P tools/armas/fusil.py             # unos 40 min: calidad final
```

Variables: `DERIVA_HILOS` (3 por defecto), `DERIVA_PYTHON` (python3 con Pillow),
`DERIVA_EXPOSICION`, `DERIVA_GUARDAR_BLEND=1`.

## Archivos

- `forma.py` — geometría (cajón, núcleo, guardamanos, cañón, raíl, visor, culata, empuñadura, cargador).
- `geo.py` — primitivas de superficie dura (extrusión, torno, booleanas, biseles).
- `sombreado.py` — materiales por zonas, desgaste por curvatura y oclusión, horneado al atlas.
- `rotulos.py` — grabados, etiquetas y pantallas (máscaras que se proyectan sobre el modelo).
- `fusil.py` — orquesta todo: UV, horneado, GLB, JSON, renders de `prueba/` y comprobación.

## Salida

- `public/armas/fusil.glb` — sin imágenes. Nodos: `fusil` (raíz), `cuerpo`, `cargador`,
  `palanca`, `gatillo`, y vacíos `boca`, `mira`, `mano`. Origen en la empuñadura, cañón
  hacia -Z, arriba +Y, metros. Materiales `fusil` (opaco) y `cristal` (vidrio del núcleo
  y lentes del visor).
- `public/armas/tex/fusil_{col,nor,orm,emi}.webp` — color 2048, normales 1024, oclusión/
  rugosidad/metal, emisivo.
- `public/armas/fusil.json` — partes, pivotes, recorridos, puntos, UV de la pantalla de
  munición (para que el juego pinte el contador encima) e intensidad emisiva.

## Datos

40.222 triángulos, 0,906 m de largo, texturas 0,7 MB, GLB 2,4 MB.

## Defectos conocidos

- El contador horneado en la pantalla trasera apenas se lee: el juego debe pintar los
  dígitos encima usando las UV de `fusil.json`.
- La empuñadura es más corta y simple que la del concepto.
- Solo se ha modelado con detalle el costado izquierdo (el que ve el jugador); el
  derecho es simétrico salvo cables, pantallas y palanca.
