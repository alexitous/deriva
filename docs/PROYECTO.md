# DERIVA — Documento de proyecto (v1.0)

> FPS espacial de supervivencia por oleadas para navegador, móvil primero.
> Estado: v1.0, decisiones cerradas (§12).

## 1. Resumen

Eres el último técnico vivo de la estación orbital *Kepler-9*. La IA de la estación ha
vuelto los drones de mantenimiento contra la tripulación. Aguantas oleadas cada vez más duras moviéndote entre los módulos presurizados
de la estación y el casco exterior, donde no hay gravedad ni aire.

- **Género**: FPS de supervivencia por oleadas, un jugador.
- **Plataforma**: navegador en móvil (táctil) como objetivo; PC con ratón y teclado funciona igual.
- **Duración de la primera versión**: un nivel pulido, partida de 10-15 minutos.
- **Se juega desde un enlace** (GitHub Pages), sin instalar nada.

## 2. Pilares de diseño

1. **Dos formas de moverse.** Dentro: gravedad, pasillos, coberturas. Fuera: gravedad cero
   con propulsores, 6 grados de libertad y oxígeno limitado. El cambio entre ambas es el
   rasgo que distingue al juego.
2. **Realismo por iluminación, no por polígonos.** Luz precalculada (bakeada), materiales
   PBR con texturas fotográficas y reflejos. Se ve real porque la luz es correcta.
3. **Partidas cortas y rejugables.** 10-15 minutos, puntuación, una oleada más cada vez.
4. **60 fps en un móvil de gama media.** Cualquier efecto que lo rompa se queda fuera.

## 3. Qué significa "hiperrealista" aquí (límites honestos)

Un móvil en el navegador no puede con trazado de rayos ni iluminación global en tiempo
real. Lo que sí es alcanzable, y da un aspecto fotográfico en escenas estáticas:

- **Sí**: lightmaps bakeados en Blender Cycles (luz indirecta, sombras suaves, oclusión),
  materiales PBR, sondas de reflexión bakeadas para metal y cristal, cielo HDR con la
  Tierra y el Sol, tone mapping de cine (ACES/AgX), bloom ligero, niebla volumétrica falsa
  en los haces de luz, polvo en suspensión.
- **Con límites**: la luz dinámica se reduce a la linterna del jugador, los fogonazos del
  arma y 2-3 luces de emergencia. Los enemigos y el arma reciben la luz bakeada a través
  de sondas, no sombras propias precisas.
- **No**: ray tracing, iluminación global dinámica, entornos destructibles a gran escala,
  texturas 4K.

Referencia de nivel visual: interiores tipo *Alien: Isolation* / *Dead Space* a
resolución y detalle de móvil. Un interior de estación es el mejor caso posible para
esta técnica: geometría dura, luces artificiales fijas y metal.

## 4. Jugabilidad

### 4.1 Bucle de una partida

1. Empiezas en el módulo central con pistola y poco oxígeno de reserva.
2. Llega una oleada. Los drones entran por conductos, esclusas y brechas del casco.
3. Entre oleadas hay 20-30 s: recoges munición, compras o mejoras en una terminal,
   reparas una puerta o un generador.
4. Cada pocas oleadas hay un **objetivo exterior** obligatorio (sellar una brecha,
   reiniciar una antena, recuperar un núcleo): sales por la esclusa a gravedad cero.
5. Mueres o completas la oleada final. Puntuación y mejor marca guardadas en el dispositivo.

### 4.2 Interior (gravedad)

- Movimiento clásico: andar, correr, agacharse, saltar.
- Puertas que se pueden bloquear o que los enemigos revientan.
- Luz como recurso: zonas a oscuras donde solo ves con la linterna.

### 4.3 Exterior (gravedad cero)

- Propulsores: te mueves en cualquier dirección y conservas la inercia.
- Botas magnéticas: te anclas al casco para disparar estable (alternar con un botón).
- Oxígeno del traje: cuenta atrás visible; se recarga al volver a la esclusa.
- Sin sonido ambiente: solo tu respiración, la radio y los impactos transmitidos por el
  traje. Refuerza el contraste con el interior.
- El retroceso del arma te empuja si no estás anclado.

### 4.4 Armas (vertical slice: 3)

- **Pistola de servicio**: munición infinita lenta de recargar, precisa.
- **Fusil de pulsos**: automático, arma principal.
- **Escopeta de remaches**: corto alcance; fuera, su retroceso te lanza hacia atrás.
- Granada de plasma como habilidad con enfriamiento.

### 4.5 Enemigos (vertical slice: 3 tipos de dron)

- **Reptador**: rápido, cuerpo a cuerpo, viene en grupo, entra por conductos.
- **Escupidor**: ataca a distancia, se queda atrás, obliga a moverse.
- **Coloso**: lento, mucha vida, rompe puertas. Aparece como jefe de oleada.
- Fuera, los tres flotan o se agarran al casco y saltan hacia ti.

Son máquinas: sus superficies duras encajan con el realismo, mientras que las
criaturas orgánicas hechas por código tienden a verse falsas.

### 4.6 Progresión dentro de la partida

- Créditos por baja y por objetivo. Terminales: munición, vida, mejora de arma
  (daño, cargador, cadencia), tanque de oxígeno, torreta automática.
- Sin progresión entre partidas en la primera versión (solo mejor marca).

## 5. Controles

**Móvil (objetivo)**
- Pulgar izquierdo: joystick flotante (mover).
- Pulgar derecho: arrastrar para apuntar.
- Botones: disparar (arrastrar sobre él también apunta), recargar, saltar/propulsor arriba,
  agacharse/propulsor abajo, cambiar arma, botas magnéticas, granada.
