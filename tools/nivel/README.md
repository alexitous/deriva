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
| `DERIVA_CALIDAD` | `final` (lightmap 2048, 128 muestras; 48 para la averiada) o `prueba` (2048, 32 / 16 muestras) |
| `DERIVA_HILOS` | hilos de Cycles (3 por defecto; la máquina es compartida) |
| `DERIVA_TEXTURAS=1` | vuelve a procesar las texturas aunque ya existan |
| `DERIVA_PYTHON` | python3 con Pillow (WebP) para `texturas.py` y `comprobar.py`; si no, se busca en el PATH |
| `DERIVA_EXPOSICION` | exposición de los renders de prueba (1.0) |
| `DERIVA_GUARDAR_BLEND=1` | guarda `.cache/estacion.blend` para inspeccionar la escena |

Tiempos medidos en este servidor (4 CPU, 3 hilos de Cycles, con otros agentes trabajando; carga ~6):

- `prueba`: unos 32 min (bake principal 9 min, bake de la averiada 5 min, AO 1 min, sondas 7 min, renders 8 min).
- `final`: ver `prueba/informe.json` (`segundos`).

El lightmap se queda en 2048 px (unos 60 téxeles/m): a 4096 el lightmap, el de la averiada y el de suciedad
no caben en los 12 MB junto a las cuatro sondas HDR (≈1,3 MB cada una, el RLE de Radiance apenas comprime).

Si faltan texturas en `public/nivel/tex/`, `generar.py` ejecuta antes `texturas.py` (necesita red la
primera vez; las descargas quedan en `tools/nivel/.cache/`, que no se versiona).

## Qué escribe

Todo lo del contrato de `CLAUDE.md`, más los campos opcionales de la segunda pasada visual (H0.7):

- `public/nivel/estacion.glb` — 19 mallas, una por material, con `NORMAL`, `TEXCOORD_0`, `TEXCOORD_1` y
  `COLOR_0`. Sin imágenes. Unos 23.800 triángulos (presupuesto: 80.000).
- `public/nivel/lightmap.webp` — `clip(radiancia / k) ** (1/2.2)`, **sin** la luminaria averiada.
- `public/nivel/lightmap_averiada.webp` — solo la luz (directa + rebotes) de la luminaria averiada, con su
  propio `kAveriada`. Irradiancia total = lightmap + averiada · parpadeo.
- `public/nivel/suciedad.webp` — en la UV1, mismo tamaño que el lightmap, sin espacio de color:
  R = multiplicador del albedo (1 = limpio), G = desgaste (0-1), B = R.
- `public/nivel/tex/<material>_col.webp` (1024) y `_nor.webp` (512, normales OpenGL, verde arriba).
- `public/nivel/sonda0..3.webp` (como antes) y `sonda0..3.hdr` (Radiance RGBE lineal, 1024 × 512, con las
  luminarias visibles): 0 centro del módulo, 1 mitad del pasillo, 2 boca del pasillo, 3 fondo.
- `src/nivel/estacion.json` — inicio, límites, colisiones, luces, sondas, lightmap, suciedad y materiales.

Y para revisar: `tools/nivel/prueba/` (renders y `informe.json`) y `tools/nivel/creditos_texturas.json`.

### Detalles del contrato que conviene saber en el visor

- **UV0 ya viene dividida por `tile`** en los materiales que se repiten. `pared_panel`, `pared_baja`,
  `rotulos` y `pantalla` son **atlas** (cada cara lleva UV dentro de una celda, sin repetir): no hay que
  cambiar el modo de repetición, pero conviene no usar anisotropía alta ni mipmaps muy bajos en ellos.
- **UV1 / lightmap:** la imagen se guarda con la fila 0 arriba y las UV siguen la convención de glTF
  (`flipY = false`). `radiancia = k · valor ** 2.2`, **irradiancia difusa sin albedo**.
- **`COLOR_0`** (lineal, RGBA, A = 1): tinte por panel o pieza; multiplica el albedo. Los cables y
  asientos (`goma`) y las cajas de carga (`tuberia`) sacan casi todo su color de aquí: sin `COLOR_0` la
  goma se ve gris medio.
