# ADR 0024: Cámara

- Estado: en medición; probada con un bajo y una webcam, sobre video
- Fecha: 2026-12-23
- Cambiado por: [ADR 0039](0039-tocar-con-el-celular.md), en cómo la usan los ejercicios

## Decisión

- **MediaPipe Hand Landmarker**, como pide la consigna, en `packages/vision`. Da las puntas de los cuatro dedos de cada mano.
- **El sonido dice la nota y la cámara elige el lugar.** Entre las posiciones posibles de esa nota, gana la que tiene un dedo cerca. Sin ningún dedo cerca, es la cuerda al aire.
- **El mástil se ubica solo.** Los puntos dicen dónde está y qué traste es cada uno; los trastes y las cuerdas dan el lugar exacto. El par de puntos del traste 12 es la referencia principal. Se busca de nuevo varias veces por segundo, en un Worker, sin depender de la posición anterior.
- **El mástil es más angosto en la cejuela.** Esa diferencia se calcula aparte de la perspectiva. Sin eso, los trastes del medio se corren casi un lugar.
- **La mano se busca en un recorte del mástil, girado hasta quedar vertical.** El modelo pierde muchas manos acostadas, y así tampoco ve la mano que pulsa.
- **Si dos dedos están casi igual de cerca del lugar, la cámara no está segura.** Con esa duda no se corrige el dedo.
- **En una computadora lenta, la búsqueda descansa.** Si mirar un cuadro tarda más de 60 ms, espera otro tanto. Con el procesador frenado, la pantalla responde en menos de 0,6 segundos en lugar de 2,2 a 2,6.
- **Marcar a mano queda como alternativa**, para un mástil sin puntos o que no se encuentra: cuatro marcas sobre una foto, las cuerdas de los extremos en la cejuela y en el traste 12.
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

Con un video de 24 posiciones, bajo de 4 cuerdas y webcam de 1280 × 720:

| Mástil                               | Mano visible | Cuerda | Traste | Dedo  |
| ------------------------------------ | ------------ | ------ | ------ | ----- |
| Cuatro marcas fijas, imagen completa | 15/24        | 4/24   | 4/24   | 0/24  |
| Encontrado solo, imagen completa     | 15/24        | 15/24  | 15/24  | 12/24 |
| Encontrado solo, recorte girado      | 24/24        | 24/24  | 24/24  | 19/24 |

Con la app andando y ese video como cámara, al doble de velocidad: 24/24 en cuerda, 24/24 en traste y 19/24 en dedo (16 de 18 cuando la cámara está segura), a 18,6 cuadros por segundo. El mástil se busca en 0,16 segundos y apareció en 431 de 464 intentos.

En vivo, con el mismo bajo, otro día y otra luz, en dos corridas de 24 posiciones:

| Dónde      | Cuerda | Traste | Dedo  | Dedo, cuando está segura | Mástil encontrado |
| ---------- | ------ | ------ | ----- | ------------------------ | ----------------- |
| Web        | 24/24  | 24/24  | 22/24 | 18 de 20                 | 123 de 147        |
| Escritorio | 24/24  | 24/24  | 18/24 | 16 de 20                 | 48 de 97          |

Cada búsqueda del mástil tardó entre 343 y 490 ms en esa computadora. Cuando dijo no estar segura, acertó 6 de 8. El margen de duda no separa los aciertos de los errores: con estos números la cámara todavía no puede corregir el dedo.

El mástil se encontró en los 96 cuadros revisados, en 0,2 a 0,5 segundos cada uno. Son números optimistas: el método se ajustó con este mismo video, y la nota se da por conocida. Falta repetirlo con otro bajo.

En los errores de dedo, el elegido es vecino del correcto.

Las velocidades en Edge y sin placa se midieron con una foto fija de dos manos. En la primera prueba con una webcam, a simple vista, siguió bien los dedos separados y los perdió cuando estaban muy juntos.

### Qué se probó para mejorar el dedo

Sobre el mismo video, evaluando cada posición con pesos calculados sin ella:

| Señal agregada a las puntas              | Resultado                                                         |
| ---------------------------------------- | ----------------------------------------------------------------- |
| Nudillos, falanges, flexión, profundidad | De 19 a 20 o 21 de 24, sin mejora cuadro por cuadro               |
| Tres giros de la imagen                  | De 18 a 21 de 24 en cuadros sueltos; en vivo, 18, igual que antes |
| Descartar cuadros con la otra mano       | Sin cambio                                                        |

Con el segundo video se repitió la comparación: los pesos se calculan con un video y se prueban con el otro.

| Señal              | Del primero al segundo | Del segundo al primero |
| ------------------ | ---------------------- | ---------------------- |
| La de la app       | 18/24                  | 19/24                  |
| Puntas, reajustada | 17/24                  | 19/24                  |
| Con profundidad    | 18/24                  | 20/24                  |
| Con nudillos       | 16/24                  | 21/24                  |
| Con falanges       | 15/24                  | 19/24                  |
| Todas juntas       | 16/24                  | 18/24                  |

Tres posiciones fallan en los dos videos con todas las combinaciones, y las tres son con el dedo medio: tercera cuerda, traste 2; primera cuerda, traste 2; cuarta cuerda, traste 6.

Ninguna se incluye: la diferencia es de 1 a 3 posiciones, menos de lo que se puede distinguir con 24. En varios errores el modelo ubica mal el dedo entero, con sus nudillos, así que sumar puntos del mismo esqueleto no lo corrige. En otros, la mano estaba cortada por el borde o en movimiento.

### Seguir el mástil

Buscar el mástil desde cero en cada cuadro lo perdía cuando las manos tapaban los puntos, y a veces lo ubicaba en otro lado. Ahora la búsqueda completa es solo para el comienzo y para las dudas. En los demás cuadros se ajusta la última posición (`packages/vision/src/neck-track.ts`). Si deja de verse, la posición vale 1,5 segundos más.

Cuadros con el mástil encontrado, en dos videos nuevos del mismo bajo y en los dos de antes:

| Video      | Desde cero | Siguiéndolo |
| ---------- | ---------- | ----------- |
| Nuevo 1    | 245 de 407 | 406 de 407  |
| Nuevo 2    | 352 de 590 | 574 de 590  |
| Anterior 1 | —          | 102 de 109  |
| Anterior 2 | —          | 242 de 252  |

Desde cero, muchos de los encontrados estaban en un lugar equivocado. Cada cuadro tarda 21 a 24 ms en la mitad de los casos; una búsqueda completa, unos 490 ms. Se midió con los videos, fuera de la app.

## Por medir

- Una segunda cámara o un modelo entrenado con manos sobre un mástil para el dedo.
- Lo mismo con otro bajo y con celular.
- Mástiles claros con puntos oscuros, y los que tienen otras figuras: hoy hay que marcarlos.

El modelo es `hand_landmarker` float16 versión 1, de Google, con licencia Apache 2.0.
