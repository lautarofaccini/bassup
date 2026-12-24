# ADR 0019: Arranque inmediato

- Estado: aceptado
- Fecha: 2026-12-23
- Aplica el principio 2 de la [filosofía](../filosofia.md). Completa la calibración del [ADR 0009](0009-ajuste-con-bajo-real.md).

## Decisión

- **El nivel del toque se recuerda por micrófono**, en el equipo y fuera del perfil. La clave es el identificador más el nombre: el `groupId` del navegador cambia en cada carga.
- **El ruido se mide siempre**, porque cambia de un día a otro. Con el toque ya conocido alcanzan 0,7 s en lugar de 1,5.
- **El nivel mínimo sigue al bajista mientras toca.** Sale de las últimas 8 notas y cambia cuando el volumen varía más de un 40 %. Lo que suena mientras la app habla o toca notas no cuenta.
- **Vuelve a pedir las tres notas** en estos casos:
  - El ruido de hoy tapa las notas suaves y no es el que había al calibrar.
  - Antes de la primera nota, suena algo con altura por debajo del mínimo durante unos 2 segundos.
  - Pasan 30 segundos sin oír ninguna nota. Desde ahí se ofrece seguir sin micrófono.
- **La prueba con ampli calibra siempre** y deja el mínimo fijo, porque sirve para medir.

## Medición

Desde tocar el ejercicio hasta la primera pregunta, en Chromium con sonido sintético:

|                  | Tiempo      |
| ---------------- | ----------- |
| Primera vez      | 7,2 a 7,9 s |
| Desde la segunda | 1,4 s       |

La primera vez incluye las tres notas de la grabación. La práctica del día suma 3 segundos para leer qué ejercicio viene.

## Medición con un bajo real

Después de un tapping fuerte, el mínimo subió a 0,134 y la app no oyó el acorde que siguió. Desde entonces una subida queda limitada, para seguir oyendo las notas de antes, hasta que muchas notas seguidas confirman que el volumen cambió.

## Límites conocidos

- Si el volumen baja más de cinco veces después de la primera nota, la app deja de oír el bajo y termina en pausa. Al empezar otra vez, vuelve a calibrar.
- Hablar cerca del micrófono antes de la primera nota puede hacer que pida las tres notas de nuevo.
- Falta probarlo con un bajo real: [práctica diaria](../pruebas/practica-diaria.md), punto 6.
