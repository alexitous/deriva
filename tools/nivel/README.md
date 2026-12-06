# Nivel: módulo central y pasillo de Kepler-9

Scripts de Blender que generan, sin intervención manual, el trozo de estación de H0: el **módulo
central** (8 × 6 m, 3 m hasta el casco) y un **pasillo** (2,5 × 12 m, 2,6 m) que acaba en una puerta
cerrada con piloto rojo de emergencia. Toda la luz estática va horneada en un lightmap.

## Regenerar

```sh
blender -b -P tools/nivel/generar.py                          # calidad final (por defecto)
DERIVA_CALIDAD=prueba blender -b -P tools/nivel/generar.py      # rápida
blender -b -P tools/nivel/generar.py -- prueba                # lo mismo que la anterior
```

Lánzalo con `nice` si hay más trabajo en la máquina. Variables opcionales:

| Variable | Efecto |
| --- | --- |
| `DERIVA_CALIDAD` | `final` (lightmap 2048, 256 muestras de bake) o `prueba` (1024, 48 muestras) |
| `DERIVA_HILOS` | hilos de Cycles (3 por defecto; la máquina es compartida) |
| `DERIVA_TEXTURAS=1` | vuelve a procesar las texturas aunque ya existan |
| `DERIVA_PYTHON` | python3 con Pillow (WebP) para `texturas.py` y `comprobar.py`; si no, se busca en el PATH |
| `DERIVA_EXPOSICION` | exposición de los renders de prueba (1.0) |
| `DERIVA_GUARDAR_BLEND=1` | guarda `.cache/estacion.blend` para inspeccionar la escena |

Tiempos medidos en este servidor (4 CPU, 3 hilos de Cycles, con otros agentes trabajando):

- `prueba`: unos 9-10 min (bake 1,5-2 min; el resto son sondas y renders de prueba).
- `final`: unos 41 min (bake de 2048 px a 256 muestras: 17,5 min; sondas: 7 min; renders de prueba: 17 min).

Si faltan texturas en `public/nivel/tex/`, `generar.py` ejecuta antes `texturas.py` (necesita red la
primera vez; las descargas quedan en `tools/nivel/.cache/`, que no se versiona).

## Qué escribe

Todo lo del contrato de `CLAUDE.md`:

- `public/nivel/estacion.glb` — 14 mallas, una por material, con `NORMAL`, `TEXCOORD_0` (mosaico) y
  `TEXCOORD_1` (lightmap). Sin imágenes. Unos 9.100 triángulos.
- `public/nivel/lightmap.webp` — `clip(radiancia / k) ** (1/2.2)`, con `k` en el JSON.
- `public/nivel/tex/<material>_col.webp` (1024) y `_nor.webp` (512, normales OpenGL, verde arriba).
- `public/nivel/sonda0.webp` (centro del módulo) y `sonda1.webp` (mitad del pasillo): panoramas
  equirectangulares 1024 × 512 renderizados en Cycles a 1,6 m.
- `src/nivel/estacion.json` — inicio, límites, colisiones, luces, sondas, lightmap y materiales.

Y para revisar: `tools/nivel/prueba/` (renders y `informe.json`) y `tools/nivel/creditos_texturas.json`.

### Detalles del contrato que conviene saber en el visor

- **UV0 ya viene dividida por `tile`.** `tile` (metros por repetición) es informativo: no hay que volver
  a escalar las UV en el juego.
- **UV1 / lightmap:** la imagen se guarda con la fila 0 arriba y las UV siguen la convención de glTF,
  así que en three.js se carga como cualquier textura de glTF (`flipY = false`). El color se decodifica
  con `radiancia = k · valor ** 2.2` y es **irradiancia difusa sin albedo**: el juego la multiplica por
  el color de la textura (con `metal` alto la parte difusa baja; el reflejo viene de las sondas).
- **`emisivo`** multiplica el color de la textura (radiancia lineal). Las luminarias (`luz_techo`,
  `luz_tenue`) y el piloto (`luz_emergencia`) no iluminan en el bake: la luz sale de una luz de área
  justo debajo de cada difusor (o de un punto delante del piloto). Las pantallas sí iluminan un poco.
- **Sondas:** centro del panorama = +x del juego, como `EquirectangularReflectionMapping` de three.js.
  Codificadas igual que el lightmap; cada entrada lleva su `k` (mismo valor que el lightmap).
- **`luces`** solo lista las que funcionan: 5 de techo encendidas, 2 tenues (su `color` ya va escalado)
  y 1 de emergencia roja sobre la puerta del fondo. Las luminarias apagadas no aparecen.
- **Inicio:** `(0, 0, 1.9)` en el módulo, `yaw = 0` mirando hacia −z (el pasillo).
- **Colisiones:** 37 cajas: suelos (cubren también la rejilla, que se pisa), techos, paredes por fuera
  de los paneles, marcos estructurales, jambas del paso, la puerta del fondo, la escotilla y los
  muebles grandes (terminal, taquillas, cajas, soporte vital). Los chaflanes del techo no tienen
  colisión propia (empiezan a 2,2-2,45 m, por encima del jugador). `comprobar.py` verifica que el suelo
  no tiene huecos y que el recinto está cerrado.

