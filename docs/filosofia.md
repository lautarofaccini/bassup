# Filosofía de Bassup

Lo que decidió el dueño del producto. Toda función nueva se mide contra esta página. Las decisiones técnicas están en los [ADR](adr); lo que falta, en la [hoja de ruta](hoja-de-ruta.md).

## Para qué existe

Aprender de verdad a tocar el bajo o la guitarra, de forma interactiva y dinámica, sin frustrar a quien está tocando.

Tiene que ser usable y estándar para cualquiera, en todo el mundo: quien recién empieza y quien ya es experto. La configuración del dueño es el caso piloto. Por ahora, sin venderlo.

## Principios

1. **Todos los días, con objetivos.** Un plan de aprendizaje al estilo de Duolingo: objetivos diarios que mejoran de a poco cada habilidad.
2. **Cualquier rato sirve, desde 5 minutos.** Menos no aporta casi nada. También vale el día en que se puede tocar por horas.
3. **Se adapta al bajista.** La dificultad, la ayuda y lo que se repasa salen de cómo toca.
4. **Ni aburrido ni repetitivo.** Las sesiones mezclan habilidades y no repiten el mismo ejercicio seguido.
5. **Los ejercicios se desbloquean de a poco.** Cada disciplina muestra qué sigue.
6. **Libertad.** Antes de empezar, la app muestra en qué se está más flojo y se elige qué practicar hoy. Con tiempo, lo que más falta queda fijo y el resto es a elección ([ADR 0047](adr/0047-elegir-que-practicar.md)). En el Camino, cualquier ejercicio, sin parar y sin candados.
7. **Se adapta a lo que puede oír o ver.** Sin cámara, o con un micrófono malo, se practica igual. Lo que la app no puede comprobar no hace avanzar el progreso.
8. **Enseña lo que dice enseñar.** Un ejercicio entra si sirve para aprender algo concreto y se puede saber si se aprendió.
9. **Sin tocar la pantalla mientras se toca.** Todo entra en la pantalla: nunca hay que desplazarla.
10. **Siempre se sabe qué está pasando.** Cuándo mirar, cuándo tocar y si lo que sonó estaba mal.
11. **De menos a más.** Quien nunca tocó empieza con muy poco. Cada cosa se ve y se toca, después se repite sin verla, y recién ahí se suma otra. **Nunca se muestran muchas posiciones juntas para pedirlas todas de memoria.** Lo que ya se sabe no se repite como un trámite.
12. **Predecible.** Responde al tacto, avisa antes de salir de algo y pregunta dónde guardar.
13. **Para todos.** Se usa con cualquier tamaño de pantalla, con teclado y con lector de pantalla.

## Los instrumentos

- El instrumento se elige como un idioma en Duolingo. Cada uno tiene su camino, sus ejercicios y su progreso.
- El bajo es el principal. La guitarra está en beta, con menos detalle.
- **Un instrumento no es un botón.** Cambia todo lo que lo nombra, lo dibuja o lo supone: textos, dibujos, afinaciones, dedos o púa, tablaturas, acompañamiento y lo que la app escucha.
- Lo que se decide para uno se piensa también para el otro.

## La interfaz

- La app es una sola, no una suma de funciones con botones. Todo acompaña un recorrido con progreso, y cada función tiene su lugar en él.
- El estilo es el de un afiche: rojo, negro y blanco, con letras y formas grandes. Otras aplicaciones, como Fretboard o Duolingo, sirven de referencia y no se copian.
- **Ninguna pantalla se desplaza para ver un poco más.** Todo entra en una ventana común. Solo se desplazan las listas largas, como el Camino o una tablatura.
- Es visual: un ícono conocido antes que un botón con texto, y ninguna palabra de más.
- **Los textos dicen solo lo que hace falta para usarla.** Nada de eslóganes, de repetir lo que ya se ve ni de explicar un arreglo.
- **Un ajuste se entiende sin tocarlo.** Muestra su nombre y, en una línea, para qué sirve. La gente no toca lo que no conoce: un ícono solo no alcanza.
- Cada ajuste está en un solo lugar, con los de su tipo y bajo un título.
- La primera vez se pregunta solo lo que la app no puede averiguar, en una pantalla. Desde ahí se elige empezar de cero o que la app encuentre el nivel.
- Cada concepto se explica la primera vez que aparece, y también a pedido con un botón de ayuda.
- Todo lo que se toca responde a la vista en el momento. Las pantallas también se abren en el momento, en la web y en el escritorio.
- La calibración se hace una sola vez. Se repite a pedido, o cuando cambia el micrófono o la cámara.
- La notación elegida se usa en toda la app, y también si las alteraciones se muestran como sostenidos o como bemoles.

## Mientras se toca

