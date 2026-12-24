# ADR 0030: Pasar de nota sin apagar la cuerda

- Estado: aceptado
- Fecha: 2026-12-24

## Contexto

En «Una nota por todo el mástil», quien toca pasa rápido a la posición siguiente. La app esperaba a que la cuerda se apagara antes de preguntar otra vez, descartaba esa nota y quedaba desincronizada. El detector sí la oía: en las grabaciones, 16 de 16 notas repetidas cada 0,4 s, y una nota larga contó una sola vez.

## Decisión

- **La pregunta siguiente llega con la nota aceptada**, sin esperar silencio.
- **Cuenta un ataque nuevo** desde 0,25 s después. En el primer segundo y medio tiene que sonar al menos 0,3 veces lo que la anterior, para que un roce al cambiar de posición no conteste.
- **Una nota aceptada se ve en todo el borde de la pantalla**, y la posición siguiente entra con un movimiento.
- **La cámara comprueba la cuerda.** La misma nota en otra cuerda no cuenta, y la app dice dónde la vio. Después de dos dudas en la misma pregunta le cree al sonido, para no trabar la práctica.
- **La cámara viene activada.** Si no hay cámara, no tiene permiso o no ve el mástil, se practica solo con el sonido. Se apaga en el inicio.

De oído y con las preguntas en voz alta se sigue esperando a que la cuerda se apague.

## Comprobación

- `practice.spec.ts`: una nota que suena 4 s no contesta la pregunta siguiente, y tres notas cada 0,6 s cuentan las tres.
- Con una grabación real con video: el Do del traste 8 de la 4ª cuerda se acepta cuando va ahí. Cuando va en la 3ª, la app avisa que lo vio en la 4ª.
