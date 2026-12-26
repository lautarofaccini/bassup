# ADR 0038: Escuchar guitarras de verdad

- Estado: aceptado
- Fecha: 2026-12-25
- Cambia: [ADR 0037](0037-guitarra.md), que se había medido con guitarra sintetizada

## Contexto

Con grabaciones reales el reconocimiento era mucho peor que con sonido sintetizado: el acorde correcto en casa pasaba del 97 % al 38 %, y una serie encontraba la mitad de los rasguidos.

## Grabaciones

| Conjunto                                                                                  | Qué tiene                                               | Licencia  | Uso             |
| ----------------------------------------------------------------------------------------- | ------------------------------------------------------- | --------- | --------------- |
| [GuitarSet](https://zenodo.org/records/3371780)                                           | 360 fragmentos, 6 guitarristas, cada nota con su cuerda | CC BY 4.0 | Entrenar, medir |
| [Isolated Guitar Chords](https://huggingface.co/datasets/rodriler/isolated-guitar-chords) | 782 acordes grabados en casa                            | CC BY 4.0 | Medir           |

No se suben al repo. La app nombra a GuitarSet en `licenses.txt`.

## Decisión

- **Una red chica dice qué cuerda se tocó y cuáles suenan**, en TypeScript y en el equipo. Mira el sonido de antes y de después de la púa, alrededor de cada nota. Pesa 7 kB comprimida y solo la baja quien toca la guitarra.
- **El detector sigue mandando cuando oye la nota pedida**: contesta al instante. Si oye otra cosa, decide la red, unos 240 ms después.
- **El temblor entre cuerdas que suenan no es una púa.** El volumen tiene que subir antes de que llegue el ataque siguiente, o la red tiene que estar muy segura.
- **Un acorde se escucha entre 0,2 y 0,45 s** después de la púa. Antes todavía suena el cruce de las cuerdas. Si el rasguido siguiente llega antes, se usa lo que haya.
- **Los rasguidos salen del detector**, sin los que no suben el volumen. Buscarlos solo por las frecuencias altas perdía la mitad.
- **El detector exige menos a las notas agudas de la guitarra**, desde 230 Hz: oía una octava o una quinta más abajo. En el bajo no cambia nada.
- **Se avisa qué cuerda de un acorde no sonó**, si pasa dos veces seguidas en el mismo acorde. El acorde se acepta igual.
- **Arpegios**: el acorde puesto y sus cuerdas de a una, a tempo.

## Números

Con grabaciones reales. La red se mide con un guitarrista que no oyó.

| Prueba                                                              | Antes | Ahora   |
| ------------------------------------------------------------------- | ----- | ------- |
| Nota tocada sola, reconocida en su ataque                           | 63 %  | 95 %    |
| Nota tocada con una cuerda sonando                                  | 59 %  | 93 %    |
| Nota tocada con dos o más cuerdas sonando                           | 63 %  | 92 %    |
| Acorde correcto, grabado en casa                                    | 38 %  | 86 %    |
| Acorde correcto, GuitarSet                                          | 89 %  | 95 %    |
| Rasguidos encontrados en una serie                                  | 53 %  | 81 %    |
| Rasguidos de más, sobre los encontrados                             | 43 %  | 13 %    |
| Acorde completo al que se le reclama una cuerda, en un solo intento | —     | 4 de 47 |
| Cuerda que no sonó, avisada                                         | —     | 98 %    |
| Lo mismo, con otra cuerda a su octava                               | —     | 78 %    |

Las tres primeras filas son de púas que el detector ya notó. Sobre todas las notas sueltas de ese guitarrista, con ligados y slides, la red sola confirma el 76 %.

Se sumaron al entrenamiento 4000 púas sintetizadas en silencio total: sin ellas, la red fallaba con un sonido sin nada de ruido, como el de un cable con puerta de ruido.

La red y sus umbrales se eligieron con ese mismo guitarrista, así que con otros puede dar algo menos.

## Límites

- **La dirección de la púa no se comprueba**: con guitarristas nuevos se acierta el 77 %, y corregiría mal una de cada cuatro.
- Una cuerda apagada se confunde más si otra suena a su octava.
- Los ligados y los slides no tienen púa: no se cuentan como notas nuevas.
- Falta probar con distorsión, y con la guitarra y el micrófono de cada uno: [prueba](../pruebas/modo-testeo.md).

## Repetirlo

`node scripts/train-hearing.mjs <carpeta de GuitarSet>` entrena la red y escribe `packages/content/src/hearing.json`.
