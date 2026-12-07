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

# Escupidor KS-12

Enemigo a distancia: dron de soldadura y sellado de Kepler-9 reprogramado, que lanza glóbulos de sellante
corrosivo al rojo. Misma familia que el reptador (amarillo de seguridad, grises gastados, ojo-cámara rojo,
testigo ámbar), con otra silueta: alto y estrecho, sobre cuatro zancos casi verticales, cuerpo compacto a
0,53 m, torreta con un cañón corto y grueso y, a la espalda, un depósito vertical de sellante que brilla
en ámbar por encima de todo. A 15 m y en penumbra se distingue del reptador (bulto bajo y ancho con ojo
rojo) por la altura, las patas finas y ese farol naranja (`prueba/escupidor_silueta_15m.png`).

# Coloso KM-C2

Enemigo pesado: máquina bípeda de carga y demolición de Kepler-9, del mismo fabricante que el reptador (mismos
amarillos de seguridad, grises gastados y ojo-cámara rojo). Torso ancho y adelantado sin cuello, con la cabeza
sensora hundida entre dos hombreras facetadas; brazo izquierdo con **maza hidráulica** y brazo derecho con **pinza
de carga** de tres garras; piernas digitígradas (rodilla adelantada, tobillo atrasado y elevado) con pistones a la
vista y pies anchos con garras de anclaje. A la espalda, el **núcleo de refrigeración** emisivo azul-blanco entre
dos placas con franjas, bajo un radiador de aletas y sobre un dintel con el aviso «PELIGRO · NÚCLEO DE
REFRIGERACIÓN». Rótulos: `KM-C2` en el pecho y en las espinillas, `C2` en las hombreras, placa de carga en el
antebrazo de la pinza.

## Regenerar

```sh
nice blender -b -P tools/enemigos/escupidor.py -- prueba   # unos 6 min: atlas 1024, pocas muestras
nice blender -b -P tools/enemigos/escupidor.py             # unos 29 min: 11 de horneado y 11 de renders
```

Mismas variables que el reptador (`DERIVA_HILOS` ≤ 2, `DERIVA_PYTHON`, `DERIVA_UNIDAD` = `12` por defecto,
`DERIVA_EXPOSICION`, `DERIVA_GUARDAR_BLEND=1`) y `DERIVA_SIN_SILUETA=1` para saltarse el render comparativo.
Si la comprobación falla (nodos, jerarquía, pivotes, material, triángulos, texturas, alto 0,90 m, radio
0,40 m, boca a 0,70 m) sale con código 1 y lo explica en `prueba/escupidor_informe.json`.

## Archivos

Importa `piezas.py`, `pintura.py` y `marcas.py` (y `tools/armas/geo.py`, `sombreado.py`) sin modificarlos.

- `escupidor_piezas.py`: geometría, medidas, patas, puntos y rótulos proyectados.
- `escupidor_pintura.py`: añade a las tablas de `pintura.py` las zonas `liquido` y `sellante` y deriva su
  `Zona` para el hollín de la boca, la costra de sellante que gotea con su rescoldo, los chorretones a la
  altura del cuerpo y el brillo del líquido (más vivo abajo, burbujas, manchas en el cristal).
- `escupidor_marcas.py`: máscaras (`KS-12` en torreta y casco, número del techo, aviso de popa, placa
  «CORROSIVO» del depósito) con las herramientas de `marcas.py`.
- `escupidor.py`: orquesta UV, horneado, texturas, jerarquía, GLB, JSON, renders y comprobación.
- `prueba/escupidor_*.png`, `escupidor_atlas.webp`, `escupidor_informe.json`. Caché en `.cache/escupidor/`.

## Salida

- `public/enemigos/escupidor.glb`: sin imágenes, un material (`escupidor`). Raíz `escupidor` (origen en el
  suelo bajo el centro del cuerpo, mira hacia -z, arriba +y, metros; escala 1, ya mide lo de la tabla) →
  `cuerpo` → `torreta` → (`canon`, `deposito` → `deposito_liquido`), `testigo`, `pata<N>_coxa` →
  `pata<N>_femur` → `pata<N>_tibia`. Origen de cada parte en su articulación, sin rotación en reposo.
  Vacíos: `ojo` (torreta), `boca` (canon), `deposito_luz`, `testigo_luz`, `pata<N>_pie`.
