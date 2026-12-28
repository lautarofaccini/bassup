# ADR 0006: Ataques y confirmación de notas

- Estado: aceptado. El [ADR 0009](0009-ajuste-con-bajo-real.md) cambia la confirmación y el nivel mínimo. En el bajo, el [ADR 0044](0044-notas-con-celular.md) cambia cómo se decide la nota
- Fecha: 2026-12-21
- Tarea 8 de la Fase 0. Código en `crates/dsp`.

## Decisión

- **Ataque:** el sonido se divide en 7 bandas de una octava. Hay ataque cuando al menos dos superan 1,5 veces el máximo del período anterior. Los agudos se apagan rápido y permiten notar una nota repetida mientras la anterior suena.
- **Confirmación:** después del ataque se analiza solo el sonido nuevo. La nota se confirma con 3 estimaciones seguidas iguales y claridad de al menos 0,7. Sale un único evento por ataque.
- **Cortes de audio:** si el navegador saltea sonido, el corte parece un ataque. Cuando la nota es la misma que ya sonaba y el ataque es un salto de una sola muestra, tiene que seguir más fuerte después para contar.
- **Tiempo:** el evento guarda el momento del ataque, no el de la confirmación.
- El nivel mínimo, la claridad y la cantidad de estimaciones son configurables. El nivel mínimo va a salir de la calibración.

## Medición

Frases sintéticas de Bb0 a B3 y de E1 a D#4, con cuatro tipos de señal, incluidos micrófonos sin graves. Las repetidas van cada 150 ms.

| Situación                                              | Notas falladas, peor señal |
| ------------------------------------------------------ | -------------------------- |
| Notas distintas                                        | 0 %                        |
| Repetidas, poco ruido (40 dB)                          | 0 %                        |
| Repetidas, mucho ruido (20 dB)                         | 1 %                        |
| Nota larga de 3 s, contada una sola vez                | 0 %                        |
| Repetida a mitad de volumen, apagando antes la cuerda  | 1 %                        |
| **Repetida a mitad de volumen, con la cuerda sonando** | **18 %**                   |

- Ninguna nota confirmada tuvo la altura equivocada.
- Un minuto de ruido y un minuto de zumbido de 50 Hz por debajo del nivel mínimo no generaron notas.
- Confirmación (p95): hasta 57 ms en E estándar y 76 ms en C drop. Cumple los 80 ms del [ADR 0004](0004-latencia.md) y reemplaza los tiempos del [ADR 0005](0005-detector-de-notas.md), que no incluían la detección del ataque.
- Con la entrada estimada de la PC (78 ms), el total llega a unos 154 ms. El límite es 160.
- Error en el momento del ataque: hasta 4 ms (p95).

## Cortes de audio

Apareció en las pruebas de punta a punta: con un corte en medio de una nota, el detector inventaba otra en más del 90 % de los casos. La PC piloto tuvo 3 saltos en 45 segundos al medir la latencia.

Con la verificación, según el tipo de corte, pasaba entre el 0 y el 5 % de las veces (240 cortes de cada tipo); hoy, hasta el 10 % ([ADR 0044](0044-notas-con-celular.md)). La precisión no bajó respecto de la línea de base. Aplicarla a todos los ataques, y no solo a los que parecen un corte, perdía hasta un 9 % más de repetidas suaves.

## Límites conocidos

- Son señales sintéticas. No incluyen ruido de dedos, distorsión, eco de la sala ni otras cuerdas sonando.
- Una nota repetida mucho más suave, sin apagar la cuerda, se puede perder. Hay que medir con grabaciones cuánto pasa en la práctica.
- Los tonos más fuertes que el nivel mínimo, como la voz de la app, pueden contar como notas. Se resuelve en el puente de audio (tarea 12).
