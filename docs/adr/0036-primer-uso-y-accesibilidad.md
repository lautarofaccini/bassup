# ADR 0036: Primer uso y accesibilidad

- Estado: aceptado
- Fecha: 2026-12-24

## Contexto

La app abría suponiendo un bajo de 4 cuerdas en E para diestros. Cambiar el idioma o la mano estaba en **Más opciones**. Con un bajo de 5 cuerdas u otra afinación, todo salía mal desde el principio.

## Decisión

- **Una pantalla la primera vez**: idioma, cuerdas, afinación, mano y nombres de las notas. Todo tiene un valor elegido: se puede seguir sin tocar nada.
- **Dos comienzos**: de cero, o encontrar el nivel tocando ([ADR 0027](0027-nivel-por-disciplina.md)).
- **Dice para qué usa el micrófono y la cámara**, antes de que el sistema pida permiso.
- **En inglés las notas se muestran por su letra**; en español, con su nombre al lado.
- Quien ya usaba la app no la ve.
- **Cada pantalla se controla sola** con [axe](https://github.com/dequelabs/axe-core) y en cuatro tamaños, de 320 px a una computadora: contraste, nombres para el lector de pantalla, nada fuera de la pantalla y nada más chico que 24 px.
- **El modo testeo pasa a Más opciones.** Sirve para desarrollar la app, no para practicar.
- **Licencias** muestra las de las librerías. Varias lo piden para poder distribuir la app.

## Límites

El control automático no reemplaza a una persona que use lector de pantalla.
