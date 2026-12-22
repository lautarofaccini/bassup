# ADR 0014: Afinador, afinación propia y sonido perdido

- Estado: aceptado
- Fecha: 2026-12-22

## Decisión

- **Afinador guiado.** Pide una cuerda por vez, de la más grave a la más aguda, y pasa sola a la siguiente después de unos 0,6 s dentro de ±5 cents. No busca la nota más cercana: al bajar de E a C, cada cuerda está más cerca de la nota de otra que de la propia. Escucha hasta 7 semitonos de distancia.
- **Afinación personalizada** de 4 a 6 cuerdas, cada una más aguda que la anterior. La referencia de La se elige entre 432 y 444 Hz.
- **Aviso al practicar.** Si las últimas cuatro notas correctas de una cuerda están más de 30 cents corridas para el mismo lado, la app pide revisar la afinación. No interrumpe.
- **Sonido perdido.** Si durante una pregunta faltó sonido o el reloj de audio se atrasó más de 60 ms, el intento no se guarda ni suma (ADR 0003).

## Qué hay que probar con el bajo

- Que el afinador coincida con otro de confianza.
- Que no aparezca "Revisá la afinación" con el bajo afinado, sobre todo pulsando fuerte.
