# ADR 0040: Escribir mejor lo que se tocó

- Estado: aceptado. El [ADR 0041](0041-seguir-cada-nota.md) agrega un paso que saca notas de más
- Fecha: 2026-12-25
- Cambia: [ADR 0029](0029-improvisar.md) en cómo se escribe la tablatura del bajo

## Contexto

El dueño grabó dos veces el mismo riff rápido, con ampli, micrófono y cámara, y cargó a mano lo que había tocado. La tablatura de la app no se parecía. Había tres fallas distintas:

- **Las notas:** el detector en vivo contesta en milisegundos y sigue una sola nota. Con cuerdas que quedan sonando se confunde.
- **El ritmo:** cada nota iba a la semicorchea más cercana por su cuenta, y se juntaban o se corrían.
- **La cámara:** el navegador pausa un video que sale de la página. Al empezar a tocar se escondía la imagen, y la app dejaba de ver sin avisar.

## Decisión

**Las notas del bajo se buscan de nuevo al terminar**, con toda la grabación:

- Dos redes chicas dicen qué notas empiezan en cada ataque. Miran el sonido de antes y de después. Corren en el equipo, en TypeScript, y solo se bajan al escribir una tablatura.
- Lo que oyó el detector en vivo suma.
- **Un riff que vuelve completa lo que no se oyó claro** en una de sus vueltas (`hearRiff`). Lo que se oyó distinto con claridad se respeta.
- Lo que suena menos de un cuarto que las notas es ruido de la mano, salvo que el detector lo haya oído.
- La guitarra sigue con el detector de antes.

**El ritmo se decide mirando toda la secuencia** (`quantize`): la distancia entre una nota y la siguiente pesa más que la grilla.

**La cámara**

- Sigue mirando aunque su imagen esté escondida. Hay una prueba automática.
- Antes de improvisar se espera a que encuentre el mástil. Se puede empezar igual.
- Si vio un dedo en el lugar, decide la cuerda. Si solo vio la mano, decide el lugar más cercano.
- La tablatura dice en cuántas notas vio la mano.

**La corrección se hace con el teclado**: flechas para moverse y números para escribir el traste, de una o dos cifras. Desde el [ADR 0041](0041-seguir-cada-nota.md) van en un campo.

## Entrenamiento

Con [GuitarSet](https://zenodo.org/records/3371780) (CC BY 4.0) una octava o más abajo, y con bajos sintetizados. A los dos se les quitan graves al azar, como hacen los micrófonos y los parlantes chicos. **Nunca se entrenó con las grabaciones del dueño.**

## Números

Las dos grabaciones del dueño, contra lo que cargó a mano:

| Prueba                          | Antes            | Ahora            |
| ------------------------------- | ---------------- | ---------------- |
| Notas con la altura justa, 140  | 142 de 248, 57 % | 195 de 248, 79 % |
| Notas con la altura justa, 80   | 103 de 128, 80 % | 110 de 128, 86 % |
| Notas de más, 140 BPM           | 16               | 28               |
| Notas de más, 80 BPM            | 21               | 29               |
| Semicorchea justa, 140 y 80 BPM | 54 % y 69 %      | 97 % y 99 %      |

El ritmo se midió con los ataques verdaderos.

La cámara, con otra grabación del dueño con video y posiciones pedidas. Se dan las notas y sus tiempos, y se mide dónde las pone:

| Prueba                  | Sin cámara | Con cámara |
| ----------------------- | ---------- | ---------- |
| Cuerda y traste exactos | 7 de 19    | 19 de 19   |

**Los umbrales, y qué redes usar, se eligieron mirando esas mismas dos grabaciones.** Otras versiones de la red daban entre 72 y 80 % a 140 BPM, y entre 83 y 86 % a 80. Con otro bajo, otro ampli u otra música puede dar menos.

## Límites

- **Se inventan más notas que antes**: 28 y 29. Muchas son cuerdas que siguen sonando.
- A 140 BPM, una de cada cinco notas sigue mal. La nota más grave se pierde seguido.
- De esas dos grabaciones no hay video: no se midió cuánto las mejora la cámara.
- Dos notas a la vez se escriben como una.
- Sin placa de video, la cámara ve alrededor de una imagen por segundo y ayuda menos.
- Falta probarlo con la cámara del celular.

## Repetirlo

`node --max-old-space-size=8000 scripts/train-bass-hearing.mjs <carpeta de GuitarSet>` entrena las redes y escribe `packages/content/src/bass-hearing.json`. El azar cambia el resultado: hay que medirlo antes de reemplazar el archivo.
