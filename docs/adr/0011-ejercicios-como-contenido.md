# ADR 0011: Ejercicios como contenido

- Estado: aceptado
- Fecha: 2026-12-22
- Pedido del usuario: más ejercicios, a partir de un catálogo de los que propone un libro.

## Decisión

- `packages/content/src/exercises.json` tiene la lista, ordenada por módulo y dificultad. Sumar un ejercicio de un tipo que ya existe no toca el código.
- `packages/core/src/exercise.ts` tiene los tipos: nota por cuerda, cuerdas al aire, mismo sonido en dos cuerdas, trastes, cromático, ciclo, patrón y al azar. Escalas, acordes e intervalos son todos patrones: distancias a una tónica.
- Las posiciones se calculan desde la afinación activa. Sirven en cualquier afinación y con 4, 5 o 6 cuerdas.
- Cada serie va primero con el mástil a la vista y después de memoria. En los patrones, de memoria se muestra el grado.
- Dentro de una escala no hace falta apagar la cuerda entre notas. Al terminar la serie, sí.
- La tónica se puede tocar en cualquier octava. El resto se valida contra la que se tocó.

## Fuente

Ariane Cap, _Music Theory for the Bass Player_ (2015). De ahí sale qué practicar y en qué orden. Las consignas, los nombres y las digitaciones son propios. El catálogo con el resumen del libro no se sube al repo.

## Qué queda para después

- **Con metrónomo:** pulso parejo, alternancia de dedos, permutaciones y grooves.
- **Con sonido de la app:** oído, bordones y pistas. Hay que resolver que el micrófono también las oye.
- **Más patrones:** modos, inversiones, menor armónica y melódica, escalas simétricas.
- **Criterio de dominio** (varias veces limpio en días distintos): necesita el progreso guardado.

## Límites conocidos

- Sin cámara no se sabe en qué cuerda ni con qué dedo se tocó.
- Al tocar corrido, se ignora una nota igual a la última aceptada, porque puede ser la misma cuerda que sigue sonando.