- **`suciedad`**: albedo × R. Con G (desgaste) alto, acercar el color a gris metal (~0,5), subir `metal`
  y bajar `rugosidad` (en los renders de prueba: mezcla 0,6 · G hacia gris 0,5 y metal = m + (1 − m)·0,6·G,
  solo en materiales pintados: paneles, puerta, aviso, tubería, techo, plástico, rótulos). Opcionalmente,
  atenuar los reflejos de las sondas con R.
- **`emisivo`** multiplica el color de la textura. `luz_techo`, `luz_tenue` y `luz_emergencia` no
  iluminan en el bake (la luz sale de luces de área); `pantalla` y `tira_luz` sí.
- **Luces:** `potencia` es la radiancia del difusor (la de la luz de área de Cycles: P / (π·A), con el color
  normalizado a luminancia 1, comprobado midiendo la sonda HDR); RGB = `potencia · color / max(color)`.
  `tamano` = [ancho en x, largo en z]. `averiada: true` marca la que parpadea (la del pasillo en z ≈ −6,
  la misma que elegía `elegirParpadeo`).
- **Sondas:** `.webp` como antes (con su `k`, luminarias recortadas a k); `.hdr` sin recortar (suavizado
  de 1 px y mantisa redondeada al 3 % para que ocupe menos). `caja` = volumen de la estancia.
- **Inicio:** `(0, 0, 1.9)` en el módulo, `yaw = 0` mirando hacia −z (el pasillo).
- **Colisiones:** 46 cajas, con los muebles nuevos (mesa de mando, asientos, armero, extintor, cajas, tapa
  caída). `comprobar.py` verifica además que los recorridos y cámaras de `tools/shot.mjs` quedan libres y
  que el pasillo tiene 2 m libres de lado a lado a 0,6-2 m de altura (drones de 1,5 m).

## Archivos

| Archivo | Qué hace |
| --- | --- |
| `generar.py` | Orquesta todo dentro de Blender: malla, UV1, materiales, luces, bake, denoise, GLB, JSON, sondas, renders, comprobación |
| `estacion.py` | Trazado: paredes de paneles (atlas, tinte, biseles, tornillos, rejillas, registros abiertos), chaflanes con tiras de luz, techos, marcos, foso con rejilla, puertas, mesa de mando, asientos, armero, taquillas, cajas con correas, extintor, botiquín, bandejas de cables, rótulos, señalización del suelo, luces, sondas y colisiones |
| `geo.py` | Primitivas en coordenadas de juego (cara, caja, caja biselada, caja orientada, prisma, cilindro, tubería, perno) con UV0 en caja o en atlas, color de vértice y cartas de lightmap |
| `suciedad.py` | Suciedad y desgaste por téxel de la UV1 (numpy): oclusión, mugre del suelo, rozaduras, chorretones, quemado |
| `texturas.py` | Descarga de Poly Haven, hoja de contactos y recompresión a WebP |
| `atlas.py` | Texturas compuestas con Pillow: atlas de paneles con variantes, rótulos, franjas de aviso, metal desnudo, goma, tira de luz, pantallas |
| `comprobar.py` | Validación del contrato (solo biblioteca estándar y Pillow) |

### Cómo se hace el lightmap

1. Cada cara plana es una carta rectangular en su propio plano (en metros); un cilindro entero es una
   carta desenrollada. Las cartas se giran para que el lado largo quede horizontal y se empaquetan en
   estantes; la densidad de téxeles se elige con una búsqueda binaria (unos 69 téxeles/m a 2048 px).
   El fondo de las juntas, los emisivos y lo que queda bajo la rejilla llevan menos densidad.
2. Antes: bakes de posición, normal y oclusión (AO, 0,35 m) para calcular `suciedad.webp`, que entra
   también en el albedo del bake (los rebotes ya salen sucios).
   Bake `DIFFUSE` con directa + indirecta y sin color, en imagen flotante, dos veces: todas las luces
   menos la averiada (con pantallas y tiras de luz), y solo la averiada. En el bake el material no
   tiene metal ni mapa de normales (con metal = 1 Cycles no tendría parte difusa que hornear).
3. Denoise con OIDN del compositor de Blender, volcado a `.cache/lm.npy` y codificado a WebP con
   `ffmpeg` (el Python de Blender trae numpy pero no Pillow).
4. `k` se elige para que el percentil 99,5 de los téxeles cubiertos quede en 0,9 (como mínimo 1);
   `kAveriada`, igual pero sin mínimo de 1.

## Texturas (todas CC0, de [Poly Haven](https://polyhaven.com))

