# ADR 0035: Publicar más rápido

- Estado: aceptado
- Fecha: 2026-12-24
- Cambia lo que dicen el [ADR 0017](0017-sin-internet-y-versiones.md) sobre versiones y el [ADR 0023](0023-actualizacion-del-escritorio.md) sobre la firma.

## Contexto

Medido en el PR 44, desde que se subió hasta que terminó de publicarse:

| Paso                         | PR         | `main`     |
| ---------------------------- | ---------- | ---------- |
| E2e sobre la compilación     | 7 min 36 s | 7 min 40 s |
| E2e sobre el sitio publicado | 8 min 34 s | 7 min 15 s |
| Instalador de Windows        | 3 min 46 s | 3 min 33 s |
| **Total**                    | **18 min** | **17 min** |

Las mismas 40 pruebas corrían cuatro veces, sobre los mismos archivos. La caché pasaba los 10 GB que da GitHub, así que se borraba sola.

## Decisión

- **`main` no repite lo que ya se probó.** `scripts/ci-plan.mjs` compara los archivos de `main` con los del PR. Si son iguales y el PR pasó, compila y publica. Ante cualquier duda, prueba todo.
- **Los e2e se reparten en seis máquinas.** Escuchan en tiempo real: más procesador no los acelera.
- **Sobre el sitio publicado corre solo `smoke.spec.ts`**, que comprueba lo que agrega el servidor.
- **La web no espera al escritorio.** Se publica con el instalador anterior, y después se suma el nuevo.
- **Cada cambio prueba lo suyo.** Sin cambios en Rust no se mide la precisión ni se compila el escritorio en el PR. Un cambio de documentación no publica nada.
- **El escritorio se compila sin optimizar todo como una sola unidad.** El detector y la captura de audio conservan la optimización máxima.

  | Opción               | Tiempo | Tamaño  |
  | -------------------- | ------ | ------- |
  | `lto = true` (antes) | 188 s  | 17,1 MB |
  | `lto = "thin"`       | 55 s   | 18,0 MB |
  | Sin `lto` (elegida)  | 36 s   | 17,4 MB |

- **Solo `main` guarda caché de Rust**, y las dependencias de JavaScript se descargan cada vez.
- **Se sacan** `release-please`, que nunca se activó, y los spikes de la Fase 0, que ya dieron su resultado en los ADR 0002 a 0004.

## Seguridad

- Las acciones de GitHub van fijadas por su commit: quien tome el control de una no puede cambiar lo que corre.
- El token de Cloudflare y la clave de firma llegan solo al paso que los usa. Un PR no firma instaladores.

## Consecuencias

- La clave de firma es obligatoria para publicar el escritorio.
- Si falla el escritorio, la web ya quedó publicada y el instalador anterior sigue disponible.
