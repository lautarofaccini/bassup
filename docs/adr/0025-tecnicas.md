# ADR 0025: Reconocer técnicas

- Estado: aceptado; se sigue midiendo
- Fecha: 2026-12-24

## Decisión

- **Se analiza al terminar cada parte, sobre la grabación.** El detector en vivo busca pulsados nuevos, así que no ve un pull-off ni un bend. El mismo DSP en WebAssembly sigue la altura cada 5 ms (`packages/audio/src/curve.ts`) y las reglas, en TypeScript puro, la leen (`packages/core/src/technique.ts`). Corre igual en la web y en el escritorio.
- **Hammer-on y pull-off:** la altura salta a otro traste en menos de 62 ms y la cuerda no se frena. Al pulsar, el dedo toca primero la cuerda y el volumen se hunde un instante; en un ligado queda al menos el 38 %.
- **Slide:** pasa por los trastes del medio, o tarda más y el volumen no baja.
- **Bend:** la altura sube de a poco 0,25 semitonos o más, y se queda.
- **Vibrato:** sube y baja al menos cuatro veces seguidas. Uno angosto, desde 0,05 semitonos, también cuenta si el movimiento es suave y parejo.
- **Si el ruido de la sala mide cero, el equipo lo está quitando.** Ahí una nota se apaga enseguida y la ligada suena mucho más fuerte que lo que quedaba: se acepta una subida de volumen mayor.
- **La cámara dice con qué se tocó.** El sonido da las notas y el momento; la cámara sigue el dedo de la primera nota (`packages/vision/src/move.ts`). Si va con ella, es slide. Si se queda, es otro dedo: hammer-on o pull-off. Si llega la otra mano, es tapping. En un bend mide cuánto se corre el dedo a través de las cuerdas.
- **Si la cámara no vio lo suficiente, vale el sonido.**
- **Lo usan los ejercicios de ligados** (2026-12-26). Saben qué se pidió, así que solo preguntan si la nota se movió sin pulsarla de nuevo: vale igual que se reconozca como hammer-on, pull-off o slide. Un bend tiene que subir al menos 0,6 semitonos. Las tablaturas todavía no evalúan técnicas.

## Medido

Con el bajo del caso piloto, cuatro repeticiones de cada una. Las reglas se ajustaron con estas grabaciones:

| Técnica   | Celular                     | Micrófono con supresión de ruido |
| --------- | --------------------------- | -------------------------------- |
| Hammer-on | 4 de 4, y 1 de más          | 3 de 4, la otra como slide       |
| Pull-off  | 4 de 4, y 2 vibratos de más | 4 de 4, y 1 hammer-on de más     |
| Slide     | 2 de 4, y 1 bend de más     | 3 de 4                           |
| Bend      | 4 de 4                      | 4 de 4                           |

Con otros bajos, en dos bases de grabaciones etiquetadas de Fraunhofer IDMT:

| Qué                                          | Resultado                                                   |
| -------------------------------------------- | ----------------------------------------------------------- |
| Bend, sin los de un cuarto de tono           | 278 de 312 como bend, 15 como ligado                        |
| Bend de un cuarto de tono                    | 64 de 156                                                   |
| Vibrato                                      | 72 de 94                                                    |
| Vibrato rápido                               | 90 de 156                                                   |
| Vibrato lento                                | 7 de 156; 111 salen como bend                               |
| Notas sueltas comunes, con dedos y con púa   | 4 de 282 marcadas de más                                    |
| Notas comunes en 17 líneas de bajo completas | 16 de 829 marcadas de más; la regla angosta suma 5 vibratos |
| Bends en esas líneas                         | 8 de 8                                                      |
| Vibratos en esas líneas                      | 21 de 31; antes de la regla angosta, 2                      |
| Slides de un traste en esas líneas           | 20 de 20 notados, ninguno como slide                        |

Un slide lento de un traste y un bend son el mismo sonido. Los separa la cámara.

El límite de volumen de los ligados y el del vibrato se eligieron mirando también estas bases, así que esos números son algo optimistas. La regla de bends se ajustó solo con el bajo del caso piloto.

Las bases tienen licencia CC BY-NC-ND 4.0: se usan para medir y no se incluyen en el repo.

- [IDMT-SMT-Bass](https://zenodo.org/records/7188892)
- [IDMT-SMT-Bass-Single-Track](https://zenodo.org/records/7544099)

### Con la cámara

Cuatro repeticiones de cada una, en la app de escritorio (2026-12-24):

| Técnica   | Solo sonido  | Sonido y cámara            |
| --------- | ------------ | -------------------------- |
| Hammer-on | 4 de 4       | 3 de 4, la otra como slide |
| Pull-off  | 4 de 4       | 3 de 4, la otra como slide |
| Slide     | 3 de 4       | 2 a 3 de 4                 |
| Bend      | 4 de 4       | 4 de 4                     |
| Tapping   | Casi ninguno | Ninguno, y 1 de más        |

La cámara todavía no mejora el resultado. En el tapping, la mano derecha tapa los puntos del mástil, que entonces se perdía. Falta repetirlo con el seguimiento nuevo.

## Por medir

- Golpes muteados y slap: la prueba **Cámara: técnicas** los graba.
- Slides con el celular.
- Lo mismo en líneas tocadas de corrido con el bajo del caso piloto.