Elegidas mirando `prueba/hoja_texturas.jpg` (cada candidata repetida 2 × 2 para ver el mosaico) y
corregidas después de ver los renders de prueba. A algunas se les baja la saturación o se multiplica el
color (`ELEGIDAS` en `texturas.py`).

| Material | Textura | Autores | Uso |
| --- | --- | --- | --- |
| `suelo_metal` | [metal_plate](https://polyhaven.com/a/metal_plate) | Rob Tuytel | placas de chapa estriada del suelo (desaturada) |
| `pared_panel` | [rusty_metal_sheet](https://polyhaven.com/a/rusty_metal_sheet) (base) | Amal Kumar | atlas 2 × 2 de paneles altos pintados de gris claro: liso, dos piezas con rejilla estampada, franja de aviso con estarcido, rótulo de servicio; tornillos, cantos gastados |
| `pared_baja` | [rusty_metal_sheet](https://polyhaven.com/a/rusty_metal_sheet) (base) | Amal Kumar | atlas 2 × 2 de paneles bajos azul pizarra: liso, rejilla, franja de aviso, chapa de patada |
| `estructura` | [green_metal_rust](https://polyhaven.com/a/green_metal_rust) | Rob Tuytel | marcos, rejillas, refuerzos (casi sin saturación: gris metal) |
| `techo` | [painted_metal_shutter](https://polyhaven.com/a/painted_metal_shutter) | Dario Barresi, Rico Cilliers, Charlotte Baglioni | paneles de techo y chaflanes |
| `conducto` | [corrugated_iron_02](https://polyhaven.com/a/corrugated_iron_02) | Jenelle van Heerden, Sergej Majboroda | conducto de ventilación |
| `tuberia` | [rusty_painted_metal](https://polyhaven.com/a/rusty_painted_metal) | Amal Kumar | tuberías y cajas de carga |
| `puerta` | [blue_metal_plate](https://polyhaven.com/a/blue_metal_plate) | Rob Tuytel | hojas de puerta, taquillas, placas de sección |
| `plastico` | [weathered_pvc_tank](https://polyhaven.com/a/weathered_pvc_tank) | Amal Kumar | terminal, carcasas, difusor apagado |
| `fondo` | [concrete_tile_facade](https://polyhaven.com/a/concrete_tile_facade) | Charlotte Baglioni | fondo de juntas y foso (oscurecida) |
| `luz_techo`, `luz_tenue`, `luz_emergencia` | [weathered_pvc_tank](https://polyhaven.com/a/weathered_pvc_tank) | Amal Kumar | difusores (sin saturación; la de emergencia teñida de rojo) |
| `pantalla` | propia | `atlas.py` | atlas 2 × 2: mapa táctico, suministros, sensores, puerta bloqueada |
| `rotulos` | [rusty_metal_sheet](https://polyhaven.com/a/rusty_metal_sheet) (desgaste) | Amal Kumar | atlas 4 × 4: placas de sección C-01…C-05, rótulos, botiquín, extintor, alta tensión, correa, colores de cable, placas de identificación, flecha y línea del suelo |
| `aviso` | [rusty_painted_metal](https://polyhaven.com/a/rusty_painted_metal) (desgaste) | Amal Kumar | franjas amarillas y negras a 45° |
| `metal_desnudo` | [rusty_metal_sheet](https://polyhaven.com/a/rusty_metal_sheet) (manchas) | Amal Kumar | acero cepillado: pasamanos, tornillos, herrajes, asientos, cañones |
| `goma` | [rubberized_track](https://polyhaven.com/a/rubberized_track) (base) | ver créditos | goma y tejido gris neutro: el color lo da `COLOR_0` |
| `tira_luz` | propia | `atlas.py` | difusor de las tiras de luz |

Los paneles de H0 repetían la misma foto en mosaico y parecían plástico; desde H0.7 son atlas con una
celda por panel, tinte por panel (`COLOR_0`) y biseles reales. Descartadas antes, tras verlas en render: `painted_concrete_02` en paneles altos (a 1,6 m por repetición no
tiene detalle y la pared parecía de plástico blanco) y `concrete_tile_facade` en paneles bajos (su
cuadrícula parecía de azulejos de baño).

Licencia de todas: [CC0 1.0](https://polyhaven.com/license). No hace falta atribución, pero se acredita.
