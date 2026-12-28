# Grabaciones etiquetadas

Cada `nombre.wav` va con un `nombre.json`. `pnpm accuracy` las mide todas y compara el resultado con `crates/dsp-cli/baseline.json`.

El repo es público: acá solo van grabaciones que su autor haya aprobado publicar.

`phone-1` y `phone-2` no son de nadie tocando: son notas sueltas de [NSynth](https://magenta.tensorflow.org/datasets/nsynth) (Google, CC BY 4.0) armadas como una lección y pasadas por lo que hace un celular: sin graves, con roces, ruido y los sonidos de la app. Se hacen con `python scripts/bass-clips.py phone <datos> fixtures`.

```json
{
  "schema": 1,
  "input": "mic",
  "tuning": ["E1", "A1", "D2", "G2"],
  "a4Hz": 440,
  "frets": 20,
  "notes": [{ "string": 0, "fret": 3, "attack": 0.52 }]
}
```

La **Prueba con ampli** entrega las dos cosas: **Bajar grabación** y **Bajar etiquetas**. Antes de usarlas hay que revisar que se haya tocado lo que pedía, y completar a mano el `attack` de las notas que la app no oyó.

- `input`: por dónde entró el sonido. Cada tipo se informa por separado.
- `tuning`: cuerdas al aire, de la más grave a la más aguda.
- `string`: 0 es la cuerda más grave.
- `gate`: nivel mínimo que calculó la app para esa grabación. Se puede omitir.
- `attack`: segundos desde el inicio. Se puede omitir si la grabación tiene una sola nota.
- Si el WAV tiene varios canales, se usa el primero.