- Ayuda de puntería suave (fricción cerca del enemigo) y opción de **disparo automático**
  al tener un enemigo en la mira, activado por defecto.
- Solo en horizontal.

**PC**
- WASD + ratón, clic dispara, R recarga, espacio/ctrl subir/bajar, 1-3 armas, F botas, G granada.

## 6. El nivel: estación Kepler-9

Tamaño pensado para 10-15 minutos y para caber en el presupuesto de un móvil.

- **Módulo central** (inicio): sala amplia con terminal de compra.
- **Laboratorio**: cristal, reflejos, luz fría.
- **Sala de máquinas**: tuberías, vapor, luz cálida de emergencia.
- **Hangar / esclusa**: transición al exterior, con ciclo de despresurización.
- **Casco exterior**: paneles solares, antenas y una brecha; la Tierra de fondo.
- Pasillos que conectan todo en anillo, para que siempre haya dos rutas de huida.

## 7. Arte y sonido

- **Entorno**: geometría generada con scripts de Blender, texturas PBR CC0 (Poly Haven,
  ambientCG), lightmap bakeado en Cycles, sondas de reflexión.
- **Arma en primera persona**: es lo que más se ve; se lleva el mayor nivel de detalle.
- **Enemigos y arma**: modelos CC0 o generados por código; ver §12.
- **Interfaz diegética**: munición en el arma, oxígeno y vida en el visor del casco.
- **Sonido**: Web Audio con audio posicional. Efectos CC0 (freesound, Sonniss GDC).
  Música ambiental que sube de intensidad con la oleada.
- Todo el contenido con licencia CC0 o compatible, acreditado en el README.

## 8. Tecnología

- **Lenguaje y motor**: TypeScript + three.js (WebGL 2) + Vite. WebGL 2 y no WebGPU
  porque en móvil el soporte de WebGPU aún es irregular; se deja la puerta abierta.
- **Física**: Rapier (colisiones del nivel, control del personaje, cuerpos en gravedad cero).
- **Arquitectura**: simulación pura (jugador, enemigos, oleadas, armas, oxígeno) separada
  de la vista. La simulación se prueba con tests unitarios sin navegador.
- **IA enemiga**: malla o rejilla de navegación en interior; en exterior, persecución
  directa en 3D con evasión de obstáculos.
- **Pipeline de nivel**: script de Blender → GLB + lightmap WebP + JSON de juego
  (colisiones, puntos de aparición, terminales, sondas). Una sola fuente de verdad.
- **Verificación automática**: modo `?capture` con reloj manual y `window.lab` para que
  un script juegue, compruebe estados y saque capturas en cada cambio.
- **Publicación**: repositorio en GitHub (alexitous) + GitHub Pages; cada hito termina
  con enlace jugable.

### Presupuestos (móvil de gama media)

- 60 fps; resolución adaptativa si baja.
- Menos de 100 llamadas de dibujo y 300.000 triángulos en pantalla.
- Máximo 12-15 enemigos activos a la vez.
- Descarga inicial por debajo de 25 MB; texturas 1K (color) y 512 (normales).
- Degradación en orden fijo: resolución → bloom → sombras dinámicas.

## 9. Fuera de alcance en la primera versión

Multijugador, campaña con historia, varios niveles, progresión entre partidas,
tablas de puntuación online, mando, modo vertical.

## 10. Hitos

Cada hito acaba publicado con enlace y capturas.

- **H0 — Prueba visual**: una sala y un pasillo con la iluminación final, andar y mirar
  en móvil. Sirve para decidir si el nivel visual convence antes de construir el resto.
- **H1 — Disparo**: arma en primera persona, un enemigo, daño, munición, HUD.
- **H2 — Oleadas**: director de oleadas, tres enemigos, terminales, puntuación.
- **H3 — Estación completa**: todos los módulos interiores bakeados.
- **H4 — Exterior**: esclusa, gravedad cero, oxígeno, botas, objetivos exteriores.
- **H5 — Pulido**: sonido, música, efectos, equilibrio, rendimiento en dispositivo real.

## 11. Riesgos

- **El realismo no alcanza lo esperado en móvil.** Mitigación: H0 existe para comprobarlo
  pronto y barato.
- **Los modelos de enemigos y arma se ven peor que el entorno.** Es el riesgo más
  probable. Mitigación: enemigos mecánicos, decidir la fuente de modelos antes de H1.
- **Control en gravedad cero incómodo en táctil.** Mitigación: botas magnéticas como modo
  seguro, ayudas de estabilización automática, prototipo temprano.
- **Rendimiento real desconocido.** El servidor de desarrollo no tiene GPU: los fps solo
  se pueden medir en el móvil de Alex. Contador de fps en pantalla desde H0.
- **Tamaño de descarga** por lightmaps y texturas. Mitigación: WebP/KTX2 y carga por módulos.

## 12. Decisiones tomadas

1. **Nombre**: *Deriva*.
2. **Enemigos**: máquinas. Drones de mantenimiento de la estación reprogramados por una
   IA hostil. Superficies duras, sin animación orgánica.
3. **Tono**: terror tenso y oscuro. Luz de emergencia, linterna, zonas sin energía.
4. **Modelos**: primero CC0 y generados por código (Blender). Si en H1 el arma o los
   enemigos desentonan con el entorno, se prueban modelos generados por IA; nada de pago
   sin consultar a Alex.
5. **Disparo automático**: activado por defecto en móvil, desactivable en ajustes.
   Desactivado en PC.
6. **Móvil de referencia**: sin modelo concreto. Se asume un Android de gama media de
   2022 o posterior; los presupuestos se ajustan con el contador de fps cuando Alex
   pruebe H0 en su teléfono.