- `public/enemigos/tex/escupidor_{col,nor,orm,emi}.webp`: color 2048; normales, ORM y emisivo 1024.
- `public/enemigos/escupidor.json`: mismo esquema que `reptador.json`, más `puntos.boca.dir`,
  `partes.canon.retroceso` y `partes.deposito_liquido.escala_vaciado`.

## Para la animación (ejes del juego)

- `torreta`: guiñada en y, ±90°. Con el cañón por debajo de -5°, no pasar de ±35° (rozaría las rodillas).
- `canon`: cabeceo en x, de -20° a +35° (positivo = la boca sube). Retroceso: trasladar el nodo +z local
  0,028 m en 0,05 s y volver en 0,30 s. `boca` a 0,221 m del pivote por -z local; en reposo, (0, 0,70, -0,346).
- `deposito_liquido`: pivote en el fondo del tubo; escala y de 1 (lleno) a ~0,08 (vacío). El pulso al
  disparar se hace modulando su emisión.
- Patas: 0 delantera izquierda, 1 delantera derecha, 2 trasera izquierda, 3 trasera derecha, a 40° de la
  transversal. Coxa 0,055 m, fémur 0,145 m, tibia 0,6025 m. Cadera a 0,50 m, rodilla a 0,60 m, pies a
  0,37 m del centro. Bisagras de fémur y tibia: positivo = levantar. Ojo-cámara a la izquierda del cañón.

## Presupuesto

- 13.299 triángulos (límite 14.000): cuerpo 3,6 k, torreta 2,5 k, cañón 1,5 k, depósito 0,9 k, patas 1,2 k
  cada una. Con 6 a la vez, 80 k.
- 1 material y 18 mallas (una por parte, con `deposito_liquido`): como el reptador, hay que instanciar por
  parte o pasarlo a malla con huesos.
- Texturas: 793 KB en total (límite 3 MB). GLB: 925 KB. Atlas al 44 %, 1,0 téxeles/mm en lo visible.
- Alto 0,891 m con la antena (0,888 el depósito), radio en planta 0,392 m (los pies), boca a 0,70 m.

