# ADR 0004: Latencia del navegador

- Estado: aceptado. El [ADR 0010](0010-app-de-escritorio.md) suma la app de escritorio
- Fecha: 2026-12-21
- Spike 1 del [ADR 0001](0001-arquitectura.md). [Código](https://github.com/lautarofaccini/bassup/tree/71634a62f971fcf2195b6d24523b20cf5846cb8c/spikes/latency).

## Medición

Una corrida por equipo en Chrome 159, con 100 chasquidos por el aire, de parlante a micrófono. PC: Windows 10 con su parlante y micrófono. Celular: Poco X6 Pro.

| Medida                        | Umbral (PC) | PC           | Celular       |
| ----------------------------- | ----------- | ------------ | ------------- |
| Ida y vuelta, p95             | ≤ 50 ms     | **155,7 ms** | 220,9 ms      |
| Ida y vuelta, p50             | —           | 155,6 ms     | 220,9 ms      |
| Variación (desvío estándar)   | ≤ 5 ms      | **16,7 ms**  | 0,1 ms        |
| Mínimo y máximo               | —           | 148,6 y 272  | 220,7 y 220,9 |
| Chasquidos oídos              | —           | 100          | 99            |
| Salida informada por Chrome   | —           | 78 ms        | 57 ms         |
| Entrada estimada              | —           | 78 ms        | 164 ms        |
| Entrada + 107 ms de detección | ≤ 160 ms    | **185 ms**   | 271 ms        |

La entrada estimada es la ida y vuelta menos la salida que informa Chrome (`baseLatency + outputLatency`). Es una cuenta, no una medición: si Chrome informa de menos, la entrada real es menor. Los 107 ms son los previstos en el ADR 0001.

**El spike no cumple.** La ida y vuelta triplica el umbral de la PC. El celular, que es informativo, también supera los 250 ms que se consideraban usables.

La demora es casi constante: en la PC, p50 y p95 difieren en 0,1 ms. El desvío alto sale de unos pocos chasquidos atípicos. Esa corrida tuvo 3 saltos en el audio y una señal muy baja (pico de 0,01), pero no se sabe cuál fue la causa.

## Decisión

Se mantiene la app web. La latencia no se da por resuelta: se compensa donde importa el tempo y se reduce donde importa la respuesta.

1. **El tempo se corrige con la demora medida.** Al ser casi constante, se resta de la hora del ataque. La calibración tiene que medirla en cada equipo y guardarla por dispositivo.
2. **La detección tiene que confirmar en 80 ms o menos en la PC**, en vez de los 107 previstos. Con 78 ms de entrada, el total queda dentro de los 160 ms. Se mide en las tareas 7 y 8.
3. **Los intentos con saltos de audio se descartan**, como ya pedía el [ADR 0003](0003-wasm-audioworklet.md).
4. **En el celular no se promete respuesta inmediata.** Aun sin tiempo de detección, la entrada estimada ya usa 164 ms.

## Por qué no Tauri todavía

El plan pedía evaluarlo si la ida y vuelta superaba los 100 ms. El audio nativo podría bajar la entrada y la salida, pero no hay medición propia que diga cuánto. Además obliga a instalar la app. El mapa del mástil, primer ejercicio, no depende del pulso.

Se hace un spike de audio nativo si pasa algo de esto:

- La detección no llega a 80 ms.
- Al probar con el bajo, la respuesta se siente lenta.
- La demora cambia tanto entre sesiones que no se puede compensar.

## Límites conocidos

- Es una sola corrida por equipo. Falta ver si la demora cambia al reiniciar el navegador.
- El celular informó 53 ms de diferencia entre el reloj de audio y el del sistema, sin saltos en la grabación. No se investigó.
- La prueba usa el parlante del equipo. Con una interfaz USB hay que repetirla.
