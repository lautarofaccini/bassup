# ADR 0037: Guitarra, en beta

- Estado: aceptado
- Fecha: 2026-12-25
- Cambia: [ADR 0013](0013-perfiles-y-equipos.md), que suponía un solo bajo por perfil
- Cambiado por: [ADR 0038](0038-guitarras-de-verdad.md), en cómo se oyen las cuerdas y los rasguidos

## Contexto

La app era solo para bajo. El dueño pidió elegir el instrumento como en Duolingo se elige el idioma, con la guitarra en beta: su progreso, sus ejercicios y todo lo demás adaptado.

El detector sigue una cuerda por vez. La guitarra necesita además oír acordes rasgueados, y una cuerda mientras las otras del acorde siguen sonando.

## Decisión

- **El instrumento se elige como un curso**: con dibujos en la primera pantalla, y después con un botón siempre a la vista. La primera vez con un instrumento se elige su afinación.
- **Un perfil, dos recorridos.** Cada evento de nivel o de práctica dice su instrumento; los viejos son de bajo. La racha es de la persona: se comparte. Afinación, trastes, cuerdas elegidas, digitación, improvisación y calibración se recuerdan por instrumento. También las tablaturas.
- **Camino propio**: once disciplinas, con acordes, cambios y rasguido, y riffs. Lo que sirve igual para los dos se comparte.
- **La mano derecha usa púa**, hacia abajo o hacia arriba según el lugar en el compás. Se puede elegir dedos.
- **Acordes por comparación**, en TypeScript y sobre el sonido ya tocado: se mide cuánto hay de cada una de las doce notas y se compara con cada acorde. Un rasguido se ubica por las frecuencias altas que trae la púa.
- **Una cuerda con las demás sonando** se reconoce por lo que creció entre antes y después de la púa.
- El audio se guarda en un anillo de 45 s, o de 180 s en las tablaturas. No sale del equipo.
- **Improvisar** agrega un bajo al acompañamiento cuando se toca la guitarra.

## Números

Con guitarra sintetizada. Con guitarras de verdad daba mucho menos: los números que valen están en el [ADR 0038](0038-guitarras-de-verdad.md).

| Prueba                                                  | Resultado |
| ------------------------------------------------------- | --------- |
| Acorde correcto, sonido limpio                          | 170 / 176 |
| Acorde correcto, con el recorte de graves de un celular | 167 / 176 |
| Acorde correcto, 200 ms de sonido                       | 169 / 176 |
| Otro acorde aceptado como el pedido                     | ≈ 3 %     |
| Una cuerda sola aceptada como acorde                    | 0 / 37    |
| Cuerda de un acorde que suena, con el detector          | 90 / 126  |
| Cuerda de un acorde que suena, comparando               | 126 / 126 |

Casi todos los acordes confundidos son variantes de la misma tónica: con séptima o sin tercera.

## Límites

- No comprueba si la púa fue hacia abajo o hacia arriba.
- La cámara ubica la mano con medidas de bajo, y no se usa en los acordes.
- Sin el sonido guardado, alcanza con una nota del acorde.
- La tablatura de una improvisación escribe notas sueltas, no acordes.
