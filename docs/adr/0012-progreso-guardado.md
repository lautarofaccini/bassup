# ADR 0012: Progreso guardado y repetición espaciada

- Estado: aceptado. La sugerencia la reemplaza el [ADR 0018](0018-practica-diaria.md)
- Fecha: 2026-12-22
- Aplica el [ADR 0002](0002-sqlite-opfs.md) y el modelo de eventos aprobado en la Fase 0.

## Decisión

**Datos (`packages/db`)**

- Cada intento se guarda en el momento, en un registro de solo inserción. El evento y las tablas derivadas van en la misma transacción.
- Las tablas derivadas se rehacen desde los eventos cuando cambia `PROJECTION` en `store.ts`. Así se puede cambiar cómo se calcula el progreso sin perder historia.
- Kysely escribe las consultas con tipos; SQLite las ejecuta de forma directa en el Worker.
- Con otra pestaña abierta se avisa y se espera. Lo tocado mientras tanto se guarda si la otra se cierra antes.
- Si la base no abre, se avisa y se puede practicar igual.

**Repetición (`packages/core/src/skill.ts`)**

- Leitner, con repasos a 1, 2, 4, 8, 16 y 32 días. Un fallo vuelve a empezar. Se eligió antes que FSRS porque alcanza con acierto o error y se puede seguir a mano. Con los eventos guardados se puede cambiar después.
- Lo que se aprende se identifica por la nota al aire de la cuerda, no por su número. C estándar y C drop comparten tres cuerdas, y también lo aprendido en ellas.
- "Notas al azar" pregunta más lo fallado, después lo que toca repasar, lo nuevo y lo sabido.
- Los ejercicios con orden siguen en la serie siguiente, o repiten la que quedó a medias.
- Solo cuentan los intentos de memoria. Las preguntas que pasan en silencio antes de una pausa no se guardan.

**Sugerencia**

- Recorre los ejercicios en orden, hasta tres a la vez, y propone el que hace más que no se practica.
- Uno está aprendido con 85 % a la primera en los últimos 20 intentos, repartidos en dos días o más. A los 7 días sin practicarlo se vuelve a proponer.

Los umbrales son un punto de partida. Se ajustan con práctica real.

## Qué queda para después

- Eventos de instrumentos y afinaciones, varios perfiles y borrado de un perfil (tarea 11). Hoy hay un solo perfil, sin nombre.
- Pasar el progreso entre equipos. El navegador y la app de escritorio guardan cada uno el suyo.
- Pantalla de progreso por ítem.
- Medir la base en el celular.
