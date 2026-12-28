# ADR 0044: Oír el bajo con un celular

- Estado: aceptado; falta que el dueño lo pruebe en vivo con el celular
- Fecha: 2026-12-27
- Cambia: cómo se decide la nota en el bajo ([ADR 0006](0006-ataques-y-confirmacion.md), [ADR 0009](0009-ajuste-con-bajo-real.md)) y los sonidos del [ADR 0015](0015-manos-libres.md). La guitarra sigue igual

## Contexto

En un recorrido del modo testeo con el celular, el dueño tocó bien casi todo y la app le marcó mal más de la mitad. La grabación mostró tres causas:

- **El micrófono del celular corta los graves de golpe**, cerca de los 75 Hz. En un Mi grave no quedan ni la fundamental ni la octava, y el detector oía la tercera armónica: un Si.
- **El sonido de error entraba al micrófono** tan fuerte como el bajo. Empezaba una nota falsa, que sonaba como otro error.
- **Cualquier duda contaba como error.**

El banco sintético no lo veía: el detector viejo también lo aprueba con un micrófono así. Hacían falta sonidos de bajos reales.

## Decisión

**Una red chica decide qué nota fue** (`crates/dsp/src/notes.rs`). Mira cada nota posible con las mismas medidas: cuánto se repite el sonido a su período, sus armónicos, y lo que ya sonaba antes del ataque. También puede contestar que no empezó ninguna nota. Tiene 4194 números y corre en el hilo de audio, sin reservar memoria.

**Hasta que no está segura, no dice nada.** Pide 95 % al principio y baja a 70 % con el tiempo. Si el sonido además se repite con claridad en esa misma nota, le alcanza antes.

**El bajo se escucha por debajo de 2,5 kHz**, y los sonidos de la app van por encima de 4,5 kHz. Suenen cuando suenen, no cambian lo que se oye (`crates/dsp-cli/tests/cues.rs`). Ya no hace falta ignorar lo que se toca mientras suenan.

**El error no suena.** El acierto es un roce suave.

**Un error se marca solo con 90 % de seguridad**, y nunca si lo oído puede ser una armónica de lo pedido. Una nota correcta se acepta enseguida; una equivocada con dudas se sigue escuchando hasta 0,6 segundos. El dedo estira la cuerda al atacar, así que recién a los 0,2 segundos se sabe qué nota quedó: si era la pedida, se acepta. Si la duda sigue, el ejercicio espera.

**El nivel mínimo sale de ese mismo sonido**, sin lo que está por encima de los 2,5 kHz. Si no, un metrónomo más fuerte que el bajo lo subía y tapaba notas suaves. Con el clic al triple de volumen que las notas se oye lo mismo que sin clic.

**El detector recibe qué instrumento es**, además del rango. No lo deduce de la cuerda más grave: un bajo tenor o piccolo empieza más arriba que una guitarra de siete cuerdas. Desde La1, las notas del dueño con el celular pasan de 60 a 97 % bien. La red llega hasta Do#5: más arriba, que solo pasa en un piccolo, decide el detector de antes. Con guitarra, 67 % bien de Re5 a Sol5.

**Un ataque suave tarda más de un bloque en crecer**, así que el volumen se compara con el de hace 6 ms.

**Un golpe muteado tiene que sonar más fuerte que lo que había antes**, para no confundirlo con el dedo que apaga la cuerda. Solo lo usan las tablaturas.

## Entrenamiento

14 000 clips de 16 segundos, hechos con:

- Notas sueltas de bajos y guitarras de [NSynth](https://magenta.tensorflow.org/datasets/nsynth) (CC BY 4.0), armadas como alguien que practica: roces, cuerdas que quedan sonando y golpes muteados.
- Los bajos de [BabySlakh](https://zenodo.org/records/4603870) (CC BY 4.0) y [GuitarSet](https://zenodo.org/records/3371780) (CC BY 4.0), una octava abajo.
- Cuerdas sintetizadas.

A todos se les suman al azar ampli, sala, falta de graves, compresión, ruido, sonidos de la app y cortes. **Nunca se entrenó con las grabaciones del dueño**: solo se midió con ellas.

## Números

Notas pulsadas que se oyen bien, en porcentaje. «Marcadas mal» son las que el ejercicio daría por error: antes, toda nota equivocada; ahora, solo las que llegan al 90 %.

| Grabaciones                          | Bien, antes | Bien, ahora | Marcadas mal, antes | Marcadas mal, ahora |
| ------------------------------------ | ----------- | ----------- | ------------------- | ------------------- |
| El recorrido del dueño, con celular  | 39,5        | 96,0        | 55,7                | 0,4                 |
| Los riffs del dueño, micrófono de PC | 86,0        | 92,4        | 18,3                | 13,8                |
| Bajos de IDMT                        | 92,1        | 96,4        | 4,3                 | 1,4                 |
| Los mismos, como un celular          | 92,6        | 95,1        | 3,3                 | 0,8                 |

En los riffs, buena parte de las notas de más son ligados que la etiqueta no tiene.

De 28 golpes muteados de IDMT reconoce entre 21 y 25; antes, entre 5 y 15.

**Dentro de la app**, con las notas que el dueño tocó en el celular, repetidas y transportadas por un programa que lee la pantalla: en notas al azar, la versión anterior aceptó a la primera 0 de 34 y la nueva 56 de 56. En cinco ejercicios, 270 de 272, con una corrección falsa en 392 notas.

La mitad de las notas se confirma antes de 113 ms en el celular y de 60 a 80 ms en las demás. Cada bloque de 2,67 ms cuesta 0,11 ms de promedio en la PC de desarrollo y 1,4 ms en el peor caso. En el celular no se midió.

## Costo

- **En el banco sintético se pierden más notas repetidas** con la cuerda sonando, a 0,15 segundos una de otra: hasta el 29 % a mitad de volumen (antes, el 18 %) y hasta el 8 % al mismo volumen (antes, el 1 %). Esas cuerdas tienen el ataque por encima de los 2,5 kHz. En las grabaciones reales, oír más arriba no cambia nada.
- **También se pierden más notas agudas sin fundamental** en la melodía sintética: el 10 %; antes, el 0,2 %.
- **Un corte del sonido inventa una nota** hasta el 10 % de las veces; antes, hasta el 4 %.
- La línea de base y los límites de las pruebas se reescribieron a propósito con estos números. Las pruebas usan ahora el nivel mínimo que daría la calibración con ese ruido.
- **IDMT y las grabaciones del dueño sirvieron para elegir** entre las redes y los ajustes, así que sus números son algo optimistas.
- La red no conoce el slap ni dos notas a la vez.

## Para que no vuelva a pasar

`fixtures/phone-1` y `phone-2` son una lección armada con notas reales y lo que hace un celular. `pnpm accuracy` las mide siempre, a 48 kHz como la app. De 77 notas, el detector viejo equivoca 13 y no oye 6; el nuevo no equivoca ninguna y no oye 2. Cuenta 11 de más, casi todas la misma nota dos veces, en sonidos que crecen despacio.

## Repetirlo

1. `python scripts/bass-clips.py train <datos> <clips> 14000 1`, y otros 400 con otra semilla para medir.
2. `cargo build --release -p bassup-dsp-cli`
3. `python scripts/train-notes.py <clips> <clips para medir>`, con PyTorch y placa de video: escribe `crates/dsp/src/notes.bin`.

Los dos programas son la versión ordenada de los que se usaron: dan una red parecida, no la misma. Hay que medirla antes de reemplazar el archivo.
