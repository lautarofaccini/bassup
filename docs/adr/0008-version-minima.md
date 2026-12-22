# ADR 0008: Versión mínima antes de cerrar la Fase 0

- Estado: aceptado
- Fecha: 2026-12-21
- Pedido del usuario.

## Decisión

Se adelanta una versión mínima del mapa del mástil, primer ejercicio de la Fase 1. Permite practicar ya y probar el detector con un bajo real, que es el mayor riesgo pendiente.

Incluye:

- **Ejercicio continuo:** pide cuerda y nota, corrige, muestra la posición a los 8 segundos y repite más lo que se falla. Se pausa solo si nadie toca.
- **Prueba con ampli:** pide 20 posiciones y entrega un resultado para copiar y la grabación. Nada sale del equipo.
- **Nivel mínimo automático:** al empezar mide 2 segundos de silencio.

## Qué queda para después

- Voz y sonidos: el micrófono también los oye. Hay que resolverlo antes.
- Progreso guardado y perfiles (tareas 10 y 11). Hoy solo se guardan los ajustes.
- Textos con `@solid-primitives/i18n` (tarea 11). Hoy hay un diccionario tipado en español e inglés.
- Afinador (tarea 13).
- Descartar los intentos con saltos de audio, como pide el [ADR 0003](0003-wasm-audioworklet.md). Hoy la prueba con ampli los informa, pero el ejercicio no los descarta.

## Límites conocidos

- El sonido no indica en qué cuerda se tocó. Una nota correcta en otra cuerda cuenta como buena si también existe en la pedida.
- Todo se probó con un micrófono simulado. Falta la prueba con bajo.
