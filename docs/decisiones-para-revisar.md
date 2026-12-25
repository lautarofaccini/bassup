# Decisiones para revisar

Tomadas sin consultar desde el PR 15. El detalle está en los ADR.

## Práctica diaria

| Decisión                                                           | Alternativa                         | ADR  |
| ------------------------------------------------------------------ | ----------------------------------- | ---- |
| Tres objetivos por día, elegidos por la app                        | Que el bajista los elija            | 0018 |
| Sin micrófono suma a la racha y a los objetivos, y no abre etapas  | Que no sume nada                    | 0018 |
| Un ejercicio se aprueba con 8 de 10, o 3 series limpias de 5       | Otros valores                       | 0018 |
| Una etapa se completa aunque falte un ejercicio                    | Exigir todos                        | 0018 |
| Un minuto alcanza para mantener la racha, y faltar un día la corta | Un mínimo mayor, o días de descanso | 0018 |
| Sin puntos, vidas ni ranking                                       | Sumar puntos o logros               | 0018 |
| El modo libre también cuenta para aprobar                          | Que sea aparte                      | 0018 |

## Progreso y perfiles

| Decisión                                            | Alternativa                       | ADR  |
| --------------------------------------------------- | --------------------------------- | ---- |
| El repaso usa seis cajas: 1, 2, 4, 8, 16 y 32 días  | FSRS, más preciso y con más datos | 0012 |
| El progreso pasa de un equipo a otro con un archivo | Cuenta y nube                     | 0013 |
| Borrar un perfil borra solo en ese equipo           | Borrarlo en todos                 | 0013 |
| La afinación y el bajo son ajustes del perfil       | Varios bajos por perfil           | 0013 |

## Afinador y práctica

| Decisión                                                          | Alternativa                 | ADR  |
| ----------------------------------------------------------------- | --------------------------- | ---- |
| El afinador pide una cuerda por vez y avanza solo                 | Mostrar la nota más cercana | 0014 |
| Una cuerda está afinada a ±5 cents                                | Más estricto o más flexible | 0014 |
| Avisa si una cuerda se corre más de 30 cents mientras se practica | No avisar                   | 0014 |
| Si faltó sonido durante una pregunta, el intento no cuenta        | Contarlo                    | 0014 |
| Sonidos de acierto y error activados                              | Apagados                    | 0015 |
| La calibración se recuerda y se corrige sola mientras se toca     | Pedir tres notas cada vez   | 0019 |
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
| Una nota durante un silencio cuenta como nota de más                      | Avisar sin contarla                | 0020       |
| La técnica comprueba nota y momento, no el dedo                           | Esperar a la cámara                | 0020       |

## Publicación

| Decisión                                                       | Alternativa            | ADR  |
| -------------------------------------------------------------- | ---------------------- | ---- |
| La versión nueva se aplica con un botón                        | Actualizar sola        | 0017 |
| Cada publicación es una versión, sin changelog                 | Changelog automático   | 0035 |
| El modo testeo está en **Más opciones**, no a la vista         | Un botón a la vista    | 0036 |
| Renovate semanal, falta instalar su app                        | Actualizar a mano      | 0017 |
| El instalador no está firmado: Windows muestra una advertencia | Comprar un certificado | —    |

## Sin hacer

Está en la [hoja de ruta](hoja-de-ruta.md).
