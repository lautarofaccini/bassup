# ADR 0009: Ajuste con un bajo real

- Estado: aceptado
- Fecha: 2026-12-22
- En el bajo, el [ADR 0044](0044-notas-con-celular.md) reemplaza la claridad que baja con el tiempo.
- Cambia la confirmación del [ADR 0006](0006-ataques-y-confirmacion.md) y el límite de 80 ms del [ADR 0004](0004-latencia.md).

## Qué pasó

Primera prueba con bajo, ampli y el micrófono de la PC, en E estándar. La prueba acertó 8 de 20 posiciones y detectó 26 notas de más. La grabación mostró dos causas:

- **Roces y cuerdas que quedan sonando.** El nivel mínimo salía solo del ruido de fondo (0,008). Las notas tocadas llegaban a entre 0,3 y 1, y los ruidos de dedos a entre 0,01 y 0,03.
- **El arranque real de la nota es confuso.** Durante los primeros 40 a 90 ms parece otra nota, con una claridad de hasta 0,9. El sonido sintético no tiene ese arranque, y el detector se apuraba.

## Decisión

- **Nivel mínimo según el toque:** al empezar se piden tres notas. El mínimo es el 20 % de su nivel, o el del ruido de fondo si es mayor.
- **Claridad que baja con el tiempo:** pide 0,95 al principio. Entre los 85 y los 110 ms baja a 0,7, porque los micrófonos sin graves nunca llegan a 0,95. Alcanza con 2 estimaciones iguales seguidas.
- **Cuerda apagada antes de preguntar:** la siguiente pregunta espera a que el nivel baje de la mitad del mínimo. A los 8 segundos sigue igual, por si hay un ruido constante.
- **La prueba con ampli no apura:** espera hasta 30 segundos cada nota.
- **Recorrido de una nota por el mástil:** ida y vuelta mirando, ida y vuelta de memoria, y después mezclada con la anterior. Lo guiado no suma puntaje.

## Medición

Misma grabación, 21 notas etiquetadas a mano:

| Ajuste                             | Bien   | Otra octava | Otra nota | Perdidas | De más | Confirmación, máx. |
| ---------------------------------- | ------ | ----------- | --------- | -------- | ------ | ------------------ |
| Anterior                           | 14     | 2           | 4         | 1        | 27     | 86 ms              |
| Solo con el nivel mínimo nuevo     | 16     | 3           | 2         | 0        | 4      | 86 ms              |
| **Nivel mínimo y claridad nuevos** | **21** | 0           | 0         | 0        | 2      | 97 ms (p95)        |

## Costo

- **Confirmar tarda más.** El límite de los tests pasa de 80 a 115 ms. En el banco sintético, el p95 de los micrófonos sin graves pasa de 57–77 ms a 95–112 ms. Con señal directa casi no cambia, salvo en las repetidas suaves (73 a 93 ms).
- El total estimado en la PC pasa de 154 a unos 175 ms y supera el límite de 160 del ADR 0004. Se acepta: responder rápido y mal es peor. Vuelve a abrir la opción de audio nativo si se siente lento.
- La línea de base se reescribió a propósito. En aciertos, el único grupo que baja es el de repetidas suaves con el peor micrófono (1193 a 1182 de 1216).

## Confirmación

Con los ajustes nuevos, el usuario repitió la prueba en E estándar: 20 de 20 en la PC, que esta vez captaba seis veces más bajo, y 20 de 20 en el Poco X6 Pro. Las notas de más fueron 3 y 2, todas con la altura de la nota que ya sonaba.

## Límites conocidos

- Los ajustes salieron de una sola grabación, y confirmarlos en C drop.
- La grabación no está en `fixtures/`, porque el repo es público. Se mide en la PC del usuario con `bassup-dsp measure grabaciones`.
