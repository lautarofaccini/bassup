# Decisiones para revisar

Tomadas sin consultar entre los PR 15 y 19. El detalle está en los ADR.

**La más importante:** la regla del proyecto es no avanzar de fase sin probar la anterior con el bajo. Se adelantaron partes de las fases 2 y 3 (repaso, progreso, tempo y oído) sin esa prueba. Lo que falta probar está en [pruebas/manos-libres.md](pruebas/manos-libres.md).

## Progreso y perfiles

| Decisión                                                                                         | Alternativa                       | ADR  |
| ------------------------------------------------------------------------------------------------ | --------------------------------- | ---- |
| El repaso usa seis cajas: 1, 2, 4, 8, 16 y 32 días                                               | FSRS, más preciso y con más datos | 0012 |
| Un ejercicio está sabido con 85 % en los últimos 20 intentos, en 2 días distintos, y vale 7 días | Otros valores                     | 0012 |
| El progreso pasa de un equipo a otro con un archivo                                              | Cuenta y nube                     | 0013 |
| Borrar un perfil borra solo en ese equipo                                                        | Borrarlo en todos                 | 0013 |
| La afinación y el bajo son ajustes del perfil                                                    | Varios bajos por perfil           | 0013 |

## Afinador y práctica

| Decisión                                                          | Alternativa                 | ADR  |
| ----------------------------------------------------------------- | --------------------------- | ---- |
| El afinador pide una cuerda por vez y avanza solo                 | Mostrar la nota más cercana | 0014 |
| Una cuerda está afinada a ±5 cents                                | Más estricto o más flexible | 0014 |
| Avisa si una cuerda se corre más de 30 cents mientras se practica | No avisar                   | 0014 |
| Si faltó sonido durante una pregunta, el intento no cuenta        | Contarlo                    | 0014 |
| Sonidos de acierto y error activados                              | Apagados                    | 0015 |
| Voz desactivada                                                   | Activada                    | 0015 |
| Tres toques al aire: la cuerda grave pausa, la aguda saltea       | Otros gestos                | 0015 |

## Tempo y oído

| Decisión                                                                  | Alternativa                        | ADR        |
| ------------------------------------------------------------------------- | ---------------------------------- | ---------- |
| Suenan cuatro tiempos y durante la serie el pulso se ve                   | Clic siempre, solo con auriculares | 0016       |
| Se mide la regularidad, no el retraso total                               | Calibrar el retraso de cada equipo | 0016       |
| Tres series limpias suben 5 bpm; tres falladas bajan 5                    | Otros valores                      | 0016       |
| La devolución diferida existe solo en Tempo                               | Ofrecerla en todos los ejercicios  | 0007, 0016 |
| De oído, la app da la tónica y hay que tocar la segunda nota en su octava | Aceptar cualquier octava           | 0016       |

## Publicación

| Decisión                                                                       | Alternativa            | ADR  |
| ------------------------------------------------------------------------------ | ---------------------- | ---- |
| La versión nueva se aplica con un botón                                        | Actualizar sola        | 0017 |
| Changelog e instalador automáticos, apagados hasta activar un permiso del repo | Versiones a mano       | 0017 |
| Renovate semanal, falta instalar su app                                        | Actualizar a mano      | 0017 |
| El instalador no está firmado: Windows muestra una advertencia                 | Comprar un certificado | —    |

## Sin hacer

- La prueba de nivel que arma el plan inicial (SPEC, sección 3). La sugerencia **Para hoy** empieza por el primer ejercicio.
- La cámara, que queda para la Fase 4.
