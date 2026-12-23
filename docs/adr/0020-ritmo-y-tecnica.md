# ADR 0020: Ritmo con silencios y técnica

- Estado: aceptado; falta probarlo con el bajo
- Fecha: 2026-12-23
- Amplía el [ADR 0016](0016-tempo-y-oido.md) y el [ADR 0018](0018-practica-diaria.md).

## Decisión

**Ritmo**

- Una figura es un dato: `x-xx` marca qué lugares suenan. Ocupa compases enteros de 4/4, con 1 a 4 notas por tiempo.
- La figura empieza en el primer tiempo. El retraso se calcula con las propias notas (ADR 0016), así que sin ese apoyo no se puede distinguir una síncopa de un pulso atrasado.
- La pantalla muestra todos los lugares, también los silencios, con la cuenta habitual: 1 y 2 y, o 1 e y a.
- Una nota que empieza durante un silencio cuenta como nota de más. Si la cuerda queda sonando, no se marca.

**Técnica**

- Dedos en orden y en otros órdenes, cruzando las cuerdas, y cambios de posición a lo largo de una cuerda. Van con metrónomo y suben de tempo como los demás.
- La app comprueba la nota y el momento, no qué dedo pisó. Eso queda para la cámara.
- Se tocan todas las cuerdas elegidas. Las notas que el bajista eligió saltear se tocan igual, porque sin ellas se corta el movimiento.
- Con una zona corta del mástil, la mano se acerca a la cejuela. Los cambios de posición piden al menos dos lugares; si no entran, el ejercicio no aparece.

**Camino**

- Ocho ejercicios nuevos, uno por etapa desde la segunda.
- Una etapa se completa también cuando están aprobados todos sus ejercicios sin metrónomo. **Rendir la etapa** no los pide, y con dos en la misma etapa no se podría completar rindiendo.

## Límites conocidos

- Los silencios dependen de que el detector no repita una nota que quedó sonando. Hay que medirlo con el bajo: [práctica diaria](../pruebas/practica-diaria.md), punto 7.
