# Planificar: datos y prueba en DEV

> **Registro histórico del primer corte de DEV, 19 de diciembre de 2026.** Las descripciones y datos ficticios de abajo no certifican el candidato de release actual. Para las reglas vigentes, ver [Seguimientos](../COACH_RULES.md#seguimientos-en-planificar-matriz-del-orden-vigente) y [Candidatos](PROXIMOS-CAFES-DEV.md).

La vista corre dentro de la app completa. Mi semana muestra ayer, hoy y cinco días más según la fecha de Chile. A quién contactar incluye dos reglas en este corte: agradecer un café reciente confirmado con fecha y abrir el editor para incorporar un referido con canal válido. Prioridades conserva la vista aprobada. Su lectura está disponible, pero la escritura de metas no se habilitó en esta ronda.

## Datos de prueba

Alta manual con la cuenta de pruebas autorizada, el 19 de diciembre de 2026. Son personas y empresas ficticias; sus correos usan el dominio reservado planificar-qa.example. No se borró ni reemplazó la data existente.

| Contacto | Estado y evidencia |
| --- | --- |
| Fernanda Soto Neira, Nodo Arrayán | Cita concretada. Cita del 18 dic 16:00 elegida como fecha de café. Genera Hoy durante las primeras 48 h. |
| Matías Oyarzún Lagos, Paseo Cordillera | Agradecimiento enviado. Historial sintético en agosto, septiembre, octubre y noviembre. Isidora Mella Rojas quedó como referida activa con correo, sin ficha vinculada para poder probar el editor. |
| Julia Mardones Gil, Código Bahía | Agendado. Cita manual el 21 dic 10:00, sin invitación ni mensaje externo. |

Se añadieron tres fichas con sus correos, seis interacciones con sus participantes y un referido, a través de los formularios de la app. Los cambios de estado y la elección de la fecha dejaron los registros normales del flujo. No se ejecutó SQL ni se modificó el esquema o permisos en esta ronda.

## Volver atrás

- Código: revertir el commit local de integración en su rama deja el panel aprobado de Prioridades. No usar reset o clean sobre otros cambios.
- Sitio: no hubo publicación. Para volver a la vista anterior en DEV local, arrancar la app desde la revisión anterior apuntando al mismo DEV.
- Datos: el rollback de código no quita estas fichas. En la cuenta de prueba, quitar las citas e interacciones de esas tres fichas con los controles de Historia, descartar el referido de Matías y desactivar solo esas fichas. No hace falta restaurar la base ni tocar datos de otros contactos.
