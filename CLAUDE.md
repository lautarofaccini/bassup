# Bassup

App web para practicar bajo sin tocar la pantalla. La consigna completa está en `SPEC.md`; las decisiones, en `docs/adr/`. Si se contradicen, vale el ADR más nuevo.

Antes de decidir qué construir o cómo tiene que sentirse, leer `docs/filosofia.md`: es lo que quiere el dueño del producto. Cada decisión suya se agrega ahí. Lo que falta está en `docs/hoja-de-ruta.md`.

## Comandos

| Comando                           | Qué hace                                                                 |
| --------------------------------- | ------------------------------------------------------------------------ |
| `pnpm install`                    | Dependencias y hooks de git                                              |
| `pnpm dev`                        | Servidor de desarrollo                                                   |
| `pnpm desktop`                    | App de escritorio en desarrollo                                          |
| `pnpm desktop:build`              | Instalador para Windows                                                  |
| `pnpm check`                      | Todo lo que corre CI: lint, tipos, tests, builds, tamaño y e2e           |
| `pnpm fix`                        | Corrige lint y formato (TS y Rust)                                       |
| `pnpm --filter @bassup/core test` | Tests de un solo paquete                                                 |
| `cargo test -p bassup-dsp`        | Tests del DSP                                                            |
| `pnpm accuracy`                   | Precisión del detector contra la línea de base (`--update` la reescribe) |
| `pnpm build:wasm`                 | Compila el DSP a WebAssembly                                             |
| `pnpm e2e`                        | Playwright (la primera vez: `pnpm e2e:install`)                          |
| `pnpm e2e:slow`                   | Playwright con poco procesador, como en CI. Antes, `pnpm build`          |

Al terminar cada tarea, un hook (`.claude/hooks/check.mjs`) corre lint, tipos y tests si hay cambios. Antes de subir cambios en la interfaz o en los e2e, correr `pnpm e2e:slow`; si una prueba es nueva o depende del tiempo, repetirla (`pnpm e2e:slow trials --repeat-each=3`). Si en Windows fallan pruebas que nadie tocó, correrlas en Linux: `wsl bash scripts/e2e-linux.sh`. Cada PR publica una preview en Cloudflare Pages; `main` publica producción.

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
- `docs/adr`: decisiones de arquitectura.

## Reglas

- La arquitectura de `SPEC.md` sección 2 no se cambia sin números medidos y un ADR.
- Lo que falta probar con el bajo se acumula en `docs/pruebas/`. No frena el desarrollo; lo que muestren esas pruebas tiene prioridad.
- Instrumento, afinación, idioma, notación y plan son datos. Nunca van fijos en el código, tampoco los del caso piloto.
- `packages/core` no usa DOM ni APIs del navegador.
- El rango de detección sale del instrumento configurado.
- El micrófono abierto es una entrada de primera clase, no un modo degradado (ADR 0001).
- La cuerda 0 es la más grave. Las notas se guardan escritas (`Eb1`), no solo como MIDI.
- El registro de eventos es de solo inserción. La única excepción es borrar un perfil.
- La precisión de detección no puede empeorar respecto de la línea de base.
- `crates/dsp` no usa `wasm-bindgen`: expone una interfaz C mínima.
- En el hilo de audio no se reserva memoria ni se bloquea.
- Nada de textos visibles fijos en componentes: van por i18n.

## Convenciones

- Código e identificadores en inglés; documentación en español.
- Commits convencionales, chicos. Un PR por funcionalidad, con CI en verde antes de mergear.
- Versiones exactas en `package.json`. SolidJS queda en 1.x (ADR 0001).
- El repo es público: no subir datos personales, claves ni grabaciones que el usuario no haya aprobado.
- Si algo no se puede verificar sin el bajo, dejar escrito qué probar y qué datos devolver.
