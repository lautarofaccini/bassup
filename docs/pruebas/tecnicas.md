# Resultados: técnicas, silencios y volumen

Una corrida en la app de escritorio, con ampli y micrófono, en la afinación del caso piloto (2026-12-23).

## El micrófono

Entre el 54 % y el 69 % de la grabación es silencio digital exacto: el equipo suprime el ruido aunque la app pide el sonido sin procesar. Una cuerda que sigue sonando desaparece a los 2,5 segundos. Con ese micrófono no se puede medir cuánto dura una nota.

## Qué se oyó

| Técnica                              | Resultado                                                                       |
| ------------------------------------ | ------------------------------------------------------------------------------- |
| Hammer-on, pull-off, slide y tapping | Las dos notas, todas las veces                                                  |
| Bend                                 | El detector lo da como una nota sin estirar; siguiendo la altura se ve en los 4 |
| Acorde                               | Sonó, pero la app no lo oyó: el nivel mínimo había subido con el tapping        |
| Volumen bajo                         | 8 de 8                                                                          |

En la grabación, el detector lee algunos acordes como una nota más grave que todas las que suenan, y otros como la más aguda.

## Bends

Con la altura medida cada 20 ms, en los cuatro bends la nota arranca en 50,1 a 50,2 y sube entre 0,4 y 0,6 semitonos. Una nota común baja un poco y no vuelve a subir.

Una primera regla (subir 0,25 semitonos sin cortes) encontró los 4 bends. También marcó 11 de los otros 128 tramos de cuatro grabaciones, 7 de ellos en la del 21 de diciembre. Se eligió con estos mismos bends: falta probarla con otros.

## Metrónomo

Una nota que sigue sonando se detecta a veces de nuevo, sin otro pulsado. Aparecen notas de más y la serie nunca sale limpia.

## Con el celular (2026-12-23)

La misma prueba en Android, con el micrófono del teléfono. No corta el sonido. Hay un ruido de fondo constante de 96 Hz, que está desde antes de tocar.

El detector de notas oyó los pulsados, pero no la segunda nota de ningún pull-off. Al arrancar cada parte, tomó el último clic de la app como una nota.

Con la altura medida cada 10 o 20 ms:

| Técnica   | Celular                                                | Micrófono con supresión      |
| --------- | ------------------------------------------------------ | ---------------------------- |
| Bend      | 4 de 4, sube 0,4 a 0,6 semitonos                       | 4 de 4, sube 0,4 a 0,65      |
| Hammer-on | 4 de 4, cambia en 40 a 70 ms                           | 4 de 4, en 60 a 80 ms        |
| Pull-off  | 4 de 4, en 40 ms                                       | 4 de 4, en 50 a 80 ms        |
| Slide     | 0 de 4 con esta regla: la altura se pierde al deslizar | 4 de 4, en 100 a 130 ms      |
| Tapping   | Se oye la nota, pero no se distingue de un pulsado     | Se oye, pero no se distingue |

Cada parte se analizó sabiendo qué técnica se pedía, y con pocas repeticiones. En las partes sin bends, la regla de bends marcó de más: 3 en la nota sostenida, 1 en hammer-on y 2 en tapping del celular.

Las reglas y sus números están en el [ADR 0025](../adr/0025-tecnicas.md).

## Qué probar

En **Mi equipo**, **Más opciones**, **Testeo**, **Cámara: dedos de la mano derecha**: con el bajo entero y la mano derecha a la vista. Al final, **Guardar todo** o **Compartir**.

En **Mi equipo**, **Más opciones**, **Testeo**, **Cámara: hammer-on, slide, bend y tapping**. Con las dos manos a la vista. Al final, **Guardar todo** o **Compartir**: hacen falta el texto, el audio y el video.

## Qué repetir

Con un micrófono sin supresión de ruido, en **Mi equipo**, **Más opciones**, **Testeo**, **Hacer una sola parte**: Dejar sonar, Apagar, Bend y Acorde. Al final, **Guardar todo** o **Compartir**.
