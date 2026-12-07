# DERIVA — Hitos, tareas y reparto entre agentes

Complementa a `docs/PROYECTO.md`. Cada hito termina publicado en GitHub Pages con enlace.

## Cómo se trabaja

- **Orquestador**: redacta el encargo de cada tarea (`docs/tareas/<id>.md`), lanza los
  agentes, revisa su trabajo, fusiona en `main`, ejecuta la verificación y publica.
- **Agentes**: instancias de Claude Code. Cada tarea corre en su propia rama
  (`tarea/<id>`) y su propio directorio de trabajo, con archivos asignados en exclusiva
  para que dos agentes en paralelo no se pisen.
- **Oleadas**: dentro de un hito, las tareas sin dependencias entre sí se lanzan a la vez
  (máximo 3 agentes; el servidor tiene 4 CPU y 7 GB). La siguiente oleada sale cuando la
  anterior está fusionada y verificada.
- **Una tarea está hecha** cuando pasan `npm test`, `npm run build` y `npm run verificar`,
  y el orquestador ha mirado las capturas.
- Los encargos detallados de un hito se redactan al empezarlo, sobre el código real que
  dejó el hito anterior.

## Criterio de asignación de modelo

- **Opus** — tareas difíciles: calidad visual (iluminación, modelos, sombreado), física y
  control en gravedad cero, IA de navegación, rendimiento. Un error aquí cuesta rehacer.
- **Sonnet** — funcionalidades normales con especificación clara: sistemas de juego,
  simulación con tests, interfaz, integración.
- **Haiku** — trabajo mecánico: configuración, tablas de datos, textos, README, créditos.

## H0 — Prueba visual

Objetivo: una sala y un pasillo con la iluminación final, recorribles en móvil. Decide si
el nivel visual convence antes de construir el resto.

- **H0.1 Base del proyecto** — Sonnet — oleada 1
  Vite + TypeScript + three.js + Rapier, bucle de paso fijo, modo `?capture`,
  `window.lab`, script de verificación con capturas, tests.
- **H0.2 Sala y pasillo bakeados** — Opus — oleada 1
  Script de Blender que genera la geometría, texturas PBR CC0, lightmap en Cycles,
  exportación a GLB + JSON de juego.
- **H0.5 Publicación automática y README** — Haiku — oleada 1
  Flujo de GitHub Actions (tests → build → Pages) y README con mapa de archivos.
- **H0.3 Jugador y controles** — Sonnet — oleada 2 (depende de H0.1)
  Controlador en primera persona con colisiones; táctil (joystick + arrastre) y
  teclado/ratón.
- **H0.4 Render realista** — Opus — oleada 2 (depende de H0.1 y H0.2)
  Carga del nivel, materiales PBR con lightmap, reflejos, tone mapping, bloom, linterna,
  resolución adaptativa.
- **H0.6 Integración y publicación** — Orquestador
  Fusión, verificación, capturas, repositorio y enlace.
- **H0.7 Segunda pasada visual del nivel** — Opus (pedida por Alex tras probar H0)
  Sala amueblada y mejor iluminada, variación y desgaste en paneles, biseles, suciedad,
  sondas HDR, datos de luces y lightmap aparte para la luminaria averiada.
- **H0.8 Segunda pasada visual del render** — Opus (depende de H0.7)
  Sondas HDR con paralaje, luces desde los datos, linterna sin aro, brillo de la baliza
  en el techo, materiales menos plásticos.

## H1 — Disparo

Objetivo: un arma, un enemigo, daño y HUD.

- **H1.1 Simulación de armas** — Sonnet. Adelantada a H0. Fusil de pulsos: cadencia, cargador, recarga,
  dispersión, impacto por rayo. Módulo puro con tests.
- **H1.2a Fusil: modelo** — Opus. Adelantada. Modelo detallado en Blender con texturas
  propias y partes separadas para animar.
- **H1.2b Fusil: montaje en primera persona** — Opus. Balanceo al andar, retroceso,
  fogonazo con luz, animación de recarga.
- **H1.3 Dron reptador: comportamiento y navegación** — Opus. Estados (aparecer,
  perseguir, atacar, morir), vida, daño, rejilla transitable y campo de flujo para 15
  drones. Puro con tests. Adelantada a H0 e incluye lo que era H2.5.
- **H1.4 Dron reptador: modelo y animación** — Opus. Modelo mecánico, patas con animación
  procedural, render instanciado, iluminado por sondas.
