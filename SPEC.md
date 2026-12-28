# Bass Trainer manos libres: investigación, arquitectura y prompt para Claude Code

> **Es la consigna original, del 2026-12-21.** Se conserva como se aprobó. Donde no coincide con la [filosofía](docs/filosofia.md) o con un [ADR](docs/adr), valen ellos:
>
> | Dice                                           | Ahora                                                                                                |
> | ---------------------------------------------- | ---------------------------------------------------------------------------------------------------- |
> | Se entra con interfaz de audio                 | El caso piloto es un micrófono frente al ampli ([0001](docs/adr/0001-arquitectura.md))               |
> | Tauri es una opción futura                     | Hay app de escritorio para Windows con audio nativo ([0010](docs/adr/0010-app-de-escritorio.md))     |
> | No se avanza de fase sin probar la anterior    | Se sigue desarrollando, y las pruebas se acumulan en `docs/pruebas`                                  |
> | Prueba de nivel corta que arma el plan inicial | Un nivel por disciplina, y se puede empezar de cero ([0027](docs/adr/0027-nivel-por-disciplina.md))  |
> | Sonidos de acierto y error                     | Solo de acierto ([0044](docs/adr/0044-notas-con-celular.md))                                         |
> | Solo bajo                                      | También guitarra, en beta ([0037](docs/adr/0037-guitarra.md))                                        |
> | Un PR por funcionalidad                        | Un PR con todo lo pedido                                                                             |
> | Todo corre en cada PR, y el deploy después     | `main` no repite lo que el PR ya probó ([0035](docs/adr/0035-publicar-mas-rapido.md))                |
> | Versionado y changelog automáticos             | Cada publicación es una versión, sin changelog aparte ([0035](docs/adr/0035-publicar-mas-rapido.md)) |

## 1. Qué encontré

**Ya existen apps que escuchan el instrumento.** Fret Pro, Fret Recall, FredsBoard, FretGrid, Fretboard Master Pro y Guitar Blast detectan la nota por micrófono o interfaz. Fret Pro dice las notas en voz alta y Fret Recall acepta pedal Bluetooth. Ninguna tiene un plan de práctica atado a un método propio (grados, intervalos, afinaciones raras, temas propios) que corra solo y siga la habilidad en el tiempo.

**Detectar la nota es un problema resuelto.** El método McLeod (MPM) y YIN funcionan bien en graves. En afinación C la cuerda más grave es C1 = 32,7 Hz, así que la ventana de análisis tiene que ser larga: 4096 muestras a 48 kHz, unos 85 ms. Alcanza para un trainer.

**Detectar la cuerda solo con audio no es confiable.** El mismo A2 sale en la quinta de la E o en la A al aire. Se puede distinguir por timbre e inharmonicidad, pero el mejor caso que encontré (Fretiq, 2026, en guitarra) acierta un 88% tocando libre, con una sola guitarra y sonido limpio, y con distorsión fallaba con mucha seguridad.

**La cámara resuelve la cuerda mejor que el timbre.** Hay trabajos que detectan cuerda y traste del bajo con cámara, usando los puntos de la mano y líneas de Hough en OpenCV. El truco: la cámara no necesita ver las cuerdas, solo en qué traste está la mano. Con la nota del audio y el traste aproximado, la cuerda sale por cuenta, porque las posiciones posibles de una misma nota están separadas por 5 trastes (7 en drop). Si la cámara erra por un traste, igual acierta. MediaPipe Hand Landmarker corre en el navegador con aceleración por GPU, pero su tracking tiembla y hay que suavizarlo.

**En vivo y después de tocar son problemas distintos.** Los videos de redes con overlays muy precisos suelen ser posproducción: se analizan después de grabar, mirando cuadros futuros y con la tab cargada de antemano. En la app eso se traduce en un modo revisión.

**Detalles técnicos que ahorran horas:**

- En `getUserMedia` hay que apagar `echoCancellation`, `noiseSuppression` y `autoGainControl`, que están pensados para voz. En Safari usar `false` a secas: con `{exact:false}` tira error.
- En Chrome para Android hubo casos en que, al elegir una interfaz USB, quedaba el micrófono interno. Por eso la experiencia principal es la PC.
- Para usar micrófono y cámara hace falta HTTPS.
- Chrome acepta un WAV como micrófono falso y un video como cámara falsa. Eso permite tests automáticos de punta a punta con grabaciones reales del bajo, sin bajo.
- SQLite tiene build oficial para el navegador, con persistencia en OPFS. OPFS solo funciona dentro de un Worker, y la librería necesita los encabezados COOP/COEP.