- Nada aparece empujando a lo demás. Cada cosa tiene su lugar reservado y se aprovecha toda la pantalla.
- Todo se puede pausar en cualquier momento, **solo a mano**. Ningún sonido pausa ni saca la pausa: se pausa para hablar. Si nadie toca, el ejercicio espera sin pausarse.
- Una nota bien tocada nunca traba un ejercicio, aunque la app la oiga en otra octava.
- **Ante la duda, la app no marca un error.** Que corrija algo que estaba bien es peor que dejar pasar una nota.
- **Un error no suena.** Se ve en la pantalla. El único sonido es el de acierto, suave y muy por encima de lo que toca el bajo.
- Lo que se puede hacer desde el bajo se tiene que ver.
- Quien toca pasa rápido de una nota a la siguiente. La app lo tiene que seguir, y mostrar con claridad qué aceptó y qué posición espera.
- La cuerda que se pide se destaca en el dibujo, y cada una tiene su grosor. Se tiene que ubicar de lejos y sin leer.
- El mástil se dibuja con sus puntos, como en el bajo. Los números de traste acompañan.
- Una nota equivocada se muestra en el momento, con la que iba. Una cuerda que sigue sonando no es una nota equivocada.
- **Un aviso dura lo que dura el error.** Cuando se corrige, se va, y la app vuelve a mostrar que se va bien.
- **En lo repetitivo, el cambio de nota se anuncia en grande y antes de que llegue.** Nadie tiene que enterarse porque lo corrigen.
- Los ejercicios con metrónomo toleran errores: el metrónomo se oye, y una nota corrida no arruina la vuelta.
- **Un error nunca traba un ejercicio.** Si quien toca siguió, la app lo sigue.
- **Lo que es de velocidad se toca entero y se corrige al final.** Lo que es de aprender una nota se corrige en el momento ([qué corrige cada ejercicio](adr/0046-errores-que-no-traban.md)).
- **Cada parte nueva de un ejercicio se anuncia**: nadie tiene que adivinar que pasó a otra cosa.
- **La pantalla va al ritmo de quien toca.** Una parte nueva espera a que se toque su primera nota. Mientras se toca solo se ve lo que hay que tocar ahora, y cuánto falta ([ADR 0048](adr/0048-la-pantalla-acompana.md)).
- **Siempre se sabe cuántas notas van por golpe**, antes de empezar y mientras se toca. El golpe se oye y se ve, también en las demostraciones: si no, una síncopa no se entiende.
- **Un error se explica**: qué se tocó, qué iba y para dónde queda, o si fue antes o tarde.
- **Todo se muestra antes de pedirlo**, también lo rápido.
- Ver una demostración y tocar son dos momentos distintos. La demostración se tiene que oír en cualquier parlante y muestra cuánto dura cada nota y dónde se apaga. Después, quien toca decide cuándo empezar, y el comienzo se anuncia con una cuenta y un cambio visible.
- El afinador sigue midiendo una cuerda aunque ya esté afinada.
- Un bajo un poco desafinado se entiende igual. La app avisa qué cuerda afinar.

## Qué enseña

- Un bajista tiene un nivel distinto en cada disciplina: velocidad, teoría, escalas y las demás. La app lo averigua haciéndolo tocar, sin mostrar la solución, y con eso propone ejercicios que sean un reto. No le pide que elija qué no sabe.
- Se puede elegir qué cuerdas y qué notas practicar.
- Los ejercicios de siempre son lo que hay que pulir.
- **Los BPM se escriben**, cualquier número. Los botones solo son un atajo.
- **La técnica no tiene que aburrir.** Quien tiene experiencia sube de tempo rápido; quien empieza, de a poco.
- Las escalas y los intervalos aparecen seguido en la práctica, no solo a pedido. Su explicación se ve y se oye en el mástil, no es un texto.
- La app tiene que entender cómo se toca, no solo qué nota: hammer-on, pull-off, bends, tapping, acordes, cuerdas que quedan sonando o se apagan, y cuánto dura cada nota. Puede ser al terminar, no en tiempo real.
- El golpe muteado, sin nota, también es tocar. El slap queda para más adelante.
- **Tablaturas:** se tiene que poder cargar una, practicarla entera o por secciones, y saber si se tocó bien. Practicarla cuenta para la racha y los objetivos.
- **Improvisar:** tempo configurable, metrónomo, acompañamiento opcional (acordes de guitarra, y un bajo cuando se toca la guitarra), al azar o elegido, y una guía opcional con la tónica y el dibujo de la escala. Al terminar, la app escribe la tablatura, que se puede corregir **con el teclado**, escribiendo el traste en un campo, sin un botón por traste. La cámara tiene que ayudar a escribirla, y la app dice cuánto vio. Se elige qué parte guardar, y lo demás no ocupa lugar. También se guarda el video, si se quiere.
- **Las escalas tienen profundidad.** Ir hasta la tónica y volver es solo el comienzo: siguen la posición completa, dos octavas, una sola cuerda, terceras, grupos de cuatro y modos.
- El catálogo de ejercicios del libro es una referencia. Su texto no se copia ni se publica.

