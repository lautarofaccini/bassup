# ADR 0033: Digitación de las dos manos

- Estado: aceptado
- Fecha: 2026-12-24

## Contexto

Alternar siempre los dedos de la mano derecha no es cómodo. Al bajar de cuerda, el dedo que quedó apoyado sigue; al subir, toca el otro. Si un riff empieza y termina con el mismo dedo, la vuelta siguiente sale con los dedos cambiados. No hay una única digitación buena: depende de cada bajista.

## Decisión

- **Se busca la digitación de menor costo** (`packages/core/src/fingers.ts`), en lugar de aplicar una regla. Cuesta repetir dedo en la misma cuerda o al subir, y cruzar los dedos. Cuesta más cuanto más rápido va.
- **Los compases iguales se tocan igual.** Los dedos de cada compás se eligen junto con los de sus vecinos, y también con la vuelta al comienzo si la serie se repite. Por eso un riff no se da vuelta.
- **La mano izquierda** cubre un traste por dedo y se mueve lo menos posible.
- **El rasguido al bajar es configurable** en Mi equipo. Viene activado.
- **En las tablaturas se corrige tocando la nota.** Lo elegido se guarda con la canción, vale para todos los compases iguales y el resto se acomoda alrededor.
- **En las notas al azar no se indican dedos de la derecha**: no enseñan una secuencia.

## Límites

- Los costos salen de lo que cuenta el dueño del producto, no de mediciones. Se ajustan con las correcciones que haga en sus tablaturas.
- La app enseña los dedos, pero no comprueba con cuál se tocó.
- Solo índice y mayor. Quedan afuera el pulgar, el anular y la púa.
