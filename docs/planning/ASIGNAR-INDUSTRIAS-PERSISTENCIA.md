# Asignar industrias: propuesta para revisar antes de DEV

## Cambios por tabla y permisos

| Tabla | Cambios estructurales y escrituras | Acceso |
| --- | --- | --- |
| `public.contacts` | Único campo nuevo: `industries_reviewed_at timestamptz`, opcional, sin default, backfill ni índice. Mantener escribe la hora del servidor y Deshacer la limpia únicamente sobre la versión confirmada. Quitar del foco y Deshacer usan la bandera de foco existente. | No cambia ninguna regla ni permiso de tabla. Los permisos de tabla y la RLS vigente se aplican también al campo nuevo. |
| `public.contact_objective_assignments` | Sin cambios de esquema. Sí agrega un vínculo de Industria; desmarcar o deshacer borra solo el ID exacto confirmado en esta sesión, no reemplaza una lista. | Permisos ya existentes; sin nuevos grants ni reglas. |
| `public.contact_networking_transitions` | Sin cambios; el trigger existente de Contactos audita quitar o restaurar foco. | Sin cambios. |
| `networking_cycles`, `objectives`, `interactions`, `interaction_participants` | Solo lectura; el lector filtra contactos activos con foco y sin fecha, excluye vínculos existentes de industria y pide actividad resumible solo de candidatos, sin notas ni cuerpos. | Sin cambios. |

La segunda migration agrega **solo** `public.write_industry_review_v1(uuid,text,uuid,text,uuid,uuid,timestamptz)`. Corre con permisos de quien llama (SECURITY INVOKER), no del dueño de la función; mantiene RLS y exige dueño, acceso efectivo, ciclo y versión vigentes. Concede EXECUTE a authenticated y no a PUBLIC, anon, service_role o supabase_auth_admin. No cambia roles ni permisos preexistentes. No hace DML al instalar. Las respuestas No de cartas sin vínculo se quedan en memoria, no hay tablas de revisión, bitácora ni trigger nuevo. El cliente no reintenta automáticamente cuando falta respuesta o la sesión quedó obsoleta. Al salir, una sola notificación a las vistas si hubo escrituras o un resultado incierto.

## Verificación en orden

1. Sin tocar DEV: prueba de tipos y pruebas del flujo/tipos de escritura con transporte falso; validar que el interruptor por defecto siga apagado y que las dos entradas solo aparezcan si se habilita en una evaluación autorizada. No afirmar que pasó Postgres por una prueba de transporte.
2. Con OK separado, identificar DEV y comprobar en solo lectura catálogos y permisos efectivos: el campo, firma nueva y reglas de propiedad no están superpuestos con un objeto diferente; clone/worktree/versión correctos; no producción ni cuentas reales. Revisar el lock y las guardas actuales de Contactos/asignaciones y la lectura de actividad con calendario compartido.
3. Con OK específico para aplicar SQL en DEV, instalar en el orden de archivo 001 y 002. Verificar ambos objetos, `prosecdef=false`, búsqueda fijada, acceso execute solo para authenticated más el propietario, grants y RLS de tablas sin cambios. Probar usuario A/B, usuario revocado, sesión sin acceso efectivo, ciclo/catálogo cambiado, contacto fusionado, dos sesiones, confirmación perdida; demostrar que deshacer no toca un vínculo reemplazado ni otras prioridades. Prueba con la aplicación real y solo registros ficticios; el código exige `NEXT_PUBLIC_INDUSTRY_REVIEW_ENABLED=true`, no configurado en esta tarea. Medir primer render y guardado sin relecturas globales por tarjeta.

## Reversión

En código se puede apagar la entrada sin cambiar datos ni publicar nada automáticamente. Si no se aplicó SQL no hay nada que revertir en la base; si se aplicó, no borrar fechas ni vínculos automáticamente. Preservar las fechas ya escritas al retirar la UI; cualquier retirada de función, permisos o columna requiere plan y OK independiente. Las dos migraciones son transaccionales individualmente; si la segunda falla, la primera seguiría instalada y sin consumidor activo.
