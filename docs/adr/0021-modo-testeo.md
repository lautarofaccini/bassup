# ADR 0021: Modo testeo

- Estado: reemplazado por el [ADR 0043](0043-modo-testeo-completo.md)
- Fecha: 2026-12-23

## Decisión

- Las pruebas que hacen falta son datos (`packages/content/src/trials.json`). Una prueba respondida se saca; para volver a pedirla se sube su versión.
- Una prueba tiene pasos de dos tipos: una serie con metrónomo, que usa el mismo ejercicio que la práctica, o escuchar lo que se pide. Los pasos avanzan solos.
- Cada paso muestra la consigna, toca un ejemplo sobre el mástil, cuenta 3, 2, 1 y recién ahí mide. El ejemplo también es un dato de la prueba.
- El tiempo corre desde la primera nota. Sin nada en 15 segundos, se pausa y avisa.
- Se puede pausar, repetir o saltar un paso, y hacer uno solo desde la lista. Durante una pausa no se graba.
- Una nota equivocada se avisa en el momento.
- El reporte dice si es de la web, Android, iOS o escritorio, la versión de la app, la afinación, el ruido y lo que se midió en cada paso. Se le puede sumar un comentario.
- La grabación entera se puede bajar. Nada se envía solo.
- Nada de lo que se toca acá cuenta como progreso, porque algunos pasos piden tocar mal a propósito.
- La prueba con ampli pasa de **Ajustes** a esta pantalla.

## Pruebas actuales

| Prueba                       | Qué responde                                                                             |
| ---------------------------- | ---------------------------------------------------------------------------------------- |
| Silencios, técnica y volumen | Si una cuerda que suena cuenta como nota nueva, y si la app sigue los cambios de volumen |
| Hammer-on, pull-off, bends…  | Qué oye hoy el detector en cada técnica, y grabaciones para desarrollar el análisis      |
