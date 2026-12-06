# Gravedad cero (H4.1)

Modelo de movimiento del exterior, puro (sin three, sin DOM, sin Rapier). Todavía no está
conectado a `main.ts`, `lab.ts` ni a la entrada: eso se hará en el hito H4.

| Archivo | Qué hace |
|---|---|
| `movimiento.ts` | Propulsores de 6 grados de libertad relativos a la mira, inercia, velocidad máxima y estabilización automática. |
| `botas.ts` | Botas magnéticas: búsqueda de superficie (pies o mira, 2 m), atracción, anclaje, andar sobre cualquier cara, aristas, despegue. |
| `retroceso.ts` | Impulso contrario a la mira con el `empuje` del arma; anclado no mueve. |
| `oxigeno.ts` | Reserva en segundos, consumo extra con propulsores, recarga presurizada, avisos al 50/25/10 %, daño por asfixia. |
| `colision.ts` | Choque flotando a través de la interfaz `Cuerpo` del interior, con rebote amortiguado. |
| `orientacion.ts` | Rumbo, mira, giro suave del "arriba" (0,4 s) y desfase de cámara en las aristas. |
| `transicion.ts` | `deInterior` / `aInterior`: conserva posición, mira y velocidad. |
| `jugadorGravedadCero.ts` | Une todo en un paso fijo: `paso(dt, entrada, { rayos, cuerpo })`. |
| `pruebas.ts` | Mundo de cajas con rayos y cuerpo de caja para los tests. |

## Decisiones del modelo

- **Sin alabeo.** El jugador nunca rueda sobre el eje de la mira. Flotando, su "arriba" vuelve
  despacio (0,8 s) al de la estación: el horizonte de la estación es la referencia que hace
  legible el exterior. Solo cambia al anclarse a otra superficie (giro suave de 0,4 s).
- **El giro es rígido**: al anclarse a una pared el cuerpo y la cámara giran juntos (el rumbo
  acompaña al cuerpo y se conserva el pitch). Mirando de frente a una pared y anclándote a
  ella, acabas de pie en la pared mirando "hacia arriba" por ella.
- **Estabilización** (0..1, por defecto 0,8): con los controles sueltos el traje frena con
  `v' = -1,2·s·v - 1,5·s`, que para desde la velocidad máxima (4 m/s) en ~1,5 s a 0,8. Empujando,
  frena solo la deriva perpendicular al empuje: girar la mira y empujar cambia de rumbo sin
  "patinar". Con 0 la inercia es pura.
- **Velocidad máxima** de los propulsores 4 m/s; los impulsos externos (la escopeta da 6 m/s)
  pueden superarla hasta 10 m/s. Disparar la escopeta hacia atrás es una forma de moverse.
- **Botas**: al activarlas buscan continuamente; agarran lo más cercano en un radio de 2 m
  desde los pies o desde los ojos según la mira. Saltar despega a 3,5 m/s según la normal
  y **apaga las botas** (si no, volverían a agarrar la misma superficie al instante).
- **Aristas**: se pasa de cara si el ángulo entre normales es **≤ 90°** (con 1° de holgura), no
  estrictamente menor como decía el encargo: el casco está hecho de cajas y sus aristas son
  de 90° exactos. Más agudas (una placa fina) no se pasan: el jugador se queda en el borde.
  En el cambio de cara el centro del cuerpo salta hasta 1,3 m; la cámara se queda donde estaba
  y recupera ese desfase en ~0,25 s.

## Esquema de control táctil propuesto

Se mantiene el mismo esquema que en el interior para que salir a la esclusa no obligue a
reaprender nada: los dos pulgares hacen lo mismo que dentro, y lo nuevo cae en botones que
ya existen.

**Pulgar izquierdo — joystick flotante: trasladarse en el plano de la mira.**
Arriba/abajo del joystick = adelante/atrás **según la mira** (con su inclinación); izquierda/
derecha = lados. Anclado, el mismo joystick anda por la superficie.

**Pulgar derecho — arrastrar para apuntar** (y el botón de disparo, que también apunta al
arrastrar sobre él, como dentro). Como el empuje sigue a la mira, apuntar es también decidir
hacia dónde vas: "miro allí y empujo adelante" cubre casi todos los desplazamientos con un
solo pulgar en el joystick.

**Botones (lado derecho, al alcance del pulgar sin soltar la mira):**
- **Saltar → propulsor arriba** (mantener). Anclado: saltar/despegarse.
- **Agacharse → propulsor abajo** (mantener).
- **Botas magnéticas** (alternar), grande y cerca del de disparo: anclarse para disparar estable
  es la acción táctica principal fuera. Un indicador muestra "buscando" mientras no agarran.
- Disparar, recargar, cambiar arma y granada: igual que dentro.
- La estabilización va en los ajustes (deslizador), no en un botón: es una preferencia, no una
  acción de partida.

**Por qué:** subir/bajar es lo que menos se usa (con la mira inclinada y "adelante" ya se sube),
así que puede ir en botones de mantener; los dos ejes continuos importantes (rumbo y mira)
siguen en los pulgares. La estabilización alta hace que soltar todo sea siempre seguro:
el jugador se para solo, en táctil no hay que contrarrestar la inercia a mano.

**Alternativa descartada: doble joystick de vuelo** (izquierdo = adelante/lados, derecho =
subir/bajar + girar, como en los simuladores espaciales). Da control total de los 6 grados,
pero quita el pulgar derecho de la mira, que en un shooter es intocable, y obliga a apuntar
con un tercer gesto. También se descartó **mantener pulsado para empujar hacia la mira** (sin
joystick): es sencillo pero no permite moverse de lado mientras se apunta a un dron, que es
justo lo que pide el combate.

## Qué falta para conectarlo (H4)

- `Jugador` (interior) no expone su velocidad 3D ni permite fijarla; `EstadoInterior` la pide.
- La cápsula de Rapier (`fisica/mundo.ts`) tiene "arriba" fijo +Y, pegado al suelo y
  autoescalón; flotando conviene una variante sin pegado ni autoescalón. Anclado a una pared
  la cápsula sigue vertical (se recoloca en el centro sin resolver colisiones).
- Los `Rayos` de las botas deben implementarse con `castRayAndGetNormal` de Rapier.
- La entrada (`EntradaGravedadCero`) espera giros de mira por paso, no yaw/pitch absolutos.
