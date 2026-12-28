# Bassup

App para practicar bajo, y guitarra en beta, sin tocar la pantalla, en la web y en Windows. Tiene que ser usable y estándar para músicos de cualquier país, nuevos o expertos. Por ahora no se vende.

## Qué leer

- `docs/filosofia.md`: lo que decidió el dueño del producto. **Se lee antes de decidir qué construir o cómo tiene que sentirse.**
- `docs/adr/`: decisiones técnicas. Si dos se contradicen, vale la más nueva.
- `docs/hoja-de-ruta.md`: lo que falta.
- `SPEC.md`: la consigna original. Arriba dice qué cambió desde entonces.

**Mantener estas guías al día es parte de cada tarea.** Cuando el dueño decide algo, se agrega a la filosofía y se corrige o se saca lo que quedó viejo, acá y en los demás archivos.

## Comandos

| Comando                           | Qué hace                                                                 |
| --------------------------------- | ------------------------------------------------------------------------ |
| `pnpm install`                    | Dependencias y hooks de git                                              |
| `pnpm dev`                        | Servidor de desarrollo                                                   |
| `pnpm desktop`                    | App de escritorio en desarrollo                                          |
| `pnpm desktop:build`              | Instalador para Windows                                                  |
| `pnpm check`                      | Lint, tipos, tests, builds, tamaño y e2e                                 |
| `pnpm fix`                        | Corrige lint y formato (TS y Rust)                                       |
| `pnpm --filter @bassup/core test` | Tests de un solo paquete                                                 |
| `cargo test -p bassup-dsp`        | Tests del DSP                                                            |
| `pnpm accuracy`                   | Precisión del detector contra la línea de base (`--update` la reescribe) |
| `pnpm build:wasm`                 | Compila el DSP a WebAssembly                                             |
| `pnpm e2e`                        | Playwright (la primera vez: `pnpm e2e:install`)                          |
| `pnpm e2e:slow`                   | Playwright con poco procesador, como en CI. Antes, `pnpm build`          |

Al terminar cada tarea, un hook (`.claude/hooks/check.mjs`) corre lint, tipos y tests si hay cambios.

## Publicar

1. **Todo se prueba en local primero.** Si cambió la interfaz o un e2e, correr los e2e. Si una prueba es nueva o depende del tiempo, repetirla (`pnpm e2e:slow trials --repeat-each=3`). Si en Windows fallan pruebas que nadie tocó, correrlas en Linux: `pnpm build` y `wsl bash scripts/e2e-linux.sh`.
2. **Un PR junta todo lo pedido.** No se sube por partes. Con el CI en verde se mergea sin preguntar.
3. **`main` publica sola**, primero la web y después el escritorio. No repite las pruebas que el PR ya pasó con los mismos archivos ([ADR 0035](docs/adr/0035-publicar-mas-rapido.md)).

## Estructura

- `apps/web`: interfaz SolidJS.
- `apps/desktop`: la misma interfaz en Tauri, con audio nativo (ADR 0010).
- `crates/capture`: entrada de audio nativa (WASAPI).
- `crates/dsp`: detección en Rust, nativa y WASM.
- `crates/dsp-cli`: mide la precisión y analiza grabaciones.
- `fixtures`: grabaciones etiquetadas.
- `packages/audio`: micrófono, AudioWorklet y nivel mínimo.
- `packages/core`: lógica musical en TypeScript puro.
- `packages/content`: afinaciones, ejercicios y camino como JSON validado con Valibot.
- `packages/vision`: cámara, puntas de los dedos y ubicación del mástil (ADR 0024).
- `packages/scores`: lector de Guitar Pro, MusicXML y texto (ADR 0031).
- `packages/db`: progreso en SQLite, dentro de un Worker (ADR 0012).

## Reglas

**Producto**

- Instrumento, afinación, idioma, notación y plan son datos. Nunca van fijos en el código, tampoco los del caso piloto.
- Lo que se agrega se piensa para el bajo y para la guitarra ([ADR 0037](docs/adr/0037-guitarra.md)): textos, dibujos, dedos o púa, y lo que se oye. El progreso y los ajustes de tocar van por instrumento.
- Los textos van por i18n, en español e inglés. Dicen solo lo que hace falta para usar la app: sin eslóganes, sin explicar un arreglo y sin aclaraciones de más. Lo mismo en la documentación.
- Lo que dice el dueño sobre cómo se toca es un punto de partida: hay que pensar los demás escenarios.
- Cada pantalla pasa `accessibility.spec.ts`: teclado, lector de pantalla, contraste y desde 320 px. Una pantalla nueva se suma a esa prueba, a `fits.spec.ts` (en una computadora ninguna se desplaza) y a `speed.spec.ts` (se abre en el momento).
- Cada ajuste muestra su nombre y para qué sirve, sin tocarlo (`Switch`, `Way` y `hint` en `fields.tsx`).
- El micrófono abierto es una entrada de primera clase, no un modo degradado (ADR 0001). También el de un celular, que corta los graves ([ADR 0044](docs/adr/0044-notas-con-celular.md)).
- La app no marca un error si no está segura, y un error no suena. Sus sonidos van por encima de lo que se escucha del bajo.
- Un error nunca traba un ejercicio, y lo rápido se corrige al final ([ADR 0046](docs/adr/0046-errores-que-no-traban.md)).
- La pantalla espera a quien toca, dice cuántas notas van por golpe y explica cada error ([ADR 0048](docs/adr/0048-la-pantalla-acompana.md)).
- Nada se pide de memoria sin haberlo tocado antes ([ADR 0045](docs/adr/0045-aprender-de-a-poco.md)).
- Lo que falta probar con el bajo va al **Modo testeo** de la app ([ADR 0043](docs/adr/0043-modo-testeo-completo.md)). Un ejercicio nuevo entra solo; lo demás se agrega a `trials.json`, y se saca cuando está respondido. No frena el desarrollo; lo que muestren esas pruebas tiene prioridad.

**Código**

- La arquitectura de `SPEC.md` sección 2 no se cambia sin números medidos y un ADR.
- `packages/core` no usa DOM ni APIs del navegador.
- El rango de detección sale del instrumento configurado.
- La cuerda 0 es la más grave. Las notas se guardan escritas (`Eb1`), no solo como MIDI.
- El registro de eventos es de solo inserción. La única excepción es borrar un perfil.
- La precisión de detección no puede empeorar respecto de la línea de base. El sonido sintético no alcanza para darla por buena: hay que medir con grabaciones.
- `crates/dsp` no usa `wasm-bindgen`: expone una interfaz C mínima.
- En el hilo de audio no se reserva memoria ni se bloquea.

**Seguridad**

- El sonido y la imagen no salen del equipo. La página solo habla con su propio sitio: los encabezados están en `apps/web/public/_headers`, y el escritorio repite la CSP en `tauri.conf.json`.
- La ventana del escritorio tiene solo los permisos que usa (`capabilities/default.json`).
- Las acciones de GitHub van fijadas por su commit. Los secretos se pasan solo al paso que los usa.
- El repo es público: no subir datos personales, claves ni grabaciones que el dueño no haya aprobado.

## Convenciones

- Código e identificadores en inglés; documentación en español.
- Commits convencionales, con título de hasta 100 caracteres.
- Versiones exactas en `package.json`. SolidJS queda en 1.x (ADR 0001).
- Las decisiones que tiene que tomar el dueño se piden en el chat con «Necesita tu atención:».
