# ADR 0010: App de escritorio con audio nativo

- Estado: aceptado
- Fecha: 2026-12-22
- Pedido del usuario. Reemplaza la sección "Por qué no Tauri todavía" del [ADR 0004](0004-latencia.md).

## Decisión

Dos versiones con la misma interfaz, los mismos ejercicios y el mismo detector:

- **Navegador:** ejercicios básicos, PC y celular, sin instalar.
- **Escritorio (Tauri 2):** todo lo anterior y los ejercicios que piden respuesta rápida. Por ahora, solo Windows.

En el escritorio el audio no pasa por el navegador. `crates/capture` lee el dispositivo con WASAPI en modo compartido, con el período más corto que ofrece el driver y sin los efectos de voz de Windows. El detector corre en ese mismo hilo, con prioridad de audio.

## Medición

PC piloto, micrófono Realtek, Windows 10. En nativo, la demora se calcula con la hora de captura que Windows le pone a cada paquete.

| Tramo                             | Navegador       | Escritorio    |
| --------------------------------- | --------------- | ------------- |
| Micrófono hasta el detector       | 78 ms, estimada | 10 ms, medida |
| Confirmar la nota (p95, ADR 0009) | 97 ms           | 97 ms         |
| **Total**                         | **≈ 175 ms**    | **≈ 107 ms**  |

- La medida nativa no incluye lo que tarde la placa antes de poner la hora.
- El aviso llega a la interfaz con hasta 9 ms más de variación (p95).
- El driver Realtek solo ofrece bloques de 10 ms. Una interfaz de audio puede ofrecer menos.

## Alternativas

- **Modo exclusivo:** el driver declara 3 ms en vez de 10, pero deja mudos a los demás programas, como una pista de YouTube. Queda para medirlo si hace falta.
- **ASIO:** necesita una interfaz de audio, que el usuario todavía no tiene.
- **`cpal`:** sirve para varios sistemas, pero su versión estable no permite elegir el período corto ni evitar los efectos de Windows.

## Consecuencias

- Lo que más demora ahora es la detección. Para bajar de ahí hay que confirmar antes, y eso hoy confunde notas (ADR 0009).
- La app de escritorio es un workspace de Cargo aparte, para que el resto se siga probando en Linux.
- El instalador no está firmado: si se baja de internet, Windows muestra un aviso.

## Falta

- Probarla con el bajo.
- Decidir qué ejercicios son solo de escritorio, cuando exista el primero que dependa del pulso.
