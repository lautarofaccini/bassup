# ADR 0007: Devolución inmediata o diferida

- Estado: aceptado; falta elegir el modo inicial de cada ejercicio
- Fecha: 2026-12-21
- Propuesta del usuario, a partir de la latencia medida en el [ADR 0004](0004-latencia.md).

## Decisión

La detección corre siempre mientras se toca. Lo que cambia es cuándo se muestra el resultado:

- **Inmediata:** cada nota se responde apenas se confirma.
- **Diferida:** mientras se toca no se muestra ni suena ninguna corrección. Al terminar aparecen los errores, que ya están calculados.

En la diferida, la secuencia termina cuando pasa lo primero de esto:

- Se confirma la última nota esperada.
- Hay un silencio prolongado. La duración es configurable y tiene en cuenta los silencios escritos en el ejercicio.

El modo es una preferencia del perfil y cada ejercicio sugiere uno. Los dos usan los mismos eventos, así que el progreso se puede comparar. El intento guarda en qué modo se hizo.

## Por qué

- La demora deja de notarse, porque no hay nada que esperar mientras se toca.
- No distrae en ejercicios de tempo y escalas.
- No hace falta analizar todo al final: el resultado está listo al terminar.

El modo diferido no reemplaza al inmediato. En el mapa del mástil la app pide una nota y necesita la respuesta para seguir.

## Qué queda por resolver

- **Modo inicial de cada ejercicio.** Se prueban los dos con el bajo. Punto de partida: inmediata en mapa del mástil, diferida en tempo y escalas.
- **Metrónomo.** El micrófono también lo oye y puede confundirlo con un ataque. Hay que medirlo con parlante, auriculares y metrónomo visual.
- **Pulso.** Para comparar la nota con el metrónomo se resta la ida y vuelta completa, que en la PC es de 156 ms. La calibración la mide en cada equipo.
- **Segunda pasada.** Con la secuencia terminada se podría reanalizar el audio con más contexto, por ejemplo para las repetidas suaves. Se evalúa si las grabaciones muestran que hace falta.
