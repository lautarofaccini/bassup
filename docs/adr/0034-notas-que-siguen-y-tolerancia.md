# ADR 0034: Notas que siguen sonando y tolerancia a tempo

- Estado: aceptado
- Fecha: 2026-12-24

## Contexto

Una cuerda que sigue sonando cambia de altura aparente por sus armónicos, y la app la tomaba como una nota nueva y equivocada. En los ejercicios con metrónomo, el metrónomo no se oía y una sola nota corrida arruinaba la vuelta.

## Decisión

- **Una nota nueva tiene que sonar más fuerte que lo que ya sonaba.** En las grabaciones reales, una cuerda que se suelta o sigue sonando sube como mucho 1,14 veces, y una pulsación, al menos 1,38. El límite es 1,2.
- **La misma nota, repetida enseguida, no pide ese salto**: puede ser una pulsación suave.
- **La precisión no baja** respecto de la línea de base (`pnpm accuracy`).
- **El metrónomo se oye durante la serie** y se puede apagar en Mi equipo.
- **A tiempo** es hasta un cuarto de la distancia entre notas, entre 50 y 150 ms. Antes era un quinto, entre 40 y 90 ms.
- **Una vuelta está bien con hasta un error cada cuatro notas.** Tres suben el tempo. Una fallada resta una, y hacen falta cinco para que baje.

## Límites

- Los límites del detector salen de pocas grabaciones de un solo bajo. Faltan más equipos.
