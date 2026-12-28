# ADR 0045: Aprender una serie de a poco

- Estado: aceptado; falta ajustarlo con práctica real
- Fecha: 2026-12-27
- Extiende: [ADR 0026](0026-de-menos-a-mas.md), que era solo para las notas al azar

## Contexto

En intervalos, escalas, acordes y teoría se mostraba la serie entera y después se pedía entera de memoria. En el ejercicio de cuartas y quintas eran muchas posiciones seguidas para memorizar sin haber tocado ninguna.

## Decisión

Mientras un ejercicio no está aprobado (`packages/core/src/gradual.ts`):

- **Una serie va en partes de hasta cuatro notas.** Cada una se ve y se toca, se repite de memoria y se une con la anterior. La serie entera se pide recién al final.
- **En teoría y en la misma nota en dos cuerdas va una pregunta por vez**: se ve, se repite, y vuelve después de la siguiente.
- **La primera repetición de memoria no suma ni resta.** Es un ensayo.
- **Lo que se erra se vuelve a mostrar una vez**, solo esa parte.
- **Un dibujo que ya se aprendió desde otra tónica no se corta en partes**: es el mismo con otra nota de partida.
- **Lo que nunca se vio se muestra siempre**, aunque lo anterior haya salido bien.

Un ejercicio aprobado se pide entero de memoria, como antes.

## Límites

Cuatro notas por parte es un punto de partida.
