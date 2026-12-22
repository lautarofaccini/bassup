# ADR 0005: Detector de notas

- Estado: aceptado
- Fecha: 2026-12-21
- Spike 4 del [ADR 0001](0001-arquitectura.md). Código en `crates/dsp`.

## Decisión

- El detector usa el método McLeod (MPM), que busca el período de la onda. Por eso reconoce la nota aunque falte la fundamental.
- **La ventana sale del instrumento configurado**: 2,3 períodos de la nota más grave del rango. Con C drop son las 4096 muestras previstas; en E estándar bajan a 2944 y responde antes.
- **El salto baja de 512 a 256 muestras**, para confirmar antes. Hay una estimación cada 5,3 ms.

## Medición

Cuerdas pulsadas sintéticas a 48 kHz, con desafinaciones de 30 cents, tres puntos de ataque y ruido de 20 y 40 dB. Se cuenta cada estimación con la ventana llena.

| Señal (Bb0 a C5)             | Nota correcta (≥ 99,5 %) | Error de octava (≤ 0,2 %) |
| ---------------------------- | ------------------------ | ------------------------- |
| Directa                      | 99,913 %                 | 0 %                       |
| Micrófono sin graves, 150 Hz | 100 %                    | 0 %                       |
| Micrófono sin graves, 300 Hz | 99,991 %                 | 0 %                       |
| Sin fundamental              | 100 %                    | 0 %                       |

Tiempo desde el ataque hasta la tercera estimación correcta seguida, viniendo del silencio o de otra nota:

| Afinación  | p95 (≤ 80 ms) | Máximo |
| ---------- | ------------- | ------ |
| E estándar | 52 ms         | 52 ms  |
| C          | 57 ms         | 57 ms  |
| C drop     | 68 ms         | 68 ms  |

Cumple el límite de 80 ms del [ADR 0004](0004-latencia.md). Con los 78 ms de entrada estimados en la PC, el total estimado llega a unos 146 ms en C drop (p95).

Los umbrales quedan como tests en `crates/dsp/tests`.

## Límites conocidos

- **Son señales sintéticas.** La precisión con el bajo, el ampli y el micrófono se mide en la tarea 15.
- El tiempo supone que se sabe qué nota es la correcta. La confirmación real, con detección de ataque, es la tarea 8 y se mide de nuevo.
- Las señales no incluyen zumbido eléctrico, distorsión ni dos cuerdas sonando a la vez.
