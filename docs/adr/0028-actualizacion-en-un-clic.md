# ADR 0028: Actualización del escritorio en un clic

- Estado: aceptado
- Fecha: 2026-12-24
- Cambia lo que dice el [ADR 0023](0023-actualizacion-del-escritorio.md) sobre cuándo se busca, se descarga y se instala una versión. La publicación y la firma siguen igual.

## Decisión

- **Todo pasa dentro de la app.** Nunca hace falta el navegador ni desinstalar.
- **La versión nueva se descarga sola.** La app la busca al abrir, cada 30 minutos y cuando vuelve la conexión.
- **Un clic la instala.** Cuando está lista, el inicio y **Ajustes** muestran **Actualizar y reiniciar**. La app se cierra, se instala sin ventanas y se vuelve a abrir.
- **Al cerrar la app también se instala**, sin volver a abrirla. Nunca se reinicia sola, porque alguien puede estar tocando.
- **Ajustes** tiene **Buscar actualizaciones**, y si falla muestra el motivo.
- **El instalador abierto a mano reemplaza la versión que haya**, sin preguntas, y abre la app (`apps/desktop/src-tauri/nsis/hooks.nsh`).

## Comprobación

`scripts/desktop-update-test.mjs` pasa de una versión a otra con el botón, al cerrar y con el instalador. Con una copia de otro nombre, en Windows 10:

| Forma      | Tiempo |
| ---------- | ------ |
| Botón      | 4,0 s  |
| Al cerrar  | 2,6 s  |
| Instalador | 3,1 s  |

Cada publicación de `main` repite la prueba en un Windows limpio, desde la versión publicada anterior.
