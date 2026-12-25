# ADR 0033: Digitación de las dos manos

- Estado: aceptado
- Fecha: 2026-12-24

## Contexto

Con qué dedo pulsar depende de toda la frase. Alternar siempre no es cómodo, y una lista de reglas por nota se contradice: repetir el dedo al bajar de cuerda es cómodo, pero da vuelta el orden de los que siguen.

Entre bajistas tampoco hay acuerdo. Unos [practican la alternancia estricta](https://bassmusicianmagazine.com/2007/12/alternate-fingering-and-the-plucking-hand/) y rasguean según la situación. Otros [cortan la alternancia en los silencios, rasguean siempre o eligen el dedo por lo que viene después](https://forum.bassbuzz.com/t/are-you-plucking-the-wrong-way-bass-technique-showdown/24830).

## Decisión

**La mano derecha mantiene un pulso** (`packages/core/src/plucking.ts`). El pulso es el valor más corto que se repite alrededor, contando lo que toca la mano izquierda. Cada nota ocupa sus lugares en él:

| Caso                                    | Resultado                              |
| --------------------------------------- | -------------------------------------- |
| Negra entre corcheas                    | Dos lugares: sigue el mismo dedo       |
| Negra con puntillo                      | Tres lugares: cambia                   |
| Silencio de corchea                     | Ocupa su lugar                         |
| Hammer-on o pull-off de una corchea     | Pulsar y ligar son dos lugares: repite |
| Hammer-on o pull-off que dura una negra | Tres lugares: cambia                   |
| Shuffle                                 | Un dedo en el pulso y el otro afuera   |
| Ir y volver entre dos cuerdas           | Cada dedo se queda en la suya          |

**Eso compite con lo demás.** Se busca el recorrido de menor costo para la frase entera, con estos costos:

- repetir un dedo, que crece con el cubo de la velocidad: un galope lento repite y uno rápido alterna;
- bajar de cuerda sin rasguear, que crece con la velocidad;
- cruzar los dedos;
- perder el lugar en el pulso, tocar a contramano del compás y dar vuelta el orden;
- empezar con el mayor.

Los números son un criterio inicial, no una medición.

**Nada obliga a que dos compases iguales se toquen igual.** Suele salir así porque es cómodo; si se llega de otro lado, puede cambiar.

**Aprende de cada bajista.** Al corregir un dedo de la derecha en una tablatura, se comparan el recorrido propuesto y el corregido, y cambia el peso de lo que los distingue. Las frases siguientes ya salen con ese criterio, en todas las tablaturas y ejercicios. Una corrección vale para los compases iguales o para uno solo. En Mi equipo se puede olvidar lo aprendido.

**La mano izquierda** cubre un traste por dedo y se mueve lo menos posible.

**En las notas al azar no se indican dedos de la derecha.**

**Los ejercicios calculan los dedos a 120 BPM**, para que no cambien mientras se aprenden.

**La cámara comprueba la mano izquierda.** Avisa solo si el dedo que vio está a dos o más del pedido. En las tres corridas en vivo acertó 59 de 72, y los 13 errores fueron con el dedo vecino: con uno de diferencia no dice nada. En ese caso tampoco hay falsas alarmas conocidas, pero son pocas muestras. No mira las notas que duran menos de 0,3 segundos, porque la mano ya se movió. El dedo nunca hace que una nota cuente como mal.

## Límites

- **La mano derecha todavía no se comprueba.** Falta medirlo: la prueba «Cámara: dedos de la mano derecha» del testeo graba notas con dedo conocido.
- Una frase con acentos escritos se trata igual que una sin ellos.
- Solo índice y mayor. Quedan afuera el pulgar, el anular y la púa.
