# ADR 0003: DSP en WASM dentro del AudioWorklet

- Estado: aceptado
- Fecha: 2026-12-21
- Spikes 2 y 5 del [ADR 0001](0001-arquitectura.md). [Código](https://github.com/lautarofaccini/bassup/tree/71634a62f971fcf2195b6d24523b20cf5846cb8c/spikes).

## Medición

Chrome en Windows 10, Ryzen 5 3600. Detector MPM con FFT de 8192, ventana de 4096 y salto de 512, alimentado por el micrófono falso y con la interfaz cargada (canvas a 60 fps y bloqueos de 40 ms cada 200 ms).

| Medida                                  | Umbral              | Resultado                                  |
| --------------------------------------- | ------------------- | ------------------------------------------ |
| Cálculo por bloque, p99                 | ≤ 0,8 ms            | 0,15 ms                                    |
| Cálculo por bloque, máximo              | 2,67 ms disponibles | 0,52 ms                                    |
| Bloques fuera de tiempo en 10 min       | 0                   | 0 de 225.394                               |
| Audio perdido en 10 min                 | 0                   | 0 (10 ms de diferencia total con el reloj) |
| Diferencia entre WASM y nativo          | < 0,1 cent          | 0,006 cents en 578 estimaciones            |
| WASM comprimido                         | ≤ 150 KB            | 95 KB                                      |
| Micrófono falso, 6 notas entre Bb0 y G2 | 20 de 20 iguales    | 20 de 20 en Windows y en CI (Linux)        |

## Decisión

- El DSP corre en WASM dentro del AudioWorklet, como preveía la arquitectura. No hace falta pasarlo a un Worker.
- El módulo se compila en el hilo principal y se pasa por `processorOptions`. En el worklet no existen `fetch`, `TextDecoder` ni `performance`, lo que confirma evitar `wasm-bindgen`.
- La memoria se reserva al iniciar. No creció durante la corrida.
- Los tests e2e usan el micrófono falso de Chrome con WAV conocidos.

## Límites conocidos

- **Con la PC muy exigida se pierde audio.** Una primera corrida de 10 minutos, simultánea con otras pruebas que abrían varios Chrome, tuvo 20 bloques fuera de tiempo (el peor, 38,7 ms) y 1,24 s de atraso. Sin esas pruebas no se repitió. La carga simultánea es la explicación más probable, no una causa demostrada.
- **`playbackStats` no avisó** de esa pérdida: informó cero cortes. La app tiene que detectarla comparando el reloj de audio con el del sistema, y descartar el intento afectado en vez de marcarlo como error del usuario.
- La señal fue sintética. La detección con micrófono y ampli se mide en las tareas 7 y 15.
- Chrome informó unos 67 ms de latencia de salida en esta PC. Pesa en el spike 1, que todavía no se hizo.
- Falta medirlo en el celular de referencia.
