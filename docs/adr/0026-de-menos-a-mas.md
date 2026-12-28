# ADR 0026: De menos a más

- Estado: aceptado
- Fecha: 2026-12-24
- Cambia parte del [ADR 0018](0018-practica-diaria.md). El [ADR 0045](0045-aprender-de-a-poco.md) hace lo mismo con las series y la teoría

## Contexto

La primera sesión pedía de memoria cerca de 20 notas que nadie había mostrado, y repetía las cuerdas al aire hasta volverlas un trámite.

## Decisión

- **Las notas nuevas entran de a dos.** Primero se muestra dónde está cada una, enseguida se pide de memoria, y no aparecen más hasta acertar esas dos veces seguidas. Después de un error no entra ninguna nueva. Van de la cuerda más grave a la más aguda, y del traste más bajo al más alto (`packages/core/src/learning.ts`).
- **Lo que ya se sabe no se vuelve a mostrar.** Sale del repaso guardado. Un ejercicio aprobado, o la prueba de una etapa, pide todo de memoria.
- **Las cuerdas al aire van al azar y no en series.** Terminan cuando se saben las cuatro.
- **La primera etapa llega al traste 3.** El ejercicio hasta el traste 5 pasa a la segunda.
- **Un ejercicio termina cuando ya salió**, sin esperar a los tres minutos: no queda nada por aprender y las últimas 6 respuestas están bien, o 8 de las últimas 10 en los que van en orden.
- **La ayuda se va antes**: con 5 respuestas y el 80 % bien, en lugar de 8 de 10.
- **Una nota recién mostrada tiene 14 segundos** antes de que aparezca la respuesta. Las demás, 8.
- **Lo que está firme vuelve más tarde**: dos días distintos con el 90 % bien. Después de una semana vuelve igual que el resto.

## Qué falta medir

Si alcanza para alguien que nunca tocó. Los umbrales son un punto de partida.