## 2. Arquitectura propuesta

### Principios

0. **Producto general, no a medida:** sirve para cualquier bajista, de cualquier nivel y con cualquier equipo. Mis requisitos son el caso piloto: la primera configuración que tiene que funcionar perfecto, no un límite. Instrumento, afinación, idioma, notación y plan se configuran; nada queda fijo en el código.
1. **Experiencia principal en la PC:** interfaz de audio, webcam fija y pantalla grande. El celular es un modo secundario, sobre todo solo audio.
2. **Cero preparación:** abrir la app, conectar el bajo, prender la cámara y tocar. Recuerda los dispositivos, verifica sola el nivel de entrada y propone la sesión. Durante la sesión no pide nada en pantalla.
3. **Local primero:** todo funciona sin cuenta, sin internet y sin servidor. La nube se suma cuando haga falta, sin rehacer nada.
4. **El motor no depende de la interfaz:** la detección y la lógica musical se prueban solas, con grabaciones reales y en CI.
5. **Medido, no supuesto:** la precisión de detección es una métrica que corre en cada cambio y no puede empeorar.

### Por qué app web y no nativa ni Electron

| Opción                    | A favor                                                                                               | En contra                                                          | Veredicto                                                         |
| ------------------------- | ----------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------ | ----------------------------------------------------------------- |
| App web (PWA)             | Un solo código para PC y celular, sin instalar, deploy estático gratis, cámara y audio por estándares | Algo más de latencia de audio que lo nativo; depende del navegador | **Base elegida**                                                  |
| Tauri 2 (web empaquetada) | Instalable, liviano, permite audio nativo en Rust si hiciera falta                                    | Más complejidad de build y distribución                            | Opción futura: el mismo front y el mismo motor Rust se reutilizan |
| Electron                  | Maduro                                                                                                | Pesado, no suma nada que la web no dé                              | Descartado                                                        |
| Nativo (Swift/Kotlin/C++) | Latencia mínima                                                                                       | Dos o tres códigos distintos                                       | Descartado                                                        |

La latencia del navegador en la PC alcanza para un trainer: la ventana de análisis de 85 ms ya es mayor que la latencia del sistema. Si en la medición de la Fase 0 no alcanza, se empaqueta con Tauri sin reescribir.

### Piezas

| Pieza                           | Elección                                                                                                                                | Por qué                                                                                                                                              | Alternativa evaluada                                                                                 |
| ------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------- |
| Motor de audio (DSP)            | Crate en **Rust** compilado a **WebAssembly**, corriendo dentro de un **AudioWorklet**                                                  | Rápido y predecible en tiempo real, sin pausas del recolector de basura; el mismo código corre nativo para tests, para el modo revisión y para Tauri | TypeScript con Pitchy: sirve para un prototipo, pero no se reutiliza fuera del navegador             |
| Herramienta de análisis offline | El mismo crate como CLI                                                                                                                 | Mide la precisión sobre el set de grabaciones en CI y analiza sesiones grabadas                                                                      | —                                                                                                    |
| Visión                          | MediaPipe Tasks Vision (Hand Landmarker, GPU) + OpenCV.js solo si hace falta para el mástil                                             | Probado, corre en el navegador                                                                                                                       | Modelo propio (YOLO): solo si MediaPipe no rinde                                                     |
| Lógica musical y de ejercicios  | Paquete **TypeScript puro** sin DOM: notas, afinaciones, intervalos, escalas, ejercicios, repetición espaciada                          | Fácil de probar con tests de propiedades                                                                                                             | —                                                                                                    |
| Interfaz                        | **SolidJS** + Vite, SPA sin servidor; mástil y overlays en **Canvas/WebGL**; CSS propio con variables                                   | Reactividad fina y bundle chico; lo que se mueve a 60 fps va por canvas, no por el framework                                                         | Svelte 5 (equivalente, elegir uno y no mezclar); React/Next.js descartado: SSR y peso que no aportan |
| Base de datos                   | **SQLite oficial en WASM con OPFS**, en un Worker; consultas tipadas con Kysely; migraciones SQL versionadas                            | Relacional de verdad, consultas complejas para estadísticas, el mismo SQL sirve en un servidor                                                       | IndexedDB (pobre para consultas), DuckDB-Wasm (analítico, no transaccional)                          |
| Modelo de datos                 | **Registro de eventos inmutable** (cada intento, sesión y calibración) + tablas derivadas de habilidad                                  | Sincronizar varios dispositivos después es simple: se suman eventos, no hay conflictos                                                               | Estado mutable: complica la sincronización                                                           |
| Modelo de instrumento           | Genérico: cantidad de cuerdas, afinación de cada una, trastes, diestro o zurdo                                                          | Bajo de 4, 5 o 6 cuerdas desde el día 1; guitarra más adelante sin reescribir                                                                        | Bajo de 4 fijo: descartado                                                                           |
| Contenido                       | Ejercicios, módulos, escalas y afinaciones como datos declarativos (JSON validado con esquema), no como código                          | Se suman planes y niveles sin tocar el motor                                                                                                         | —                                                                                                    |
| Idioma y notación               | i18n desde el inicio (español e inglés); notación americana, latina o ambas                                                             | Producto para cualquiera                                                                                                                             | —                                                                                                    |
| Nube                            | Cuentas opcionales, sincronización de eventos y backup con API chica + Postgres; se diseña desde la Fase 0 aunque se implemente después | Varios usuarios y dispositivos sin rehacer los datos                                                                                                 | Supabase/PowerSync: evaluarlos en ese momento                                                        |
| Hosting                         | Estático en Cloudflare Pages (u otro que permita encabezados COOP/COEP)                                                                 | Gratis, HTTPS, previews por PR                                                                                                                       | —                                                                                                    |