- **H1.5 HUD y disparo táctil** — Sonnet. Visor con vida y munición, botones de disparo y
  recarga, ayuda de puntería, disparo automático.
- **H1.6 Efectos de impacto** — Sonnet. Chispas, marcas en pared, trazadoras, destrucción
  del dron.
- **H1.8 Partida: unión de la simulación** — Sonnet. Adelantada. Une armas, enemigos,
  oleadas y vida del jugador en una simulación pura con una partida completa en tests.
- **H1.7 Tablas de datos y ajustes** — Haiku. Valores de armas y enemigos en un archivo
  de datos; pantalla de ajustes (sensibilidad, disparo automático).

## H2 — Oleadas

Objetivo: partida completa en interior con tres enemigos, tres armas y compras.

- **H2.1 Director de oleadas** — Sonnet. Composición y ritmo de oleadas, pausas, puntos
  de aparición, semilla reproducible. Puro con tests.
- **H2.2 Escupidor y coloso: comportamiento** — Sonnet. Proyectiles, mantener distancia,
  romper puertas, jefe de oleada.
- **H2.3 Escupidor y coloso: modelos** — Opus.
- **H2.4 Pistola, escopeta y granada** — Sonnet. Cambio de arma, perdigones, enfriamiento
  de la granada de plasma.
- **H2.5 Navegación de grupo** — absorbida por H1.3.
- **H2.6 Economía y terminales** — Sonnet. Créditos, compras, mejoras, torreta.
- **H2.7 Puntuación y pantallas** — Haiku. Fin de partida, mejor marca guardada, menú.

## H3 — Estación completa

Objetivo: todos los módulos interiores con iluminación final.

- **H3.1 Trazado y generador modular** — Opus. Plano en anillo de la estación y generador
  de Blender por módulos reutilizables.
- **H3.2 Laboratorio** — Sonnet. Cristal, reflejos, luz fría.
- **H3.3 Sala de máquinas** — Sonnet. Tuberías, vapor, luz cálida de emergencia.
- **H3.4 Hangar y esclusa (interior)** — Sonnet.
- **H3.5 Bake y carga por sectores** — Opus. Lightmaps por módulo, sondas, visibilidad
  por portales para no dibujar lo que no se ve, presupuesto de descarga.
- **H3.6 Puertas y zonas sin energía** — Sonnet. Bloquear, reventar, reparar generador.
- **H3.7 Compresión y créditos de recursos** — Haiku. WebP/KTX2, lista de licencias.

## H4 — Exterior

Objetivo: salir al casco en gravedad cero.

- **H4.1 Movimiento en gravedad cero** — Opus. Adelantada (incluye el modelo de oxígeno). Propulsores con seis grados de libertad,
  inercia, botas magnéticas, retroceso del arma. Puro con tests.
- **H4.2 Controles táctiles en gravedad cero** — Opus. Esquema de botones, estabilización
  automática, prueba de manejo.
- **H4.3 Ciclo de esclusa** — Sonnet. Despresurización y transición interior/exterior.
- **H4.4 Oxígeno** — Sonnet. Reserva, recarga, avisos en el visor, muerte por asfixia.
- **H4.5 Casco exterior** — Opus. Paneles, antenas, brecha, Tierra y Sol, luz dura sin
  atmósfera.
- **H4.6 Drones en el exterior** — Opus. Persecución en 3D, agarre al casco, saltos.
- **H4.7 Objetivos exteriores** — Sonnet. Sellar brecha, reiniciar antena, recuperar
  núcleo, integrados en el director de oleadas.

## H5 — Pulido

Objetivo: versión presentable de 10-15 minutos.

- **H5.1 Sonido** — Sonnet. Audio posicional, efectos CC0, filtro de vacío en el exterior.
- **H5.2 Música adaptativa** — Sonnet. Capas que suben con la oleada.
- **H5.3 Atmósfera** — Opus. Haces de luz volumétricos, polvo, vapor, parpadeos.
- **H5.4 Rendimiento** — Opus. Medición, calidad adaptativa en orden fijo, ajuste a los
  presupuestos con datos del móvil de Alex.
- **H5.5 Equilibrio** — Sonnet. Partidas simuladas sin navegador para ajustar las tablas
  de oleadas, daño y precios.
- **H5.6 Tutorial, pausa y textos** — Haiku.
- **H5.7 README final y créditos** — Haiku.

