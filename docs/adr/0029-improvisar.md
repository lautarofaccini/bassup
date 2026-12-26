# ADR 0029: Improvisar y escribir la tablatura

- Estado: aceptado. El [ADR 0040](0040-escribir-lo-que-se-toco.md) cambia cómo se escribe la tablatura del bajo, y el [ADR 0041](0041-seguir-cada-nota.md) suma el video
- Fecha: 2026-12-24

## Decisión

- **La tablatura se escribe al terminar.** La app graba hasta 5 minutos en memoria, y después busca las notas, los golpes sin nota y las técnicas. Mientras se toca solo se ven el acorde, el pulso y la guía.
- **La cámara elige la cuerda y el traste** cuando los vio bien. Para lo demás se busca el camino en el que la mano se mueve menos (`placeNotes`).
- **Las notas se acomodan a semicorcheas.** El atraso del equipo es el que deja las notas más cerca de la grilla (`findDelay`).
- **Un golpe muteado es un ataque que no llegó a tener nota.** El detector ya lo descartaba; ahora lo informa (`bassup_hit_attack`). En la tablatura entra solo si suena al menos 0,4 veces lo que una nota normal, porque los dedos también rozan las cuerdas.
- **El acompañamiento se sintetiza** con las mismas cuerdas de las demostraciones. No hay archivos de audio que descargar ni licencias.
- **Las progresiones y las escalas son datos** (`backings.json`).
- **Solo se guarda lo elegido**, en IndexedDB y a 16 kHz: unos 2 MB por minuto. La tablatura sola casi no ocupa. No entra en el registro de eventos ni en su copia, que tiene que seguir siendo chica. Se borra con el perfil.
- **Se corrige nota por nota** y se exporta como texto y WAV.

## Comprobación

Una grabación real con video, de 24 posiciones pedidas, pasada por la app como micrófono y cámara. En 8 el equipo había borrado el sonido.

|                         | Con cámara | Sin cámara |
| ----------------------- | ---------- | ---------- |
| Cuerda y traste exactos | 16 de 16   | 9 de 16    |
| En otra cuerda          | 0          | 7          |
| Notas de más            | 4          | 4          |

La toma, de un minuto y medio, se escribió en 3,4 s. Las notas de más son roces y cambios de posición que sonaron.

## Límites

- Con parlantes, el micrófono también oye la guitarra. Con auriculares, no.
- Dos notas a la vez se escriben como una.
- El golpe muteado se probó con sonidos sintéticos. Falta medirlo con grabaciones: las pide **Cámara: técnicas**, en el modo testeo.
