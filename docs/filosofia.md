# Filosofía de Bassup

Lo que decidió el dueño del producto. Toda función nueva se mide contra esta página. Las decisiones técnicas están en los [ADR](adr); lo que falta, en la [hoja de ruta](hoja-de-ruta.md).

## Para qué existe

Aprender de verdad a tocar el bajo, de forma interactiva y dinámica, sin frustrar a quien lo tiene en la mano.

## Principios

1. **Todos los días, con objetivos.** Un plan de aprendizaje al estilo de Duolingo: objetivos diarios que mejoran de a poco cada habilidad.
2. **Cualquier rato sirve.** Vale el día en que hay un minuto y el día en que se puede tocar por horas.
3. **Se adapta al bajista.** La dificultad, la ayuda y lo que se repasa salen de cómo toca.
4. **Ni aburrido ni repetitivo.** Las sesiones mezclan habilidades y no repiten el mismo ejercicio seguido.
5. **Los ejercicios se desbloquean de a poco.** Cada disciplina muestra qué sigue.
6. **Libertad.** En el Camino, cualquier ejercicio, sin parar y sin candados.
7. **Se adapta a lo que puede oír o ver.** Sin cámara, o con un micrófono malo, se practica igual. Lo que la app no puede comprobar no hace avanzar el progreso.
8. **Enseña lo que dice enseñar.** Un ejercicio entra si sirve para aprender algo concreto y se puede saber si se aprendió.
9. **Sin tocar la pantalla mientras se toca.** Todo entra en la pantalla: nunca hay que desplazarla.
10. **Siempre se sabe qué está pasando.** Cuándo mirar, cuándo tocar y si lo que sonó estaba mal.
11. **De menos a más.** Quien nunca tocó empieza con muy poco. Primero se muestra y después se pide de memoria. Lo que ya se sabe no se repite como un trámite.
12. **Predecible.** Responde al tacto, avisa antes de salir de algo y pregunta dónde guardar.

## Decisiones de producto

