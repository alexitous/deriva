# DERIVA

FPS espacial de supervivencia por oleadas para navegador, pensado para móvil. Eres el último técnico vivo de la estación orbital *Kepler-9*, cuya IA ha vuelto los drones de mantenimiento contra la tripulación. Aguantas oleadas cada vez más duras moviéndote entre los módulos presurizados y el casco exterior, donde no hay gravedad ni aire.

**Jugar:** <https://alexitous.github.io/deriva/>

No hace falta instalar nada: se juega desde el enlace.

## Cómo se juega

Partidas de 10-15 minutos. Empiezas en el módulo central con una pistola y poco oxígeno de reserva. Entre oleadas recoges munición, compras mejoras en una terminal o reparas puertas y generadores. Cada pocas oleadas hay un objetivo exterior obligatorio: sales por la esclusa a gravedad cero. Puntuación y mejor marca se guardan en el dispositivo.

### Controles en móvil (horizontal)

- **Pulgar izquierdo:** joystick flotante para moverte.
- **Pulgar derecho:** arrastrar para apuntar.
- **Botones:** disparar (arrastrar sobre él también apunta), recargar, saltar o propulsor arriba, agacharse o propulsor abajo, cambiar de arma, botas magnéticas y granada.
- **Disparo automático:** activado por defecto en móvil; se puede desactivar en ajustes. Hay además una ayuda de puntería suave cerca del enemigo.

### Controles en PC

- **WASD** para moverte y **ratón** para apuntar.
- **Clic** dispara, **R** recarga, **espacio** y **Ctrl** suben y bajan, **1-3** cambian de arma, **F** activa las botas magnéticas y **G** lanza la granada.

## Órdenes

Requiere Node.js 22.

```bash
npm install          # instala dependencias
npm run dev          # servidor de desarrollo
npm test             # tests unitarios (Vitest)
npm run build        # comprobación de tipos y build de producción en dist/
npm run verificar    # capturas automáticas con Chromium (requiere xvfb-run)
```

## Mapa de archivos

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

Documentación de diseño: `docs/PROYECTO.md` (visión, controles, decisiones) y `docs/HITOS.md` (hitos y reparto).

## Para agentes

### Parámetros de URL

- `?capture` — reloj manual, sin bucle de animación (RAF). Lo usa la verificación.
- `?shot` — oculta la interfaz para capturas limpias.

### API `window.lab`

- `ready` — indica cuándo el juego está listo.
- `step(dt, n, render = true)` — avanza `n` pasos fijos de `dt` segundos.
- `look(yaw, pitch)` — fija la orientación de la cámara.
- `move(x, z)` — entrada de movimiento, de -1 a 1.
- `teleport(x, y, z)` — coloca al jugador en una posición.
- `reset()` — reinicia el juego.
- `state()` — devuelve `{ pos, yaw, pitch, enSuelo, drawCalls, triangulos, fps }`.

### Convenciones y presupuestos

- Coordenadas en metros, Y hacia arriba. El jugador mide 1,8 m, con los ojos a 1,65 m.
- Paso fijo de 1/60 s con acumulador, como máximo 3 pasos por fotograma.
- Todo lo aleatorio usa un generador con semilla.
- Presupuesto en móvil de gama media: menos de 100 llamadas de dibujo y 300.000 triángulos en pantalla; texturas de 1K (color) y 512 (normales); descarga inicial por debajo de 25 MB; como máximo 3 luces dinámicas.

## Créditos

_Pendiente: esta sección se rellenará con las texturas y demás recursos de terceros que se usen en el juego, con su autor y licencia (CC0 o compatible)._
