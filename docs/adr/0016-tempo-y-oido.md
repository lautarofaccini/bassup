# ADR 0016: Ejercicios a tempo y de oído

- Estado: aceptado; falta probarlo con el bajo
- Fecha: 2026-12-22

## Medición

Un clic mezclado con 336 notas sintetizadas, cerca de cada ataque. Un pulsado llega a 0,3 de volumen:

| Clic          | Volumen | Notas detectadas | Notas de más |
| ------------- | ------- | ---------------- | ------------ |
| Ninguno       | 0       | 336              | 0            |
| 2 kHz, 10 ms  | 0,1     | 334              | 125          |
| 4 kHz, 30 ms  | 0,1     | 336              | 108          |
| 8 kHz, 30 ms  | 0,1     | 335              | 47           |
| 8 kHz, 30 ms  | 0,03    | 336              | 1            |
| 12 kHz, 40 ms | 0,1     | 324              | 17           |

Ningún clic que se oiga bien por parlantes deja de confundir al detector.

## Decisión: tempo

- **Cuenta audible, serie visual.** Suenan cuatro tiempos antes de cada serie; después el pulso se ve en pantalla. Con auriculares se puede activar el clic durante la serie, que es el de 8 kHz y volumen bajo.
- **El resultado llega al final de la serie.** Es el modo diferido del ADR 0007.
- **Se mide la regularidad.** El retraso del equipo no se conoce, así que cada serie se compara con su propio retraso habitual, entre −120 y 400 ms. Tocar siempre igual de tarde no se marca como error.
- **Serie limpia:** todas las notas, ninguna de más y cada una a menos del 20 % de su duración del pulso (entre 40 y 90 ms).
- **Tres limpias seguidas** (dos, o una sin ningún error, para quien ya sabe cuatro pasos: sube un 15 % y arranca más rápido) suben 5 bpm; tres falladas bajan 5. Entre 40 y 200 bpm. La serie cambia al salir limpia o después de tres intentos.
- Los tres toques de control no funcionan durante la serie: pueden ser parte del ejercicio.

## Decisión: oído

- La app dice la tónica y muestra dónde está. Cuando suena, toca el intervalo y espera la segunda nota en su octava exacta. No nombra el intervalo hasta que se resuelve.
- Si la respuesta está mal, vuelve a sonar. No se escucha el micrófono mientras tanto.
- El orden parece al azar pero es fijo, para poder continuar otro día. No pide más de tres veces seguidas el mismo intervalo.

## Qué hay que probar con el bajo

- Que una serie bien tocada salga limpia, a 60 y a 120 bpm, en la web y en el escritorio.
- Qué valor de ± ms aparece tocando lo más parejo posible.
