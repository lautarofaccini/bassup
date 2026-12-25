# ADR 0032: Un solo recorrido, con estilo de afiche

- Estado: aceptado
- Fecha: 2026-12-24

## Decisión

- **Cuatro lugares, siempre a la vista**: Hoy (objetivos y práctica del día), Camino (disciplinas y ejercicios), Tocar (improvisar y tablaturas) y Mi equipo (bajo, micrófono, cámara y ajustes). Reemplazan al menú de botones, al modo libre, a los ajustes y a la pantalla de progreso. «Lo que sé» está en Camino; el perfil y el testeo, en Mi equipo.
- **Una sola pantalla de ejercicio** (`Exercise.tsx`): la nota pedida, la cuerda, los dedos y el mástil, siempre en el mismo sitio. La usan los ejercicios de notas, los de metrónomo, los que van sin micrófono y las tablaturas.
- **El estado se ve de lejos por color y forma**: rojo pide, blanco con marco y tilde está bien, y negro muestra lo que sonó y lo que iba. Nunca es solo color.
- **La cuerda pedida** se pinta de rojo, con su número grande. Todas se dibujan con su grosor.
- **Rojo, negro y blanco**, con Archivo Black y Archivo servidas desde la app. No hay modo oscuro: el afiche es uno solo.
- **Íconos en lugar de palabras** para lo que se repite. Cada uno conserva su nombre para lectores de pantalla y al pasar el mouse.
- **La calibración se hace una vez por micrófono**, y se repite desde Mi equipo. Si la app no oye nada, la vuelve a pedir.
- **Alteraciones a elección**: sostenidos, bemoles o las dos, en toda la app.

## Límites

- De una serie larga se ven dos renglones: el que suena y el que sigue. Con el celular acostado, uno ([ADR 0039](0039-tocar-con-el-celular.md)).
- Las pantallas del testeo conservan botones con texto: son pasajeras.