### Hilos de ejecución

- **AudioWorklet:** captura y DSP en WASM. Publica eventos de nota (inicio, altura, claridad, energía) por un buffer compartido.
- **Worker de datos:** SQLite y el registro de eventos.
- **Hilo principal:** interfaz, motor de ejercicios, voz y visión (MediaPipe con GPU, sincronizado a los cuadros de video).
- **Fusión:** combina eventos de nota con la posición de la mano por marca de tiempo.

### Monorepo

```
apps/web            interfaz SolidJS (PWA)
crates/dsp          detección en Rust (lib + wasm + CLI)
packages/core       teoría musical, afinaciones, ejercicios, repetición espaciada
packages/audio      puente AudioWorklet <-> WASM, selección de dispositivos
packages/vision     MediaPipe, calibración del mástil, fusión
packages/db         SQLite WASM, migraciones, eventos, consultas
fixtures/           WAV y videos etiquetados de mi bajo
docs/adr/           decisiones de arquitectura
```

### Calidad, CI/CD y trabajo con IA

- pnpm workspaces + Cargo workspace. TypeScript estricto. Biome para lint y formato. `cargo clippy` y `cargo fmt`.
- Tests: `cargo test` del DSP con WAV reales; Vitest + fast-check para la lógica musical; Playwright de punta a punta con micrófono y cámara falsos alimentados con las grabaciones.
- Reporte de precisión: el CLI recorre `fixtures/` y saca acierto de nota, de octava y latencia. CI falla si empeora.
- GitHub Actions en cada PR: lint, tipos, tests de Rust y TS, build WASM, e2e, reporte de precisión, presupuesto de tamaño del bundle y deploy de preview. Al mergear a main: deploy a producción.
- Commits convencionales, versionado y changelog automáticos, Renovate para dependencias.
- `CLAUDE.md` con comandos, reglas y estructura; decisiones importantes como ADR en `docs/adr`; hooks de Claude Code que corren lint y tests antes de cerrar una tarea.

## 3. Prompt para Claude Code

Guardá este archivo como `SPEC.md` en la carpeta del proyecto y arrancá Claude Code con el mensaje de la sección 4. Lo que sigue es la consigna completa.

---

Quiero construir una app para practicar bajo eléctrico **sin tocar la pantalla mientras se toca**. Escucha el bajo por interfaz de audio o micrófono, mira el mástil con la webcam, da consignas por voz, verifica lo que se toca, sigue la habilidad del usuario en el tiempo y avanza sola.

**Es un producto general, para cualquier bajista.** Mis requisitos, que siguen abajo, son el caso piloto: la primera configuración que tiene que andar perfecto. No los codifiques fijos. Todo lo que sea instrumento, afinación, nivel, idioma, notación o plan tiene que ser configurable y venir de datos.

### Producto general

