# ADR 0001: Arquitectura base

- Estado: aceptado
- Fecha: 2026-12-21

## Contexto

Bassup escucha el bajo, valida lo tocado y sigue el progreso sin que haya que tocar la pantalla. Es un producto general; la configuración del autor es el caso piloto. `SPEC.md` sección 2 define la arquitectura y compara las alternativas.

## Decisión

Se adopta la sección 2 de `SPEC.md`: app web local primero; DSP en Rust compilado a WASM dentro de un AudioWorklet; lógica musical en TypeScript puro; SolidJS y Vite; SQLite WASM sobre OPFS en un Worker; registro de eventos inmutable; hosting estático en Cloudflare Pages.

Con estas precisiones:

1. **Rango de detección.** Sale del instrumento configurado, no de un límite fijo de 400 Hz. Un bajo de 6 cuerdas con 24 trastes llega a C5 (523 Hz) y la afinación C drop baja a Bb0 (29,1 Hz).
2. **Latencia.** La ventana de 4096 muestras a 48 kHz dura 85 ms. Con salto de 512 y 3 cuadros estables, la confirmación llega a unos 107 ms, más la latencia de entrada. El tempo se mide con la hora del ataque, no con la de la confirmación.
3. **SQLite.** Se parte de `opfs-sahpool` (más rápido, sin COOP/COEP, una sola conexión) y se compara con `opfs`. COOP/COEP se mantiene porque lo necesita el buffer compartido.
4. **SolidJS 1.9.** `vite-plugin-solid` 2.11 solo declara soporte para Solid 1.x. Se migra a 2.x cuando el plugin estable lo soporte.
5. **Sin `wasm-bindgen`.** Su código de enlace depende de APIs que pueden faltar en el AudioWorklet. Se verifica en el spike 2.
6. **Paquetes.** Se suman `crates/dsp-cli` y `packages/content` a la estructura del SPEC.

## Entrada piloto: micrófono frente al ampli

El autor todavía no tiene interfaz de audio. El caso piloto pasa a ser el micrófono de la PC escuchando un amplificador, que además es el equipo más accesible para cualquier usuario. La interfaz USB sigue soportada y se mide cuando esté disponible.

Consecuencias:

- **Fundamental débil.** Un micrófono de PC puede atenuar mucho los 30 a 60 Hz. El detector tiene que reconocer la nota por el período que forman los armónicos. El spike 4 incluye señales con la fundamental atenuada o ausente.
- **La app se escucha a sí misma.** Con `echoCancellation` apagado, la voz, los sonidos y el metrónomo entran por el micrófono. La detección tiene que ignorar esos momentos o distinguirlos del bajo.
- **Ruido y sala.** La calibración mide el piso de ruido, y el umbral de ataque sale de ahí.
- **Mejoras de audio de Windows.** Pueden filtrar los graves aunque el navegador no procese la señal. La calibración tiene que avisar si faltan graves.
- **Latencia.** El spike 1 se hace por el aire, de parlante a micrófono. La ida y vuelta incluye unos 3 ms por metro.
- **Precisión.** Las grabaciones se etiquetan con el tipo de entrada y se informan por separado. Los umbrales no se relajan.

## Umbrales de los spikes

| Spike                    | Se da por bueno                                                                                                                             |
| ------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------- |
| 1. Latencia              | Ida y vuelta p95 ≤ 50 ms, variación ≤ 5 ms; ataque a nota confirmada p95 ≤ 160 ms                                                           |
| 2. WASM en AudioWorklet  | Cálculo p99 ≤ 0,8 ms por bloque, cero bloques perdidos en 10 min, menos de 0,1 cent de diferencia con el nativo                             |
| 3. SQLite en OPFS        | Insertar p95 ≤ 10 ms, abrir ≤ 500 ms, estadística p95 ≤ 100 ms con 100.000 eventos; ningún evento confirmado perdido en 50 cierres forzados |
| 4. Altura en graves      | Nota correcta ≥ 99,5 % y errores de octava ≤ 0,2 % en señales sintéticas de Bb0 a C5                                                        |
| 5. Micrófono falso en CI | 20 de 20 corridas iguales                                                                                                                   |

Celular de referencia: Poco X6 Pro (Android). Su latencia se registra sin ser requisito.

Si un spike no cumple, el cambio se propone con números en un ADR nuevo antes de aplicarlo.
