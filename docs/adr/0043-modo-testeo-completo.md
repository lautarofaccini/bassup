# ADR 0043: El modo testeo recorre todos los ejercicios

- Estado: aceptado; falta usarlo con un bajo de verdad y con el celular
- Fecha: 2026-12-26
- Reemplaza: el [ADR 0021](0021-modo-testeo.md)

## Contexto

El modo testeo pedía pruebas sueltas, y lo demás estaba en guías escritas aparte. Muchos ejercicios nunca se tocaron con un bajo de verdad. El dueño pidió un solo lugar que los recorra todos, en lento y en rápido, guarde cámara y sonido, muestre los resultados y saque lo que ya no hace falta.

## Decisión

- **Todo lo que se puede tocar, por secciones:** los ejercicios de cada disciplina del instrumento elegido, las técnicas que no tienen ejercicio, las tablaturas guardadas y una improvisación. Un ejercicio nuevo entra solo.
- **Dos velocidades.** Con metrónomo: el tempo del ejercicio, y el doble, o una vez y media si lleva tres o más notas por tiempo. Sin metrónomo: seis respuestas despacio y seis rápido. Oído y teoría van una vez. Tablaturas: 70 y 100 %. Improvisar: 80 y 140 BPM.
- **Una segunda pasada solo si la primera no salió bien.**
- **Una pasada con errores a propósito** donde lo que se evalúa es notarlos: ligados, slides, vibrato, bends, volumen, silencios y pulso.
- **Usa las mismas pantallas que la práctica**, para probar lo que se usa. No cuenta como progreso.
- **Cada pasada se guarda al terminar**, con su sonido sin comprimir, su video y lo que midió la app. Se puede cortar y seguir otro día. Si no hay lugar para el video, queda el sonido.
- **Los resultados se ven y se escuchan en la app**, y se puede marcar que la app se equivocó.
- **Para sacarlos:** un ZIP por sección, sin comprimir, y un texto corto para copiar. Nada se envía solo.
- La cámara del testeo tiene su propio ajuste.
- **Siete preguntas** de sí o no, para lo que la app no puede medir.

## Qué se sacó

| Prueba                                       | Por qué                                                                  |
| -------------------------------------------- | ------------------------------------------------------------------------ |
| Cámara: cuerda, traste y dedo                | Se midió tres veces: cuerda y traste, 48 de 48; dedo, 40 de 48           |
| Prueba con ampli                             | Los ejercicios del mástil piden lo mismo, y ahora guardan el sonido      |
| Hammer-on, pull-off, slide y bend con cámara | Tienen su ejercicio                                                      |
| Las seis partes de guitarra                  | Tienen su ejercicio                                                      |
| Las guías de `docs/pruebas/`                 | Quedó [una sola](../pruebas/modo-testeo.md), y los resultados ya medidos |

## Límites

- Recorrer todo el bajo lleva más de una hora. Por eso va por secciones.
- Con la cámara, el recorrido completo ocupa cientos de megas en el equipo, hasta que se borra desde la misma pantalla.
- La cámara no se detiene entre pasadas: en un celular puede calentar.
