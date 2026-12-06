# DERIVA — contexto para agentes

FPS espacial de supervivencia por oleadas para navegador, móvil primero.
Diseño: `docs/PROYECTO.md`. Hitos y reparto: `docs/HITOS.md`. Tu encargo: `docs/tareas/<id>.md`.

## Entorno

- Servidor Linux sin GPU ni pantalla, 4 CPU, 7 GB. Otros agentes trabajan a la vez:
  no lances procesos que ocupen todos los núcleos más de unos minutos.
- Si `node` o `npm` no están en el PATH:
  `export PATH=$PATH:/root/.hermes/tools/node-26.12.1-linux-x64/bin:/root/.hermes/tools/npm-12.2.2-linux-x64/bin`
- Chromium para pruebas: `/root/.hermes/tools/chromium-1248/chrome-linux64/chrome`
  (con `playwright-core` y `executablePath`). Solo GL por software:
  `--use-angle=swiftshader --enable-unsafe-swiftshader --ignore-gpu-blocklist`.
- Blender 5.3 en `/usr/local/bin/blender` (solo CPU, Cycles).
- Proyecto de referencia con la misma pila y un nivel bakeado que funciona:
  `/root/malagar-juego` (léelo, no lo modifiques). En especial `tools/shot.mjs`,
  `tools/escenario/` y `loadStreet` en `src/view.ts`.

## Reglas

- Idioma: español en README, comentarios, nombres de tests y textos de interfaz.
- Trabajas en tu propia rama y directorio. Modifica solo los archivos que tu encargo te
  asigna. Si necesitas tocar otro, no lo hagas: anótalo en tu informe final.
- No hagas `git push`, no crees repositorios y no toques nada fuera de tu directorio
  de trabajo.
- Al terminar: `npm test`, `npm run build` y `npm run verificar` deben pasar (si tu tarea
  toca código web). Mira tú mismo las capturas que genere la verificación.
- Haz commit de tu trabajo en tu rama con mensajes en español.
- Las versiones instaladas pueden ser más nuevas que las que recuerdas: consulta los
  `.d.ts` del paquete antes de usar una API.
- Escribe los módulos grandes en varias partes; un único archivo enorme de una vez falla.
- Informe final (tu última respuesta): qué has hecho, qué has verificado y cómo, qué NO
  funciona o no has podido comprobar, y qué archivos ajenos habría que tocar.

## Pila y órdenes

- TypeScript + three.js (WebGL 2) + Rapier (`@dimforge/rapier3d-compat`) + Vite
  (`base: './'`). Vitest para lógica pura. `playwright-core` para capturas.
- `npm test` → `vitest run`
- `npm run build` → `tsc --noEmit && vite build` (salida en `dist/`)
- `npm run verificar` → `xvfb-run -a node tools/shot.mjs` (sirve `dist/`, abre con
  `?capture`, maneja `window.lab`, comprueba estados, guarda PNG en `shots/`, sale con
  código distinto de 0 si algo falla)

## Estructura de archivos

- `src/main.ts` — arranque; solo conecta módulos.
- `src/sim/` — simulación pura, sin three ni DOM. Con tests.
- `src/fisica/` — mundo de Rapier.
- `src/jugador/` — controlador en primera persona.
- `src/entrada/` — táctil, teclado y ratón.
- `src/vista/` — three.js: render, carga de nivel, materiales, posprocesado.
- `src/nivel/` — datos del nivel (`estacion.json`) y sus tipos.
- `src/lab.ts` — ganchos de prueba.
- `public/nivel/` — GLB, lightmap y texturas.
- `tools/shot.mjs` — verificación con capturas.
- `tools/nivel/` — scripts de Blender que generan el nivel.

## Convenciones

- Coordenadas de juego: metros, Y arriba, sistema de three.js. El jugador mide 1,8 m,
  ojos a 1,65 m, cápsula de 0,35 m de radio.
- Paso fijo de 1/60 s con acumulador, máximo 3 pasos por fotograma.
- Todo lo aleatorio usa un generador con semilla.
- Parámetros de URL: `?capture` (reloj manual, sin RAF), `?shot` (oculta la interfaz).
- `window.lab`: `ready`, `step(dt, n, render = true)`, `look(yaw, pitch)`,
  `move(x, z)` (entrada de movimiento de -1 a 1), `teleport(x, y, z)`, `reset()`,
  `state()` → `{ pos, yaw, pitch, enSuelo, drawCalls, triangulos, fps }`.
- `<link rel="icon" href="data:,">` en `index.html`.

## Contrato del nivel

El script de Blender escribe estos archivos y el juego solo lee de ellos.

- `public/nivel/estacion.glb` — geometría, una malla por material, con `TEXCOORD_0`
  (texturas en mosaico) y `TEXCOORD_1` (lightmap). Sin imágenes incrustadas.
- `public/nivel/lightmap.webp` — lightmap codificado `clip(radiancia / k) ** (1/2.2)`.
- `public/nivel/tex/<material>_col.webp`, `<material>_nor.webp` — 1K color, 512 normales.
- `public/nivel/sonda<N>.webp` — panoramas equirectangulares para reflejos.
- `src/nivel/estacion.json`:

```json
{
  "version": 1,
  "inicio": { "pos": [0, 0, 0], "yaw": 0 },
  "limites": { "min": [-10, 0, -10], "max": [10, 4, 10] },
  "colisiones": [{ "min": [0, 0, 0], "max": [1, 1, 1] }],
  "luces": [{ "pos": [0, 3, 0], "color": [1, 0.9, 0.8], "tipo": "techo" }],
  "sondas": [{ "pos": [0, 1.6, 0], "archivo": "sonda0.webp" }],
  "lightmap": { "archivo": "lightmap.webp", "k": 4.0 },
  "materiales": {
    "suelo_metal": {
      "color": "tex/suelo_metal_col.webp", "normal": "tex/suelo_metal_nor.webp",
      "rugosidad": 0.5, "metal": 1.0, "tile": 2.0, "emisivo": [0, 0, 0]
    }
  }
}
```

  `colisiones` son cajas alineadas a los ejes en coordenadas de juego. `inicio.pos` es la
  posición de los pies. Las claves de `materiales` coinciden con los nombres de material
  del GLB. `tipo` de luz: `techo` o `emergencia`.

## Presupuestos (móvil de gama media)

- Menos de 100 llamadas de dibujo y 300.000 triángulos en pantalla.
- Texturas 1K de color y 512 de normales. Descarga inicial por debajo de 25 MB.
- Como mucho 3 luces dinámicas. El resto de la luz viene del lightmap.
- No subas un presupuesto sin medir.
