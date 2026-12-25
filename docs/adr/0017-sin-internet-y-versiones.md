# ADR 0017: Uso sin internet y versiones

- Estado: aceptado, cambiado en parte por el [ADR 0035](0035-publicar-mas-rapido.md): ya no se usa `release-please`
- Fecha: 2026-12-22

## Decisión

- **PWA con `vite-plugin-pwa`.** La primera visita guarda la app entera (1,7 MB); desde ahí abre sin internet y se puede instalar. En el escritorio no se usa.
- **La versión nueva no se aplica sola.** Recarga la página, y alguien podría estar tocando: la pantalla inicial muestra un botón para actualizar.
- **`release-please`** arma versión y changelog, y sube el instalador. Queda apagado detrás de la variable `RELEASES`, porque necesita un permiso del repo que solo cambia su dueño.
- **Renovate**, una vez por semana y con versiones publicadas hace al menos 7 días. SolidJS queda en 1.x.
- **Etiquetas de grabación.** La prueba con ampli también entrega el archivo que usa `pnpm accuracy`. No hay una pantalla aparte para grabar.