- Bajo de 4, 5 y 6 cuerdas desde el inicio, con cualquier afinación (biblioteca de afinaciones comunes más personalizadas) y diestros o zurdos. El modelo de instrumento tiene que permitir sumar guitarra más adelante.
- El rango de detección sale del instrumento configurado: un bajo de 5 cuerdas baja hasta B0 (30,9 Hz).
- Primer uso: elegir instrumento y afinación, conectar audio y cámara, y una prueba de nivel corta tocando, que arma el plan inicial. Sin formularios largos.
- Ejercicios, módulos, escalas, afinaciones y planes como contenido declarativo (JSON con esquema validado), para sumar contenido sin tocar el motor.
- Idioma español e inglés desde el inicio; notación americana, latina o ambas.
- Varios perfiles en el mismo dispositivo. Cuentas opcionales y sincronización más adelante, con el modelo de datos pensado para eso desde ya.

### Caso piloto: mi configuración

- Bajo de 4 cuerdas (P-Bass), cabezal Ashdown con caja 1x15. Entro con interfaz de audio USB a la PC. Webcam en la PC.
- Afinaciones que uso (de grave a agudo), que tienen que estar en la biblioteca:
  - E: E1 A1 D2 G2
  - Drop D: D1 A1 D2 G2
  - Eb: Eb1 Ab1 Db2 Gb2
  - Eb drop: Db1 Ab1 Db2 Gb2
  - C: C1 F1 Bb1 Eb2
  - C drop: Bb0 F1 Bb1 Eb2 (C con la cuerda grave en A#0)
  - Personalizada.
- Nivel: no sé las notas del mástil, sé una escala de caja. Quiero aprender notas, intervalos, grados desde una tónica, escalas y tocar a tempo y limpio.
- Español, con cifrado americano y la equivalencia latina al lado (C/Do).

### Requisitos de producto

- **La experiencia principal es la PC.** En el celular tiene que funcionar, sobre todo en modo solo audio.
- **Cero preparación:** abrir, conectar el bajo, prender la cámara y tocar. Recordar dispositivos y ajustes. Verificar el nivel de entrada y la afinación solo al empezar, sin pedirme nada si está bien. Proponer la sesión del día según mi progreso, con la opción de elegir otra práctica con un clic.
- **Durante la sesión, nada de tocar la pantalla:** voz, sonidos de acierto y error, y control con el bajo (pausar, repetir, saltar con gestos tocados).
- **Seguimiento de habilidad:** cada intento queda registrado y el progreso se ve por módulo y por ítem, por perfil.
- Liviana y rápida.

### Arquitectura

Respetá la arquitectura de la sección 2 de este archivo. Es la base acordada: no la cambies por costumbre ni metas frameworks de moda. Si en un spike medís que algo no funciona (latencia, WASM en el AudioWorklet, SQLite en OPFS, MediaPipe), proponé el cambio con números y dejalo en un ADR antes de aplicarlo.

### Motor de detección

- Rango de C1 (32,7 Hz) a unos 400 Hz. Ventana de 4096 a 48 kHz con salto más chico para bajar la latencia.
- Detección de ataque por energía: una nota por ataque, no un flujo continuo.
- Nota confirmada solo con claridad alta y altura estable N cuadros. Parámetros configurables.
- Corrección de errores de octava y de armónicos.
- Pantalla de calibración: afinador en vivo con nota, Hz, cents, claridad y nivel de entrada.
- Modo grabación de fixtures: tocar y guardar WAV (y video si hay cámara) etiquetados con cuerda, traste y afinación.

### Cuerda y cámara

- Sin cámara, el ejercicio impone la cuerda y se valida nota y octava contra el rango de esa cuerda. "Nota bien, octava mal" es distinto de un error.
- Con cámara: MediaPipe para la mano que pisa, con suavizado; calibración del mástil (detección de cejuela y trastes, o dos marcadores en cejuela y traste 12); fusión nota + traste aproximado → cuerda. Si no hay dedo cerca, cuerda al aire. Si la cámara no está segura, volver a solo audio.
- Con la cuerda resuelta, sumar ejercicios con cuerda libre y validación de digitación.

### Ejercicios, por módulos

1. **Mapa del mástil:** "Cuerda A: C". Variantes por notas naturales, todas, zona de trastes y todas las posiciones de una nota.
2. **Afinaciones:** los mismos ejercicios con otra afinación activa, anunciada al empezar.
3. **Intervalos:** "Tocá A. Ahora su tercera menor", arriba o abajo.
4. **Grados desde una tónica:** "Tónica E. Grado 5 en la cuerda D."
5. **Escalas:** tocar la escala pedida subiendo y bajando, validando el orden.
6. **Tempo y limpieza:** metrónomo y una secuencia en negras o corcheas. Mide nota correcta y desvío del pulso. Si sale limpio tres veces seguidas, sube los bpm.
7. **Oído:** la app toca una nota o intervalo y lo repito en el bajo.

### Modo revisión

- Grabar audio y video de un ejercicio o de un tema y analizarlo al terminar con el CLI/WASM del DSP, sin apuro de tiempo real.
- Marcar notas embarradas, adelantadas o atrasadas. Si cargo la tab, comparar contra ella.
- Reproducción con overlay: nota grande con Hz, línea desde la nota hasta el lugar del mástil, cuerda y traste, y la tab corriendo abajo con la nota actual marcada.

### Progreso

- Repetición espaciada por ítem (FSRS o Leitner): lo que fallo vuelve antes.
- Por ítem: aciertos, tiempo de respuesta y bpm máximo limpio.
- Exportar un resumen corto en texto, para compartir con un profesor o pegar en un chat.

### Fases (no avances sin que pruebe la anterior con el bajo)

- **Fase 0, cimientos:** monorepo, CLAUDE.md, ADR de la arquitectura, CI/CD con deploy de preview, crate DSP con tests, SQLite en Worker con migraciones y modelo de eventos con perfiles, modelo genérico de instrumento y afinaciones, i18n, selector de entrada, afinador/calibración, modo grabación de fixtures, reporte de precisión. Spike de medición: latencia de punta a punta en la PC y en el celular. Objetivo: detectar bien todos los trastes de las 4 cuerdas del caso piloto en E y en C.
- **Fase 1:** primer uso (instrumento, afinación, dispositivos), sesión manos libres con Mapa del mástil, voz, pausa por silencio, gestos con el bajo y registro de intentos. Formato de contenido declarativo.
- **Fase 2:** Intervalos, Grados, Escalas, Afinaciones y repetición espaciada. Prueba de nivel inicial y pantalla de progreso.
- **Fase 3:** Tempo y limpieza, Oído y exportar resumen.
- **Fase 4:** cámara en vivo y fusión para resolver la cuerda, medida con fixtures de video antes de usarla en ejercicios.
- **Fase 5:** modo revisión con overlay y comparación contra tab.
- **Fase 6:** cuentas opcionales, sincronización y backup en la nube.
- **Más adelante:** empaquetado con Tauri si hace falta, guitarra y otros estilos.
- Probá cada fase con fixtures de bajos de 5 cuerdas y otras afinaciones cuando los haya, no solo con los míos.

### Cómo trabajar

- Antes de escribir código, armá el plan de la Fase 0 y pedime solo lo que no puedas deducir: modelo de interfaz y la afinación "C drop".
- Commits chicos, PR por funcionalidad, CI en verde antes de mergear.
- Si algo del audio o la cámara no se puede verificar sin mi bajo, dejame instrucciones precisas de qué probar y qué datos devolverte.

---

## 4. Cómo arrancar

1. Instalar Node.js LTS, pnpm, Rust (rustup) y Git. Crear un repo vacío en GitHub.
2. Crear la carpeta, clonar el repo y copiar este archivo como `SPEC.md`.
3. Abrir Claude Code en la carpeta y escribir: "Leé SPEC.md. Seguí la sección 3 con la arquitectura de la sección 2. Armá el plan de la Fase 0 y preguntame solo lo que no puedas deducir."

## Fuentes

- Fret Pro: https://apps.apple.com/us/app/fretboard-pro/id1519679458
- Fret Recall: https://apps.apple.com/app/id6819912638
- Pitchy (MPM en JS): https://github.com/ianprime0509/pitchy
- Fretiq, clasificación de cuerdas en el navegador: https://arxiv.org/pdf/2607.18303
- Detección de cuerda y traste del bajo con cámara (UIST 2025): https://ixlab.cau.ac.kr/papers/bassguitar-uist25poster.pdf
- MediaPipe Hand Landmarker para web: https://ai.google.dev/edge/mediapipe/solutions/vision/hand_landmarker/web_js
- SQLite WASM con OPFS: https://developer.chrome.com/blog/sqlite-wasm-in-the-browser-backed-by-the-origin-private-file-system
- Persistencia de SQLite WASM: https://sqlite.org/wasm/doc/tip/persistence.md
- Micrófono y cámara falsos en tests: https://testingbot.com/resources/articles/fake-webcam-microphone-chrome
- Constraints de audio en Safari: https://groups.google.com/g/discuss-webrtc/c/PDZYMzAI-_Y
- Interfaz USB en Chrome Android: https://www.github.com/webrtc/samples/issues/1498
