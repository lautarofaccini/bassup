# ADR 0042: Escuchar de nuevo lo que se tocó en el bajo

- Estado: aceptado; falta probarlo en vivo y con el celular
- Fecha: 2026-12-26
- Cambia: las redes del [ADR 0040](0040-escribir-lo-que-se-toco.md) y dónde se usan. El paso del [ADR 0041](0041-seguir-cada-nota.md) ya no decide solo

## Contexto

En un riff rápido se perdían las notas más graves. Los ataques se encuentran casi todos, entre el 99 y el 100 %. Lo que fallaba era decidir qué nota empieza en cada uno: cada ataque se miraba solo.

Además, en los ejercicios con metrónomo y en las tablaturas solo contaba el detector en vivo, que contesta en milisegundos y se equivoca más. Una nota bien tocada podía quedar marcada como error.

## Decisión

**Una red que mira la secuencia entera** (`bass-line.ts`). Oye doce momentos alrededor de cada ataque, con todos los semitonos, y recorre los ataques hacia adelante y hacia atrás. Lo que viene antes y después de una nota ayuda a saber cuál es. Son dos, y se promedian. Reemplazan a las anteriores en la tablatura de una improvisación.

**El paso que sigue cada nota pesa un 40 %.** Solo, borraba notas que la red oía con claridad: en una prueba automática, un Do entero de cada vuelta. En la grabación a 80 BPM decidir solo daba mejor, 86,1.

**Las series con metrónomo y las pasadas de una tablatura se escuchan de nuevo al terminar** (`hear-again.ts`), solo donde hay dudas: faltó lo pedido, o se oyó otra cosa.

- Una nota correcta en vivo no se quita.
- Una nota de más se tiene que confirmar.
- Una nota pedida necesita menos seguridad para darse por tocada, salvo que se oiga otra con claridad.
- Usa una sola red, de a tramos de 3 segundos, y a los 1,5 segundos de trabajo no empieza otro tramo, para no hacer esperar.
- Los ligados quedan afuera: la red no distingue una nota ligada de una pulsada, y eso es lo que evalúan.

## Entrenamiento

- [GuitarSet](https://zenodo.org/records/3371780) (CC BY 4.0), una octava abajo.
- Los bajos de [BabySlakh](https://zenodo.org/records/4603870) (CC BY 4.0), y frases nuevas armadas con sus notas sueltas.
- Bajos sintetizados.

A todos se les suman al azar distorsión, sala, compresión, falta de graves y ruido. Nunca se entrenó con las grabaciones del dueño.

## Números

F1: junta cuántas notas se encontraron y cuántas de las escritas son ciertas. Todo el camino de la app, sin cámara.

| Grabaciones                                         | Antes | Ahora |
| --------------------------------------------------- | ----- | ----- |
| 17 líneas de bajo de IDMT                           | 91,9  | 94,5  |
| Las mismas, sin graves y con ruido, como un celular | 92,9  | 95,4  |
| Bajos de BabySlakh que no oyó                       | 96,7  | 99,9  |
| GuitarSet, un guitarrista que no oyó                | 89,7  | 93,8  |
| El riff del dueño, 140 BPM                          | 79,2  | 79,2  |
| El riff del dueño, 80 BPM                           | 86,9  | 84,5  |

En el riff a 140 BPM encuentra 84 de cada 100 notas; antes, 76. De las que escribe son ciertas 75; antes, 83.

Escuchar de nuevo, con pasadas de 8 segundos. «Pedida y tocada» es lo que la app da por bien:

| Grabaciones                | Pedida y tocada, en vivo | De nuevo | Pedida, pero se tocó otra |
| -------------------------- | ------------------------ | -------- | ------------------------- |
| IDMT                       | 91,7 %                   | 97,0 %   | aceptada 0,4 %            |
| Como un celular            | 93,0 %                   | 97,3 %   | aceptada 1,3 %            |
| BabySlakh                  | 92,8 %                   | 99,6 %   | aceptada 0,0 %            |
| GuitarSet                  | 84,7 %                   | 96,4 %   | aceptada 0,4 %            |
| El riff del dueño, 140 BPM | 61,1 %                   | 83,8 %   | aceptada 0 de 62          |
| El riff del dueño, 80 BPM  | 84,3 %                   | 86,0 %   | aceptadas 2 de 29         |

Las notas de más suben en los riffs del dueño: de 7 a 11 % y de 8 a 12 %.

Tarda alrededor de 80 ms por cada segundo de sonido en la PC de desarrollo. En un celular no se midió.

## Límites

- **Al escribir la tablatura del riff del dueño no mejora**: a 140 BPM aparecen más notas graves y también más notas de más, y a 80 BPM da algo peor.
- La tablatura del riff es lo que se quiso tocar. No se comprobó si cada nota sonó.
- Las redes que se usan se eligieron entre tres mirando estos mismos números, así que son algo optimistas.
- El detector en vivo no cambió: los ejercicios que esperan cada nota se corrigen como antes.
- La precisión se midió sobre grabaciones, no practicando.
- **Más material no alcanzó.** Las redes que se usan oyeron la mitad de los bajos de BabySlakh, por un error al leerlos. Corregido eso y con golpes muteados como contraejemplo, las nuevas encontraban más notas graves e inventaban más: no se cambiaron. Para mejorar el riff hacen falta más grabaciones de bajos reales con ampli y micrófono.
- El paso del ADR 0041 entrenado de nuevo con estas redes dio peor en las grabaciones del dueño. Quedó el que estaba.

## Repetirlo

1. `node --max-old-space-size=12000 scripts/bass-examples.mjs <guitarset> <babyslakh> <salida>`: 40 minutos.
2. `python scripts/train-bass-line.py <salida>`, con PyTorch y placa de video: escribe `packages/content/src/bass-hearing.json`.

El azar cambia el resultado: hay que medirlo antes de reemplazar el archivo.
