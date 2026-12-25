# ADR 0002: SQLite en OPFS con `opfs-sahpool` y WAL

- Estado: aceptado
- Fecha: 2026-12-21
- Spike 3 del [ADR 0001](0001-arquitectura.md). [Código](https://github.com/lautarofaccini/bassup/tree/71634a62f971fcf2195b6d24523b20cf5846cb8c/spikes).

## Medición

Chrome en Windows 10, Ryzen 5 3600, SQLite 3.55.0, 100.000 eventos, `synchronous=FULL`. Valores p95.

| Medida                                   | Umbral   | `sahpool` | `sahpool` + WAL | `opfs`    |
| ---------------------------------------- | -------- | --------- | --------------- | --------- |
| Guardar un evento                        | ≤ 10 ms  | 12,4 ms   | **2,8 ms**      | 133,8 ms  |
| Abrir la base                            | ≤ 500 ms | 153 ms    | **160 ms**      | 169 ms    |
| Estadística sobre el JSON de los eventos | ≤ 100 ms | 135 ms    | 126 ms          | 262 ms    |
| Estadística sobre la tabla derivada      | ≤ 100 ms | sin medir | **6,2 ms**      | sin medir |

Con `sahpool` + WAL, además:

- 50 cierres forzados del navegador en plena escritura: ningún evento confirmado perdido, ningún salto de secuencia, `integrity_check` correcto siempre.
- Reconstruir la tabla derivada desde 102.000 eventos tarda 0,56 s y da el mismo resultado.
- El guardado medido incluye actualizar la tabla derivada en la misma transacción.

## Decisión

- VFS `opfs-sahpool` con `locking_mode=exclusive`, `journal_mode=WAL` y `synchronous=FULL`.
- Las estadísticas se leen de tablas derivadas, actualizadas en la misma transacción que el evento. No se consulta el JSON en caliente.
- Una sola pestaña usa la base. Antes de abrirla se pide un Web Lock; si está tomado, la app muestra un aviso en vez del error de OPFS. El spike verificó que la segunda pestaña lo detecta y que la primera sigue intacta.

## Límites conocidos

- En una corrida previa con WAL, 1 de 10 aperturas tardó 2,0 s y la mediana fue 275 ms. No se repitió en la corrida siguiente (10 aperturas de 149 a 160 ms) y no se encontró la causa. La app tiene que mostrar que está cargando y no suponer que la apertura es inmediata.
- Matar el navegador no equivale a un corte de luz: eso no se probó.
- Falta medirlo en el celular de referencia.
