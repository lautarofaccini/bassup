# ADR 0031: Cargar y practicar tablaturas

- Estado: aceptado
- Fecha: 2026-12-24

## Decisión

- **Una canción es un modelo propio** (`packages/core/src/song.ts`): compases con su tempo, y notas en negras desde el comienzo. De ahí salen la tablatura, el sonido y la evaluación. Los archivos y las improvisaciones se convierten a ese modelo.
- **Guitar Pro y MusicXML los lee [alphaTab](https://github.com/CoderLine/alphaTab) 1.9.0**, sin modificar, con licencia MPL-2.0. Se usa solo su lector: el dibujo es nuestro. Pesa 308 kB comprimido, así que se descarga la primera vez que se abre un archivo y después queda guardado.
- **El texto lo lee un lector propio** (`tab-text.ts`). Un texto no dice el ritmo: cada nota va a la semicorchea donde está dibujada, en compases de 4 tiempos y a 100 BPM si no dice otro tempo.
- **Las repeticiones se escriben desplegadas**, con sus casillas (`playOrder`): se practica en el orden en que suena.
- **Si la afinación es la misma, se respetan las posiciones escritas.** Si no, las notas se ubican de nuevo en el mástil configurado. La app dice cuántas no existen en ese bajo.
- **Se practica por secciones y en bucle.** Empieza con 4 compases al 70 %. Con tres vueltas limpias sube 5 %, y con tres falladas baja, igual que los ejercicios con metrónomo.
- **Se corrige al terminar cada vuelta**: nota equivocada, ausente, adelantada, atrasada, cortada antes de tiempo o que siguió sonando en un silencio. El atraso parejo del equipo se descuenta. Una vuelta es limpia con el 90 % de las notas bien.
- **Las tablaturas quedan en el dispositivo**, en IndexedDB, y se borran con el perfil. No se suben a ningún lado.

## Límites

- De un acorde alcanza con que suene una nota.
- El golpe muteado se muestra y no se evalúa.
- La técnica se muestra y no se evalúa.
- No se siguen los saltos escritos con palabras (D.C., D.S., Coda), los cambios de tempo dentro de un compás ni las notas de adorno.
- Una vuelta no suma a la racha ni a los objetivos del día.
- Los umbrales de tiempo y duración se probaron con sonidos sintéticos. Faltan [las pruebas con el bajo](../pruebas/modo-testeo.md).
