# ADR 0023: Actualización del escritorio

- Estado: aceptado, cambiado en parte por el [ADR 0028](0028-actualizacion-en-un-clic.md)
- Fecha: 2026-12-23
- Cambia lo que dice el [ADR 0017](0017-sin-internet-y-versiones.md) sobre el instalador.

## Decisión

- **Un botón en el inicio**, igual que en la web. La app busca una versión nueva al abrir, y al tocar el botón la descarga, la instala y se vuelve a abrir. Nunca se actualiza sola. **Ajustes** muestra la versión instalada y si es la última.
- **`tauri-plugin-updater`**, llamado desde Rust. La página solo puede preguntar si hay una versión e instalarla.
- **Cada compilación de `main` es una versión**: `0.1.<número de la corrida de CI>`.
- **Se publica en Cloudflare Pages**, junto con la web: `bassup.pages.dev/desktop/latest.json` y el instalador. La última versión también queda en un enlace fijo, sin cuenta: <https://bassup.pages.dev/desktop/Bassup-setup.exe>.
- **Cada versión va firmada** con una clave del proyecto, y la app solo instala lo que tiene esa firma. La clave privada es un secreto del repo que solo usa `main`. No es la firma que evita la advertencia de Windows.

## Activación

La primera versión que se actualiza es la 0.1.64. Las anteriores no traen el botón: hay que instalar encima una vez.

El dueño del repo corre una vez `pnpm desktop:key`: crea la clave, la guarda como secreto y escribe la parte pública en la configuración. Sin eso no se publica el instalador ([ADR 0035](0035-publicar-mas-rapido.md)).

Probado con dos versiones de una copia aparte, firmadas con una clave descartable: el botón pasó de una a la otra y volvió a abrir la app, y un instalador alterado se rechazó.

Si se pierde la clave, las apps instaladas no pueden pasar a otra: hay que instalarlas de nuevo a mano.
