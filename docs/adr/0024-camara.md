# ADR 0024: Cámara

- Estado: en medición; falta probarla con el bajo
- Fecha: 2026-12-23

## Decisión

- **MediaPipe Hand Landmarker**, como pide la consigna, en `packages/vision`. Da las puntas de los cuatro dedos de cada mano.
- **El sonido dice la nota y la cámara elige el lugar.** Entre las posiciones posibles de esa nota, gana la que tiene un dedo cerca. Sin ningún dedo cerca, es la cuerda al aire.
- **El mástil se ubica con cuatro marcas** sobre una foto: las cuerdas de los extremos en la cejuela y en el traste 12. Con eso se calcula la perspectiva. La foto se saca al tocar una cuerda, o a los 5 segundos con un botón.
- **Primero se mide.** La prueba "Cámara: cuerda, traste y dedo" del modo testeo pide 24 notas con dedo fijo. Cada una tiene 6 segundos: si no se oye, se mide igual, suponiendo la nota pedida. Ningún ejercicio usa la cámara hasta tener esos números.
- **Versión 0.10.35, sin subir a 1.x.** Desde la 1.0 el paquete manda métricas de uso a Google y no se puede apagar.
- **La app solo se conecta con su propio sitio.** Lo impone una política de seguridad (`Content-Security-Policy`) en la web y en el escritorio, y una prueba lo comprueba. El video no sale del equipo.
- **Se descarga la primera vez que se usa** (unos 11 MB) y queda guardada. No está en la descarga inicial. En el escritorio viene en el instalador.

## Medido

| Qué                                            | Resultado                                  |
| ---------------------------------------------- | ------------------------------------------ |
| Velocidad en Edge con una RTX 3050, 1280 × 720 | 27,7 cuadros por segundo, 18 ms por cuadro |
| Velocidad en Chrome con una webcam integrada   | 21,7 cuadros por segundo, 34 ms por cuadro |
| Velocidad sin placa de video                   | 1,6 a 1,8 cuadros por segundo              |
| Geometría, con dedos simulados, trastes 1 a 12 | Todas bien, en 4 y 5 cuerdas               |

Las velocidades en Edge y sin placa se midieron con una foto fija de dos manos. En la primera prueba con una webcam, a simple vista, siguió bien los dedos separados y los perdió cuando estaban muy juntos.

## Por medir

- Cuerda, traste y dedo con un bajo real, con webcam y con celular.
- Cuánto se corre el mástil respecto de las marcas al tocar. Si se corre mucho, hay que seguirlo en cada cuadro.

El modelo es `hand_landmarker` float16 versión 1, de Google, con licencia Apache 2.0.
