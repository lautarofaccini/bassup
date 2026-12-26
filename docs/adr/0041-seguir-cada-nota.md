# ADR 0041: Seguir cada nota y guardar el video

- Estado: aceptado; falta probarlo con más grabaciones y con el celular
- Fecha: 2026-12-25
- Cambia: [ADR 0040](0040-escribir-lo-que-se-toco.md), que inventaba muchas notas, y [ADR 0029](0029-improvisar.md) en lo que se guarda

## Contexto

La tablatura escribía notas que nadie había tocado. El dueño propuso seguir cada ataque hasta que desaparece. Medido con un guitarrista que las redes no habían oído, había dos notas de más por cada tres verdaderas.

## Decisión

**Cada posible nota se sigue por sus armónicos**, desde antes del ataque hasta que suena (`follow-notes.ts`). En una nota nueva suben unos 27 dB. En una cuerda que ya sonaba, o en un roce, entre 0 y 4. Una red chica decide con eso, con lo que dijeron las otras y con lo que oyó el detector en vivo. Reemplaza las reglas fijas con las que se sumaba ese detector.

**La improvisación guarda el video**, si la cámara está encendida:

- Se puede ver con el sonido al revisar la tablatura, y se exporta con los demás archivos.
- Se guarda entero aunque se elija una parte, porque el navegador no puede cortarlo. Son unos 11 MB por minuto. La pantalla dice cuánto pesa y se puede no guardar.
- No sale del equipo ni entra en la copia del progreso.
- En la web el video exportado tiene sonido. En el escritorio el sonido no pasa por el navegador, y va aparte, en el WAV.

**El micrófono y la cámara se eligen en Mi equipo.** Se recuerdan también por su nombre, porque un navegador puede cambiarles el identificador.

**El traste y los BPM se escriben.** El traste tiene un campo en lugar de un botón por cada uno: en la computadora los números van ahí desde cualquier lado, y en el celular tocar un lugar vacío abre el teclado. El tempo va de 20 a 300 BPM, también en las tablaturas, que pueden ir más rápido que lo escrito.

## Números

Treinta fragmentos de GuitarSet, una octava abajo, de un guitarrista que ninguna red había oído. Cada mitad se midió entrenando el paso nuevo con la otra:

| Prueba                            | Antes | Ahora |
| --------------------------------- | ----- | ----- |
| De lo que escribe, cuánto se tocó | 59 %  | 83 %  |
| De lo que se tocó, cuánto escribe | 95 %  | 93 %  |

Las dos grabaciones del dueño. No se usaron para entrenar, y la red se eligió por GuitarSet:

| Prueba                         | Antes            | Ahora            |
| ------------------------------ | ---------------- | ---------------- |
| Notas correctas, 140 BPM       | 195 de 248, 79 % | 188 de 248, 76 % |
| Notas correctas, 80 BPM        | 111 de 128, 87 % | 109 de 128, 85 % |
| Escritas de más o mal, 140 BPM | 44               | 39               |
| Escritas de más o mal, 80 BPM  | 34               | 14               |

«De más o mal» suma las inventadas y las que tienen otra altura.

## Límites

- **A 140 BPM casi no mejora.** En muchas de las notas graves que faltan el volumen no sube en ese momento: baja entre 1 y 3 dB. No hay un ataque que seguir.
- La tablatura cargada a mano es lo que se quiso tocar. No se comprobó si cada nota sonó.

## Repetirlo

Después de `pnpm build:wasm`, `node --max-old-space-size=8000 scripts/train-bass-follow.mjs <carpeta de GuitarSet>` escribe `packages/content/src/bass-follow.json`.
