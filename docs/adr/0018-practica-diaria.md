# ADR 0018: Práctica diaria, camino y práctica sin micrófono

- Estado: aceptado
- Fecha: 2026-12-22
- Cambiado en parte por el [ADR 0026](0026-de-menos-a-mas.md). El camino de etapas lo reemplaza el [ADR 0027](0027-nivel-por-disciplina.md). Los objetivos y la duración, el [ADR 0047](0047-elegir-que-practicar.md)
- Aplica la [filosofía](../filosofia.md). Reemplaza la sugerencia del [ADR 0012](0012-progreso-guardado.md).

## Decisión

**Camino (`packages/content/src/path.json`)**

- Nueve etapas como datos. Cada una mezcla tipos de ejercicio.
- Un ejercicio se aprueba con 8 aciertos en los últimos 10, o con 3 series limpias en las últimas 5 si es con metrónomo. Una vez aprobado, no se pierde.
- Una etapa se completa cuando queda a lo sumo un ejercicio sin aprobar, para que nadie quede trabado en uno.
- Completar una etapa abre la siguiente y todas las anteriores. **Rendir la etapa** pide 10 respuestas de memoria por ejercicio, sin los de metrónomo: sirve para saltear lo que ya se sabe y como prueba de nivel.
- El modo libre tiene todos los ejercicios, sin candados. Lo que se toca ahí también cuenta.

**Objetivos del día (`packages/core/src/plan.ts`)**

- Son tres. Salen de cómo estaba el progreso al empezar el día, así que no cambian mientras se practica.
- Pesa más lo no aprobado de la etapa actual. Lo aprobado sube con los días sin tocarlo y con los errores. Se alternan tipo de ejercicio, y novedad con repaso.
- Un objetivo se cumple con 5 respuestas, o 2 series con metrónomo.
- La racha cuenta los días con cualquier práctica.

**Sesión**

- Dura 1, 5, 15 o 30 minutos, o no tiene límite. Con 1 minuto hay un solo ejercicio; en las demás, bloques de hasta 3 minutos que terminan al cerrar una serie.
- Primero van los objetivos pendientes y después lo que más falta hace. Nunca se repite un ejercicio dos veces seguidas si hay otro.
- Después de un bloque con menos de la mitad bien, viene algo ya aprobado. Con 2 aciertos o menos en 8 respuestas, el bloque termina antes.
- La ayuda en el mástil desaparece cuando el ejercicio sale bien y vuelve si se falla.

**Sin micrófono**

- La app marca el ritmo: pregunta, da tiempo, y muestra y hace sonar la respuesta. En los de tempo, el metrónomo suena siempre.
- Suma a la racha y a los objetivos del día. No aprueba ejercicios, no abre etapas y no cambia el repaso.
- Se ofrece también cuando el micrófono falla o no se oye el bajo.
- Es un ajuste del equipo, no del perfil: depende del micrófono de cada uno.

**Datos**

- Evento nuevo `practice.followed`, y tablas derivadas `passed` y `followed`. Una versión anterior de la app no puede importar un archivo que tenga ese evento.

## Qué falta medir

Los umbrales son un punto de partida. Se ajustan con lo que muestre [la prueba](../pruebas/modo-testeo.md).