nice blender -b -P tools/enemigos/coloso.py -- forma    # 1 min: solo geometría con colores planos (prueba/coloso_forma_*.png)
nice blender -b -P tools/enemigos/coloso.py -- prueba   # unos 6 min: atlas 1024, pocas muestras
nice blender -b -P tools/enemigos/coloso.py             # unos 55 min: calidad final
```

Mismas variables que el reptador (`DERIVA_HILOS` ≤ 2, `DERIVA_PYTHON`, `DERIVA_EXPOSICION`,
`DERIVA_GUARDAR_BLEND=1`); `DERIVA_UNIDAD` vale `C2` por defecto. Si la comprobación final falla (nodos,
jerarquía, pivotes, materiales, triángulos, texturas, alto, ancho, geometría bajo el suelo) sale con código 1 y lo
explica en `prueba/coloso_informe.json`.

## Archivos

- `coloso_geo.py`: medidas (pivotes, puntos, núcleo), torso, cabeza, núcleo, testigo y rótulos del torso.
- `coloso_extremidades.py`: brazos (hombro, antebrazo, maza, pinza), piernas (muslo, tibia, pie) y sus rótulos.
- `coloso_marcas.py`: máscaras de los rótulos; importa las utilidades de `marcas.py` (que de paso escribe las del
  reptador en la misma carpeta de caché, sin efecto).
- `coloso_escena.py`: renders de estudio y del pasillo con el lightmap del nivel.
- `coloso.py`: orquesta todo (mismos pasos que `reptador.py`). Importa `piezas.py` (loft, tubo, cilindro,
  cápsula, perno…), `pintura.py` (zonas, horneado) y `marcas.py` sin modificarlos; la zona `nucleo` se añade en
  memoria a `pintura.ZONA` y `pintura.EMISION`.
- Las escalas de ruido, arañazos y franjas de `pintura.py` están en metros pensadas para un dron de 0,5 m: el
  coloso se hornea encogido a 0,4 (desconchones y franjas 2,5 veces más grandes, a la medida de la máquina y de
  la densidad del atlas) y se devuelve a escala real antes de exportar.
- `prueba/coloso_*.png`: tres cuartos, lateral, arriba, trasero, frente y pasillo a 4 y 10 m (ojos a 1,65 m,
  90° horizontales, sonda `sonda1.webp`); `prueba/coloso_atlas.webp` y `prueba/coloso_informe.json`.

## Salida

- `public/enemigos/coloso.glb`: sin imágenes, un material (`coloso`). Nodo raíz `coloso` → `torso` →
  `cabeza`, `nucleo`, `testigo`, `brazo_{i,d}_hombro` → `brazo_{i,d}_antebrazo` → `brazo_i_maza` /
  `brazo_d_pinza`, y `pierna_{i,d}_muslo` → `pierna_{i,d}_tibia` → `pierna_{i,d}_pie`. Cada parte tiene su
  origen en la articulación y ninguna rotación en reposo. Vacíos: `ojo`, `ojo_menor_i`, `ojo_menor_d`,
  `nucleo_centro`, `punta_maza`, `punta_pinza`, `testigo_luz`, `pie_i`, `pie_d`.
- `public/enemigos/tex/coloso_{col,nor,orm,emi}.webp`: color 2048; normales, ORM y emisivo 1024.
- `public/enemigos/coloso.json`: el esquema del reptador (partes con pivotes, ejes y rangos, puntos, materiales)
  con `brazos` y `piernas` en lugar de `patas` (longitudes de los segmentos, articulaciones, pies en reposo y
  ángulos de reposo) y un bloque `nucleo` (centro, radio, medio alto y radio de impacto del punto débil).

## Animación por código

- Brazos y piernas son cadenas planas: cada una vive en un plano x = cte y todas las bisagras (hombro en
  elevación, codo, muñeca, cadera, rodilla, tobillo) giran sobre +x del juego. Positivo = la punta del segmento
  va hacia delante y arriba. IK de dos huesos en el plano yz.
- Pierna: muslo 0,439 m, tibia 0,460 m, tobillo → apoyo 0,345 m; cadera a 1,00 m, rodilla adelantada
  (z = -0,20), tobillo atrasado a 0,30 m del suelo; pies en reposo en (±0,33, 0, -0,04). Doblar la rodilla es
  negativo. Mantener la planta paralela al suelo con el tobillo.
- Brazo: 0,484 m de hombro a codo; antebrazo 0,439 (maza) y 0,481 (pinza); de la muñeca a la cara de la maza
  0,68 m y a las puntas de la pinza 0,48 m. En reposo la cara de la maza queda a 0,29 m del suelo. La cadena
  estirada mide 1,60 m y el hombro está a 1,72 m: para que la maza toque el suelo en el golpe hay que agacharse
  (doblar rodillas, unos 0,15 m) e inclinar el torso hacia delante mientras el hombro baja de ~110° a ~0°.
- El torso es la pelvis y el pecho en una pieza (pivote a 1,02 m): las piernas cuelgan de él.
- Núcleo: centro (0; 1,50; 0,33) en el espacio del modelo, radio 0,10, medio alto 0,23, abierto hacia +z
  (detrás). Para ponerlo naranja: clonar el material para el nodo `nucleo` y multiplicar `emissive`; sus anillos
  oscuros no emiten y siguen oscuros.

## Medidas y presupuesto

Radio de colisión 0,75 m y altura 2,2 m (tabla de `src/sim/datos/enemigos.ts`). Ancho 1,54 m (hombreras),
alto 2,16 m (chimeneas), largo 1,26 m. Cuerpo, hombreras y piernas caben en el radio de 0,75 m; la maza y la
pinza sobresalen por delante hasta 1,06 m del centro (dentro del alcance de 1,2 m del golpe). Cabe por el pasillo
de la estación (2,26 m entre pilares, techo a 2,53 m).
