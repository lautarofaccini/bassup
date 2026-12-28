# ADR 0046: Los errores no traban, y se oye la nota que sale de un silencio

- Estado: aceptado; falta confirmarlo en vivo con el celular
- Fecha: 2026-12-28
- Resuelve: el modo inicial de cada ejercicio, que faltaba en el [ADR 0007](0007-modos-de-devolucion.md)
- Extiende: la red del [ADR 0044](0044-notas-con-celular.md), el afinador del [ADR 0014](0014-afinador.md), el modo testeo del [ADR 0043](0043-modo-testeo-completo.md) y las partes del [ADR 0045](0045-aprender-de-a-poco.md)

## Contexto

Con el celular, la cuerda más grave se leía a veces como Eb. En la grabación, el bajo está entre 30 y 45 centésimas de semitono bajo: la misma cuerda dio 27,47 una vez y 27,51 la siguiente, y la app redondeaba a un lado o al otro. El detector medía bien.

El bajo estaba así porque el afinador no servía con el celular. A los 0,25 s la lectura saltaba al segundo o al tercer armónico: decía que sonaba otra nota y pedía bajar la cuerda.

Además, muchas notas no se oían. La red del [ADR 0044](0044-notas-con-celular.md) aprendió con notas seguidas. Cuando una sale de un silencio limpio, la diferencia de volumen era mayor que todo lo que había visto, y la tomaba por un golpe. Le pasaba justo a quien apaga la cuerda y espera la pregunta siguiente. No se había visto porque las grabaciones se medían enteras.

Una nota perdida o mal leída trababa el ejercicio, también cuando se tocaba lo más rápido posible.

## Decisión

### La nota que sale de un silencio

- Para la red, una nota suena como mucho diez veces más fuerte que lo anterior (`FROM_SILENCE` en `crates/dsp/src/notes.rs`).
- Si la nota cae entre dos y las dos miden la misma frecuencia, se suma lo segura que está de cada una.
- `pnpm accuracy` mide cada grabación entera, y también cada nota sola después de un silencio.

### Cómo está afinado el bajo

- `packages/core/src/intonation.ts` calcula cuánto se corren del semitono las últimas ocho notas y las lee con esa corrección. Con menos de tres notas, o si no coinciden, no corrige nada.
- Una nota que cae entre dos es la que se pidió, si está a menos de 0,65 semitonos.
- El aviso dice qué cuerda está baja o alta. La afinación se mide siempre contra la referencia elegida.
- El afinador sabe qué nota se pulsó, y un armónico cuenta como esa nota. Si ya midió la cuerda en su altura, una confirmación posterior en un armónico no la cambia, y una púa en un armónico tiene que sonar más fuerte que lo que quedaba.

### Cuándo corrige cada ejercicio

| Ejercicio                                                          | Cuándo corrige            |
| ------------------------------------------------------------------ | ------------------------- |
| Preguntas sueltas: notas al azar, una nota, oído, teoría y acordes | En el momento             |
| Series: puntos, traste por traste, intervalos, ciclos, escalas     | En el momento, sin trabar |
| Las mismas series, lo más rápido posible                           | Al final                  |
| Todo lo que lleva metrónomo, y las tablaturas                      | Al final, como antes      |

- **Una serie sigue a quien toca.** Si la nota no es la pedida pero es una de las tres que siguen, y hubo una púa por cada una del medio, la serie salta hasta ahí. Lo que no se escuchó no cuenta como error.
- **Tres veces la misma nota equivocada**: la app deja de esperar y sigue.
- **Preguntas sueltas en rápido**: el error se ve 0,9 s y pasa a la siguiente.
- **Una serie en rápido se toca entera** (`Whole.tsx`). Primero se ve y se oye. Después no la frena nada, y termina con la última nota o con un silencio. `judgeWhole` busca la forma más simple de explicar lo tocado: una nota de más o de menos no arruina el resto. Lo dudoso se vuelve a escuchar antes de marcarlo. Las series cortas, como los intervalos, se encadenan desde otras tónicas hasta llegar a ocho notas.

### Cada parte se anuncia

Antes de cada parte de una serie la pantalla dice, durante 1,6 s, si son **Notas nuevas**, si va **Otra vez** o si es **De memoria**, con el nombre de las notas y su lugar en el mástil. Quien ya sabe qué sigue toca y entra directo. Desde el [ADR 0048](0048-la-pantalla-acompana.md) espera a la primera nota.

### Guardar solo lo nuevo

En el testeo se guarda un ejercicio, una sección, lo que todavía no se guardó, o todo. Un ejercicio solo sale en archivos sueltos, porque un celular no comparte un ZIP.

## Medido

| Prueba                                                    | Antes             | Ahora   |
| --------------------------------------------------------- | ----------------- | ------- |
| Traste por traste en rápido, con el bajo desafinado       | 22/25, 3 trabadas | 25/25   |
| Notas de las grabaciones del celular, con el bajo afinado | 207/212           | 207/212 |
| Notas de las demás grabaciones del dueño                  | 688/709           | 688/709 |

La primera fila es la misma grabación, reproducida en la app.

Notas perdidas cuando cada una se oye sola, después de un silencio:

| Grabaciones                           | Antes  | Ahora  |
| ------------------------------------- | ------ | ------ |
| El celular del dueño                  | 57/222 | 7/222  |
| Las demás del dueño                   | 23/699 | 11/699 |
| Otros bajos (IDMT)                    | 88/724 | 15/724 |
| Otros bajos, como si fuera un celular | 76/724 | 15/724 |

Con las grabaciones enteras, ninguna empeora.

## Límites

- Lo que no está etiquetado como nota, golpes y roces incluidos, da una nota un poco más seguido después de un silencio: 170 de 519 contra 142.
- En una serie rápida no se distingue una octava de otra, porque el celular la pierde. Tocarla en otra octava se da por buena.
- Si el sonido se corta un instante, el afinador puede tomar el armónico por una púa nueva. Con cortes forzados pasó en 4 de 400 pruebas.
- Si dos cuerdas están desafinadas para lados distintos, la corrección tarda unas notas en cambiar.
- Con el bajo medio semitono corrido, las primeras notas de una pregunta sin orden pueden leerse para el otro lado.