## Archivos

| Archivo | Qué hace |
| --- | --- |
| `generar.py` | Orquesta todo dentro de Blender: malla, UV1, materiales, luces, bake, denoise, GLB, JSON, sondas, renders, comprobación |
| `estacion.py` | Trazado: paredes de paneles, chaflanes, techos con luminarias empotradas, marcos, foso con rejilla, puertas, muebles, luces y colisiones |
| `geo.py` | Primitivas en coordenadas de juego (cara, caja, prisma, cilindro, tubería) con UV0 en caja y cartas de lightmap |
| `texturas.py` | Descarga de Poly Haven, hoja de contactos y recompresión a WebP |
| `comprobar.py` | Validación del contrato (solo biblioteca estándar y Pillow) |

### Cómo se hace el lightmap

1. Cada cara plana es una carta rectangular en su propio plano (en metros); un cilindro entero es una
   carta desenrollada. Las cartas se giran para que el lado largo quede horizontal y se empaquetan en
   estantes; la densidad de téxeles se elige con una búsqueda binaria (unos 69 téxeles/m a 2048 px).
   El fondo de las juntas, los emisivos y lo que queda bajo la rejilla llevan menos densidad.
2. Bake `DIFFUSE` con directa + indirecta y sin color, en imagen flotante. En el bake el material no
   tiene metal ni mapa de normales (con metal = 1 Cycles no tendría parte difusa que hornear).
3. Denoise con OIDN del compositor de Blender, volcado a `.cache/lm.npy` y codificado a WebP con
   `ffmpeg` (el Python de Blender trae numpy pero no Pillow).
4. `k` se elige para que el percentil 99,5 de los téxeles cubiertos quede en 0,9 (como mínimo 1).

## Texturas (todas CC0, de [Poly Haven](https://polyhaven.com))

Elegidas mirando `prueba/hoja_texturas.jpg` (cada candidata repetida 2 × 2 para ver el mosaico) y
corregidas después de ver los renders de prueba. A algunas se les baja la saturación o se multiplica el
color (`ELEGIDAS` en `texturas.py`).

| Material | Textura | Autores | Uso |
| --- | --- | --- | --- |
| `suelo_metal` | [metal_plate](https://polyhaven.com/a/metal_plate) | Rob Tuytel | placas de chapa estriada del suelo (desaturada) |
| `pared_panel` | [rusty_metal_sheet](https://polyhaven.com/a/rusty_metal_sheet) | Amal Kumar | paneles altos: chapa gris con manchas (desaturada) |
| `pared_baja` | [painted_concrete_02](https://polyhaven.com/a/painted_concrete_02) | Rob Tuytel | paneles bajos y zócalos, pintura oscura |
| `estructura` | [green_metal_rust](https://polyhaven.com/a/green_metal_rust) | Rob Tuytel | marcos, rejillas, refuerzos (casi sin saturación: gris metal) |
| `techo` | [painted_metal_shutter](https://polyhaven.com/a/painted_metal_shutter) | Dario Barresi, Rico Cilliers, Charlotte Baglioni | paneles de techo y chaflanes |
| `conducto` | [corrugated_iron_02](https://polyhaven.com/a/corrugated_iron_02) | Jenelle van Heerden, Sergej Majboroda | conducto de ventilación |
| `tuberia` | [rusty_painted_metal](https://polyhaven.com/a/rusty_painted_metal) | Amal Kumar | tuberías y cajas de carga |
| `puerta` | [blue_metal_plate](https://polyhaven.com/a/blue_metal_plate) | Rob Tuytel | hojas de puerta, taquillas, placas de sección |
| `plastico` | [weathered_pvc_tank](https://polyhaven.com/a/weathered_pvc_tank) | Amal Kumar | terminal, carcasas, difusor apagado |
| `fondo` | [concrete_tile_facade](https://polyhaven.com/a/concrete_tile_facade) | Charlotte Baglioni | fondo de juntas y foso (oscurecida) |
| `luz_techo`, `luz_tenue`, `luz_emergencia` | [weathered_pvc_tank](https://polyhaven.com/a/weathered_pvc_tank) | Amal Kumar | difusores (sin saturación; la de emergencia teñida de rojo) |
| `pantalla` | propia | generada por `texturas.py` | interfaz de terminal (CC0) |

Descartadas tras verlas en render: `painted_concrete_02` en paneles altos (a 1,6 m por repetición no
tiene detalle y la pared parecía de plástico blanco) y `concrete_tile_facade` en paneles bajos (su
cuadrícula parecía de azulejos de baño).

Licencia de todas: [CC0 1.0](https://polyhaven.com/license). No hace falta atribución, pero se acredita.