## Estado

Se actualiza al cerrar cada tarea.

- H0.1 — hecha y fusionada
- H0.2 — hecha y fusionada
- H0.5 — hecha y fusionada
- H0.3 — hecha y fusionada
- H0.4 — hecha y fusionada
- H0.6 — publicada (https://alexitous.github.io/deriva/, 60 fps en el móvil de Alex)
- H0.7 — hecha y fusionada: nivel regenerado (sala amueblada, desgaste, sondas HDR), publicado con el render antiguo
- H1.2a — hecha por el orquestador: fusil M74-A «Cerbero» según el concepto de Alex, fusionado
- H1.5 — hecha y fusionada: partida jugable con HUD, disparo y drones provisionales (publicada)
- H1.2b — hecha y fusionada: fusil en primera persona (publicada). Pendiente: pantalla de munición mirando al jugador, manos, modelos de pistola y escopeta
- H1.4a — hecha y fusionada: modelo del reptador KM-07 (17.124 triángulos, 23 partes)
- H1.4b — hecha y fusionada: reptador real, instanciado y animado (publicada). Pendiente: LOD (15 drones ≈ 276.000-315.000 triángulos), la luz roja es la cuarta luz dinámica, radio de simulación 0,40 m
- H0.8 — hecha y fusionada: render con suciedad, cuatro sondas HDR con paralaje y luminaria averiada (publicada). Pendiente: suelo de la sala oscuro, tinte verdoso junto a las taquillas, fusil más claro por la exposición 2, rótulos sin brillo
- H2.7 — hecha y fusionada: recogidas, tienda en la consola, fusil inicial, apariciones lejanas (publicada). Pendiente: el coloso no cabe en las apariciones del oeste; `terminales` y `apariciones` de estacion.json están a mano y el generador del nivel no los escribe; la tienda se abre antes de la oleada 1
- H1.9 — hecha y fusionada: arma y drones ajustados a la exposición nueva, LOD del reptador (178.000 triángulos con 15), máximo 3 luces (publicada). Pendiente: el fusil queda demasiado negro, la linterna aclara demasiado al dron
- H2.3a — hecha y fusionada: modelo del escupidor KS-12 (13.299 triángulos, 18 partes); sin cargar en el juego todavía
- H2.3b — hecha y fusionada: modelo del coloso KM-C2 (23.784 triángulos, 16 partes); sin cargar en el juego todavía
- H2.3c — hecha y fusionada: escupidor y coloso con modelo y animación en el juego (publicada). Pendiente: proyectil del escupidor provisional y grande, giro de cadera del coloso, muerte del coloso sin físicas, sacudida de cámara sin conectar
- H2.8 — hecha y fusionada: proyectil real, sacudida de cámara, apariciones del coloso, tienda y señales (publicada). Pendiente: el glóbulo parece un globo melocotón; `radioLibre` de las apariciones no lo escribe el generador del nivel
- H1.10 — hecha y fusionada: arma iluminada por la escena con la misma exposición, proyectil de sellante (publicada). Pendiente: el polímero del fusil brilla gris bajo las luminarias (rugosidad del modelo, exige regenerar texturas); humo y mancha del proyectil apenas visibles
- **Bloqueante**: injugable en el móvil de Alex (Mali-G52: 7 fps en alto, 33 en bajo, 23 con 12 drones; el arma no carga). Medidas en `docs/tareas/H5.1.md`
- H5.1 y H5.2 — hechas, fusionadas y publicadas (sombreador barato, calidad automática, CPU de drones y simulación, carga del arma con reserva). Verificación completa limpia (249) con la máquina libre; con carga alta se cuelga una captura del escupidor. **Falta la medida de Alex con `?diag`**: sin ella no se sabe si el juego vuelve a ser jugable
- H1.1 — hecha y fusionada (sin conectar al juego)
- H1.3 — hecha y fusionada (sin conectar al juego)
- H1.8 — hecha y fusionada (sin conectar al juego)
- H4.1 — hecha y fusionada (modelo y tests; sin conectar a la física real ni al juego)
- H2.1 — hecha y fusionada (sin conectar al juego) (adelantadas; son simulación pura y no chocan con H0)
- H2.6 — hecha y fusionada (incluye la granada de H2.4; sin conectar a la partida)
- H2.2 — hecha y fusionada (sin modelos ni vista)
- Resto de H1 a H5 — pendientes
