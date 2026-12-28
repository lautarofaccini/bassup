# ADR 0048: La pantalla acompaña lo que se toca

- Estado: aceptado; falta confirmarlo con el bajo
- Fecha: 2026-12-28
- Cambia: el orden de las partes del [ADR 0045](0045-aprender-de-a-poco.md) y los 1,6 s de aviso del [ADR 0046](0046-errores-que-no-traban.md)
- Extiende: la cámara del [ADR 0030](0030-seguir-sin-apagar.md) y el reporte del [ADR 0043](0043-modo-testeo-completo.md)

## Contexto

Se reprodujeron las grabaciones del dueño dentro de la app y se miró la pantalla en cada momento.

- En los ejercicios de dos notas por golpe tocó una por golpe. Nada decía cuántas iban.
- En el ejemplo de las síncopas nada marcaba el golpe.
- Se veía la escala entera, pero se pedían las primeras notas. El aviso de cada parte duraba 1,6 s y seguía solo.
- Las preguntas rápidas tomaban como respuesta la nota de la pregunta anterior, entre 50 y 386 ms después de aparecer.
- Una nota de paso, corregida enseguida, contaba como error.
- La serie rápida no terminaba con la última nota, y juzgaba también lo que se tocaba de más.
- Con las cuerdas al aire, la cámara tomaba por apretada la cuerda donde la mano solo apoyaba.

## Decisión

### Ritmo

- La pantalla dice cuántas notas van por golpe, y los golpes se mueven con el metrónomo: «1 y 2 y 3 y 4 y».
- La cuenta suena con las subdivisiones. El panel se pone rojo cuando hay que tocar.
- Las demostraciones van al tempo real, con el metrónomo fuerte y un compás de cuenta si hay subdivisiones o silencios.
- Si se tocó a otro paso, lo dice: «Tocaste 1 por golpe. Van 2.»

### Partes

- Una parte espera a que se toque su primera nota. El mástil muestra solo sus notas, con los dedos.
- Una tira muestra las notas de la parte, cuál va y cómo salió cada una.
- Cada parte se ve y se toca, y se une con la anterior todavía a la vista. De memoria se pide solo la serie entera.

### Errores

- Se dice qué se tocó, qué iba y a cuántos trastes queda.
- Al final de una serie, cada nota muestra si salió bien, antes, tarde, o qué se tocó en su lugar.
- Una nota equivocada espera 200 ms antes de marcarse, por si es de paso.
- Una respuesta en los primeros 0,4 s de una pregunta suelta es de la anterior.
- La serie rápida termina con la última nota, y se juzga el mejor intento (`bestTry`).

### Escalas

Posición completa, dos octavas, una sola cuerda, terceras y grupos de cuatro (`packages/core/src/scale-shapes.ts`), en cualquier afinación. Se suman menor armónica y los modos.

### Mano apoyada

Cuando la nota también puede ser una cuerda al aire, un dedo cerca solo cuenta si está doblado: menos de 130° en su articulación del medio (`touchOf`). Si está más estirado hay duda, y vale lo que se pidió.

### Reporte

El modo testeo guarda en cada pasada lo que decía la pantalla y en qué segundo (`screen` en `results.json`).

## Medido

Con los videos del dueño, de webcam:

| Prueba                                                     | Antes | Ahora |
| ---------------------------------------------------------- | ----- | ----- |
| Cuerdas al aire que la cámara tomó por apretadas           | 9/22  | 0/22  |
| Notas apretadas que podían ser al aire, vistas en su lugar | 7/7   | 1/7   |

La segunda fila es el costo: en las otras 6 la cámara queda en duda y no corrige la cuerda.

## Límites

- Los 130° salen de los videos de una sola persona, y de los mismos con los que se midió. Falta probarlo con otras grabaciones.
- Un dedo que apaga doblado se puede tomar por uno que aprieta.
