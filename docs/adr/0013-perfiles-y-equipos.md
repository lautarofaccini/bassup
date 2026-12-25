# ADR 0013: Perfiles y progreso entre equipos

- Estado: aceptado
- Fecha: 2026-12-22

## Decisión

- **Un archivo lleva el progreso de un equipo a otro.** Tiene los eventos del perfil activo. Al sumarlo se agregan los que faltan, así que se puede repetir y hacer en los dos sentidos sin duplicar nada.
- **El mismo bajista en varios equipos.** Cada equipo crea su propio perfil. Al sumar un archivo se registra `profile.linked`, y desde ahí los dos identificadores cuentan como uno. Gana el más viejo: todos los equipos llegan al mismo resultado sin comunicarse.
- **Los ajustes viajan con el perfil** (`profile.updated`), salvo la entrada de sonido. Un equipo sin práctica toma los del archivo; uno con práctica conserva los suyos.
- **Borrar un perfil** borra sus eventos y deja solo la marca `profile.deleted`. La base rechaza cualquier otro borrado. Se puede recuperar desde un archivo guardado antes.
- **Los niveles del mástil** salen de la repetición espaciada: "Falla" es caja 0, "En camino" 1 y 2, "Sabida" desde la 3 (4 días sin fallar).

## Diferencia con el modelo aprobado

Instrumento y afinación no son entidades con eventos propios: van dentro de los ajustes del perfil. Alcanzaba con un solo bajo por perfil; desde el [ADR 0037](0037-guitarra.md) los ajustes se recuerdan por instrumento. Cada sesión copia el instrumento y la afinación que usó, así que separarlos después no pierde datos.

## Qué queda para después

- Sincronización automática (Fase 6). Usa los mismos eventos.
