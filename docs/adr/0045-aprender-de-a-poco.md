# ADR 0045: Aprender una serie de a poco

- Estado: aceptado; falta ajustarlo con práctica real
- Fecha: 2026-12-27. El orden de las partes es el del [ADR 0048](0048-la-pantalla-acompana.md)
- Extiende: [ADR 0026](0026-de-menos-a-mas.md), que era solo para las notas al azar
- Cambia: qué se pide de memoria en un ejercicio aprobado ([ADR 0026](0026-de-menos-a-mas.md)) y qué aprueba una evaluación ([ADR 0027](0027-nivel-por-disciplina.md))

## Contexto

En intervalos, escalas, acordes y teoría se mostraba la serie entera y después se pedía entera de memoria. En el ejercicio de cuartas y quintas eran muchas posiciones seguidas para memorizar sin haber tocado ninguna.

## Decisión

Mientras un ejercicio no está aprobado (`packages/core/src/gradual.ts`):

- **Una serie va en partes de hasta cuatro notas.** Cada una se ve y se toca, y después se toca unida a la anterior, todavía a la vista. De memoria se pide solo la serie entera, al final. Las que tienen cuatro notas o menos, como un intervalo, se ven y se piden como antes.
- **En teoría y en la misma nota en dos cuerdas va una pregunta por vez**: se ve, se repite, y vuelve después de la siguiente.
- **Unir las partes no suma ni resta.** Es un ensayo.
- **Para aprobar cuenta lo que se pide al final**, no las partes sueltas. Las partes quedan anotadas (`partial` en el evento), y la próxima vez se sigue con lo que viene después de la última que se terminó.
- **Lo que se erra se vuelve a mostrar una vez**, solo esa parte. Un acorde, cuerda por cuerda.
- **Un dibujo que ya se aprendió desde otra tónica no se corta en partes**: es el mismo con otra nota de partida.
- **Lo que nunca se vio se muestra siempre**, aunque lo anterior haya salido bien.

Un ejercicio aprobado se pide de memoria. Si le quedó algo que nunca se pidió, como otra cuerda, eso se enseña igual, también en las notas al azar. Saber una cuerda al aire no cuenta como saber su traste 12. No se enseña nada en una evaluación ni en lo que una evaluación dio por sabido.

Una evaluación no cambia el lugar donde quedó la práctica. Sus respuestas tampoco aprueban un ejercicio: lo decide su resultado.

`packages/content/test/course.test.ts` hace practicar a un alumno simulado todos los ejercicios con orden, en cada afinación y durante varios días. También con días cortos, y con días que terminan apenas sale bien: tiene que aprobar y llegar a todo.

## Límites

Cuatro notas por parte es un punto de partida.
