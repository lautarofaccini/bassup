# ADR 0027: Un nivel por disciplina

- Estado: aceptado; falta ajustar los umbrales con el bajo
- Fecha: 2026-12-24
- Reemplaza el camino de etapas y **Rendir la etapa** del [ADR 0018](0018-practica-diaria.md)
- La práctica diaria la cambia el [ADR 0047](0047-elegir-que-practicar.md)

## Contexto

El camino era uno solo: quien sabía escalas pero no ritmo tenía un único punto de avance. La prueba de nivel mandaba al bajista a elegir qué etapa creía saber.

## Decisión: disciplinas

- Son diez: mástil, tempo y ritmo, técnica, intervalos, oído, escalas, acordes, teoría, velocidad y líneas. Están en `packages/content/src/disciplines.json`, cada una con sus pasos en orden.
- Un paso es un ejercicio, o un ejercicio a cierto tempo (`speed-fingers@80`). Un tempo alcanzado cubre los más lentos.
- Cada disciplina tiene dos pasos abiertos a la vez, para que uno difícil no frene. Se abre cuando está hecho lo que necesita de otras, o cuando ya se sabe algo de ella.
- Teoría es nueva: pregunta «Quinta justa de C» y se contesta tocando la nota en cualquier cuerda y octava.

## Decisión: evaluación

- Busca hasta dónde llega cada disciplina, sin preguntar todos los pasos. Sube de a dos mientras salen bien y después busca en el medio. Empieza cerca del nivel de las disciplinas ya evaluadas.
- No muestra el mástil, ni un ejemplo, ni la respuesta. En oído, técnica y ritmo muestra solo la consigna.
- Un paso se da por sabido con 4 preguntas bien; de oído, 5; si la pregunta es una escala entera, 2, con un error permitido en cada una. Con 2 preguntas mal termina. Con metrónomo hay dos intentos y alcanza con que uno tenga el 85 % de las notas a tiempo.
- Hay 12 segundos para la primera nota. «No la sé» se contesta con el botón o con tres toques de la cuerda más aguda.
- Dos preguntas en silencio hacen una pausa y no cuentan, por si no hay nadie. Después de esa pausa, el silencio cuenta como no saber.
- Si la computadora pierde sonido, la pregunta o la serie se repite, hasta tres o cuatro veces. Así una computadora lenta no la deja sin fin.
- Si una disciplina queda en cero, no se evalúan las que se apoyan en ella. Se pueden evaluar aparte.
- Cada disciplina se guarda al terminar: se puede cortar y seguir otro día. Volver a evaluar puede subir el nivel, nunca bajarlo.
- Líneas y temas no se evalúa: sus ejercicios muestran qué tocar.

## Decisión: práctica diaria

- Los objetivos salen del paso siguiente de cada disciplina, y rotan entre ellas.
- Las respuestas de la evaluación entran en el repaso, pero no cumplen objetivos.

## Datos

Evento nuevo `level.assessed`, y tabla derivada `assessed`. Una versión anterior de la app no puede importar un archivo que tenga ese evento. Lo aprobado antes se conserva.

## Qué falta medir

Los umbrales y los 12 segundos son un punto de partida. El [modo testeo](../pruebas/modo-testeo.md) lo pregunta.
