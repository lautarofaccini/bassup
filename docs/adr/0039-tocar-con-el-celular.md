# ADR 0039: Tocar con el celular apoyado

- Estado: aceptado; falta probarlo con la cámara del celular
- Fecha: 2026-12-25
- Cambia: [ADR 0015](0015-manos-libres.md) en la pausa, [ADR 0024](0024-camara.md) en el uso de la cámara y [ADR 0032](0032-rediseno.md) en el celular

## Contexto

Con el celular acostado, la pantalla quedaba apretada. Un ejercicio rechazó la nota correcta por la octava hasta que hubo que saltearlo. La pausa se ponía y se sacaba sola. Una cuerda que seguía sonando contestaba la pregunta siguiente. La cámara no volvía al salir de la app.

## Decisión

**Pausa**

- **Solo se pausa y se sigue a mano**: con el botón, la barra espaciadora o tocando la pantalla. Ningún sonido lo hace. Con tres toques en la cuerda más aguda se saltea.
- **Si nadie toca, la pregunta espera** y no cuenta como error. Un ejercicio con metrónomo pasa a «Tu turno» después de dos vueltas en silencio y arranca con la primera nota.
- **Al salir de la app se pausa.**

**Qué cuenta como una nota nueva**

- **Una cuerda que ya sonaba no contesta otra pregunta.** Hace falta una púa: que el volumen suba al menos al doble. En las grabaciones del piloto, lo que se vuelve a detectar sin púa sube hasta 1,7 veces, y una púa de verdad, 2 o más.
- **La octava no traba.** El lugar que muestra el mástil siempre es correcto. En lo demás, la segunda vez que se toca la nota en otra octava, se acepta.
- **No se pide dos veces seguidas la misma nota en otra cuerda** al azar, si hay otras.

**Cámara**

- **Si se pide la misma nota en otra cuerda, la mano se tiene que haber movido.** Si la cámara ve que sigue en el lugar anterior, no se acepta. Si no ve la mano, decide el sonido.
- **El último lugar del mástil vale 20 segundos** cuando se deja de encontrar.
- **La imagen aparece solo mientras busca el mástil**, y se puede esconder. Después queda un ícono, que abre la imagen y permite apagarla.
- **Se apaga al salir de la app y se vuelve a abrir al entrar.**

**Pantalla**

- Con el celular acostado, los botones van al lado de la nota, sin marco, y el mástil ocupa el ancho. De una serie se ve un renglón.
- Una prueba abre todos los ejercicios en cada tamaño y falla si algo se sale, se tapa o deja chico el mástil.

## Números

Sobre una grabación del piloto con webcam, 24 notas:

| Prueba                                                      | Resultado               |
| ----------------------------------------------------------- | ----------------------- |
| Cuerda que vio la cámara                                    | 21 bien, 3 sin ver      |
| La mano sigue en el lugar anterior y se pide otra cuerda    | Nunca la dio por movida |
| La mano fue de una cuerda a otra por la misma nota, 8 veces | 8 de 8                  |

## Límites

- Una púa muy suave sobre una cuerda que suena fuerte puede no contar: hay que tocarla de nuevo.
- Una grabación de webcam no muestra cómo ve la cámara del celular.
