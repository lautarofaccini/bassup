# ADR 0015: Sonidos, voz y control desde el bajo

- Estado: aceptado; falta probarlo con parlantes y micrófono. La pausa con el bajo se sacó en el [ADR 0039](0039-tocar-con-el-celular.md), y los sonidos cambiaron en el [ADR 0044](0044-notas-con-celular.md)
- Fecha: 2026-12-22

## Medición

El micrófono abierto también oye los sonidos de la app. Se mezclaron con bajo sintetizado en 54 combinaciones de micrófono, forma de tocar, volumen y momento (`crates/dsp-cli/tests/cues.rs`):

| Caso                                       | Combinaciones sin errores |
| ------------------------------------------ | ------------------------- |
| Sin ninguna protección                     | 4 de 54                   |
| Ignorando lo que empieza durante el sonido | 54 de 54                  |

## Decisión

- **Sonidos** de 140 ms por encima de 1 kHz, fuera del rango del bajo. Lo que empieza mientras suenan, y hasta 220 ms después, se ignora. Vienen activados.
- **Dentro de una escala** no suena nada al acertar: cada sonido taparía la nota siguiente. Suena al terminar la serie o al equivocarse.
- **Voz** del sistema, preferentemente una local para no mandar nada afuera. Está en el mismo rango que el bajo, así que no se escucha mientras habla. Lee la consigna al empezar cada serie. Viene desactivada hasta probarla con el micrófono abierto.
- **Control desde el bajo:** tres toques seguidos, a menos de 0,45 s, de la cuerda más aguda al aire, saltean. Ningún ejercicio pide tres veces la misma nota. Un error en esa nota espera un segundo antes de contar, por si era una orden.

## Qué hay que probar con el bajo

- Los sonidos con parlantes y volumen normal: que no aparezcan notas que no tocaste.
- La voz con parlantes: que no conteste sola la pregunta.
- Los tres toques: que salgan fácil y nunca por accidente.