## Los dedos

- Los de la mano izquierda se nombran con números: 1 es el índice y 4 el meñique. La app enseña con cuál va cada nota.
- La mano derecha también se enseña: dedos 1 y 2, índice y mayor, rasguido y lo que siga.
- La digitación de la mano derecha se decide mirando toda la secuencia, no con una regla por nota. Una negra entre corcheas o un ligado corto no cambian el dedo, para no perder el orden. Bajar de cuerda con el mismo dedo es cómodo, pero también lo da vuelta. El mismo pasaje no se toca siempre igual, y depende de cada uno: la app aprende de lo que se corrige.
- En las tablaturas se deduce y se puede corregir. En los ejercicios generales tiene que estar bien, porque enseña. En las notas al azar no hace falta.
- En la guitarra, la mano derecha usa púa, hacia abajo o hacia arriba. También se puede elegir tocar con los dedos.
- Lo que dice el dueño sobre cómo se toca es un punto de partida. Hay que pensar los demás escenarios, no aplicarlo al pie de la letra.

## Equipos

- Tiene que funcionar con micrófono y ampli, que es lo que tiene quien no compró una interfaz. El micrófono y la cámara del dueño son el caso malo de prueba. El celular de referencia es el Poco X6 Pro.
- El navegador alcanza para los ejercicios básicos. Los que necesitan respuesta rápida son para la app de escritorio.
- En una computadora donde se puede instalar, la web recomienda la app de escritorio con un botón. Se puede cerrar, y la descarga queda en **Mi equipo**.
- La app de escritorio se actualiza desde adentro, como Discord: avisa que hay una versión y con uno o dos clics queda. Sin navegador y sin desinstalar.
- En **Mi equipo** se elige qué micrófono y qué cámara usar.
- **Cámara:** ubica el mástil sola, por sus puntos, trastes y cuerdas, y sabe en todo momento dónde está cada cosa. Tiene que servir para enseñar los dedos, no solo la cuerda y el traste. Los ejercicios la usan si está disponible; en «Una nota por todo el mástil» es imprescindible. Lo que ve cuenta: si la mano no se movió, la nota de otra cuerda no se acepta. Su imagen aparece solo mientras no encuentra el mástil, y se puede esconder y apagar.
- **Celular acostado:** es la posición normal, porque así la cámara ve el mástil. La pantalla tiene que leerse de lejos sin que todo sea gigante ni quede apretado.
- **Una mano apoyada no aprieta.** La cámara distingue el dedo que aprieta una cuerda del que la apaga. Si no está segura, vale lo que se pidió.
- Las técnicas se reconocen con el sonido y con la cámara juntos: el sonido da las notas y la cámara, qué dedo o qué mano se movió, y hacia dónde. Cuando un dedo tapa a otro, el sonido dice qué traste es.

## Pruebas con el bajo

- Lo que haya que medir se pide en el **Modo testeo** de la app, y solo ahí. Recorre todos los ejercicios en lento y en rápido, enteros o por secciones, guarda cámara y sonido, y muestra los resultados. Lo que ya está respondido se saca. El reporte se comparte en pocos pasos y dice en qué equipo se hizo. **Cada prueba se puede descargar sola**, sin volver a bajar las anteriores.
- Antes de cada prueba, la app muestra y hace sonar un ejemplo. Cada parte se puede repetir sin hacer las otras.
- Son pasajeras: la que ya contestó su pregunta se saca. Sus grabaciones ocupan lo menos posible.
- Las grabaciones y los proyectos parecidos de otros sirven para mejorar el reconocimiento, respetando sus licencias.
- Las que faltan se acumulan en [pruebas](pruebas). No frenan el desarrollo, y lo que muestren tiene prioridad.

## Forma de trabajo

- Las decisiones que tiene que tomar el dueño se piden en el chat con «Necesita tu atención:».
- La arquitectura elegida es la que mejor logra el objetivo, no la más fácil. Se cambia con números y un ADR.
- Todo lo pedido entra en el próximo paquete, no se sube por partes.
- Se itera todo lo posible en local antes de pasar al CI, sin saltarse el CI. Los PR se mergean con el CI en verde, sin preguntar.
- **Publicar tiene que ser rápido**, sin trabajo repetido ni en vano ([ADR 0035](adr/0035-publicar-mas-rapido.md)).
- Las guías para los agentes se releen y se corrigen con cada decisión.