- Es para cualquier bajista. La configuración del dueño es el caso piloto.
- Por ahora, solo bajo. La guitarra queda para más adelante.
- El navegador alcanza para los ejercicios básicos. Los que necesitan respuesta rápida son para la app de escritorio.
- Tiene que funcionar con micrófono y ampli, que es lo que tiene quien no compró una interfaz.
- La cámara y el micrófono tienen que servir como están pensados, también con equipos malos. El micrófono y la cámara actuales del dueño son el caso malo de prueba.
- El celular de referencia es el Poco X6 Pro. Después se suman otros.
- La cámara empieza cuando termine lo que está en curso (2026-12-23). Lo primero es ver qué dedo pisa en los ejercicios de técnica.
- La cámara ubica el mástil sola, por sus puntos, trastes y cuerdas, y sabe en todo momento dónde está cada cosa.
- Para saber qué dedo toca hay que probar también con nudillos y falanges. Cuando un dedo tapa a otro, el sonido dice qué traste es.
- Se quieren probar las dos formas de corregir: en el momento y al terminar ([ADR 0007](adr/0007-modos-de-devolucion.md)).
- Se puede elegir qué cuerdas y qué notas practicar.
- La app tiene que entender cómo se toca, no solo qué nota: hammer-on, pull-off, bends, tapping, acordes, cuerdas que quedan sonando o se apagan, y cuánto dura cada nota. Puede ser al terminar, no en tiempo real.
- Las técnicas se reconocen con el sonido y con la cámara juntos: el sonido da las notas y la cámara, qué dedo o qué mano se movió, y hacia dónde.
- Compartir una prueba tiene que llevar pocos pasos, también desde el celular.
- Las grabaciones y los proyectos parecidos de otros sirven para mejorar el reconocimiento, respetando sus licencias.
- Se tiene que poder cargar una tablatura, practicarla entera o por secciones, y saber si se tocó bien.
- La app de escritorio se actualiza desde adentro, como Discord: avisa que hay una versión y con uno o dos clics queda. Sin navegador y sin desinstalar.
- Cada concepto se explica la primera vez que aparece, y también a pedido con un botón de ayuda.
- Mientras se toca, nada aparece empujando a lo demás. Cada cosa tiene su lugar reservado y se aprovecha toda la pantalla.
- Todo se puede pausar en cualquier momento.
- Antes de cada prueba, la app muestra y hace sonar un ejemplo de lo que hay que tocar.
- El momento de empezar a tocar se anuncia con una cuenta y un cambio visible.
- Una nota equivocada se muestra en el momento, con la que iba.
- Cada parte de una prueba se puede repetir sin hacer las otras.
- El mástil se dibuja con sus puntos, como en el bajo. Los números de traste acompañan.
- Los textos de la app dicen solo lo que hace falta para usarla.
- Un bajista tiene un nivel distinto en cada disciplina: velocidad, teoría, escalas y las demás. La app lo averigua haciéndolo tocar, sin mostrar la solución, y con eso propone ejercicios que sean un reto. No le pide que elija qué no sabe.
- Ver una demostración y tocar son dos momentos distintos. La demostración va sin apuro, se tiene que oír en cualquier parlante y muestra cuánto dura cada nota y dónde se apaga. Después, quien toca decide cuándo empezar.
- Los ejercicios de siempre son lo que hay que pulir. Las pruebas son pasajeras: la que ya contestó su pregunta se saca.
- Las grabaciones de las pruebas ocupan lo menos posible.
- El golpe muteado, sin nota, también es tocar: agrega ritmo y la app lo tiene que entender. El slap queda para más adelante.
- Los ejercicios comunes usan la cámara si está disponible. En «Una nota por todo el mástil» es imprescindible.
- Quien toca pasa rápido de una nota a la siguiente. La app lo tiene que seguir, y mostrar con claridad qué aceptó y qué posición espera.
- Un modo para improvisar: tempo configurable, metrónomo, acompañamiento de acordes de guitarra opcional, al azar o elegido, y una guía opcional con la tónica y el dibujo de la escala. Al terminar, la app escribe la tablatura, que se puede corregir. Se elige qué parte guardar, y lo demás no ocupa lugar.
- La app es una sola, no una suma de funciones con botones. Todo acompaña un recorrido con progreso, y cada función tiene su lugar en él (2026-12-24).
- El estilo es el de un afiche: rojo, negro y blanco, con letras y formas grandes. Otras aplicaciones, como Fretboard o Duolingo, sirven de referencia y no se copian.
- La calibración se hace una sola vez. Se repite a pedido, o cuando cambia el micrófono o la cámara.
- Cada ajuste está en un solo lugar, con los de su tipo.
- La app es visual: un ícono conocido antes que un botón con texto, y ninguna palabra de más.
- Todo lo que se toca responde a la vista en el momento.
- La cuerda que se pide se destaca en el dibujo, y cada una tiene su grosor. Se tiene que ubicar de lejos y sin leer. Vale para cualquier estilo.
- La notación elegida se usa en toda la app, y también si las alteraciones se muestran como sostenidos o como bemoles.
- Los dedos de la mano izquierda se nombran con números: 1 es el índice y 4 el meñique. La app enseña con cuál va cada nota.
- La mano derecha también se enseña: dedos 1 y 2, índice y mayor, rasguido y lo que siga.
- La digitación de la mano derecha se decide mirando toda la secuencia, no con una regla por nota. Una negra entre corcheas o un ligado corto no cambian el dedo, para no perder el orden. Bajar de cuerda con el mismo dedo es cómodo, pero también lo da vuelta. El mismo pasaje no se toca siempre igual, y depende de cada uno: la app aprende de lo que se corrige. En las tablaturas se deduce y se puede corregir. En los ejercicios generales tiene que estar bien, porque enseña. En las notas al azar no hace falta.
- Los ejercicios con metrónomo toleran errores: el metrónomo se oye, y una nota corrida no arruina la vuelta.
- Una cuerda que sigue sonando no es una nota equivocada.
- La cámara tiene que servir para enseñar los dedos, no solo la cuerda y el traste.
- Lo que dice el dueño sobre cómo se toca es un punto de partida. Hay que pensar los demás escenarios, no aplicarlo al pie de la letra.
- El afinador sigue midiendo una cuerda aunque ya esté afinada.
- Lo que se puede hacer desde el bajo se tiene que ver mientras se toca.
- El catálogo de ejercicios del libro es una referencia. Su texto no se copia ni se publica.

## Forma de trabajo

- Lo que haya que medir con el bajo se pide en el **Modo testeo** de la app: se toca un botón, se toca el bajo y se copia un reporte que ya dice en qué equipo se hizo.
- Las decisiones que tiene que tomar el dueño se piden en el chat con «Necesita tu atención:».
- La arquitectura elegida es la que mejor logra el objetivo, no la más fácil. Se cambia con números y un ADR.
- Los PR se mergean con el CI en verde, sin preguntar.
- Se itera todo lo posible en local antes de pasar al CI, sin saltarse el CI.
- El 2026-12-22 se decidió seguir desarrollando aunque falten las pruebas con el bajo. Las pruebas pendientes se acumulan en [pruebas](pruebas) y lo que muestren tiene prioridad.
