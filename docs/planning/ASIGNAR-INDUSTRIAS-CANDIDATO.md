# Asignar industrias: candidato unificado

Una sola entrega: guardado de varias industrias, rondas, persistencia de vistos, accesos de Contactos y Planificar, y píldora de Inicio. El artefacto no depende de variables de activación. Mantener control de acceso y permisos de negocio. No mezclar Carrusel, Historia, Contactos liviano ni rendimiento.

## Base de datos, no ejecutar sin autorización separada

1. 202612090001_contact_industries_reviewed_at.sql: agrega a public.contacts la fecha nullable sin default ni relleno histórico.
2. 202612090002_industry_review_write.sql: agrega la función con permisos del invocador y validaciones de dueño, ciclo y versión. La aplicación cambia el foco existente y agrega o quita solo el vínculo exacto en contact_objective_assignments. No cambia su esquema.
3. 202612090003_industry_review_allow_multiple.sql: corrige el cuerpo de esa misma función para varias industrias. Sin tablas adicionales.
4. 202612100001_industry_game_seen.sql: tabla de vistos por usuario y contacto, con RLS, sin relleno; se escribe al mostrar el contacto. No guarda respuestas No ni cambios de networking.

Mantener en el juego nuevo no escribe una fecha. Fechas históricas y vínculos se conservan y siguen excluyendo. Verificar catálogo, firma y cuerpo, permisos, aislamiento con dos cuentas ficticias y recibos antes de decidir qué falta aplicar. DEV tiene historial previo de 001–003 según los recibos; no repetirlos por suposición. La 004 solo queda preparada en Git. Ningún SQL se ejecuta como parte de este candidato.

## Inicio y control de salida

La píldora de Cifras se calcula tras completar Ruta de inicio. Aplica la misma elegibilidad que el juego, no la prioridad comercial. No trae historial, datos personales ni el registro de vistos y no bloquea la primera vista. Sin mazo o sin lectura verificable no afirma que esté todo priorizado. La cola conserva vistos para orden, no para decidir elegibilidad.

Validar sin flags: rutas directas, uso táctil Edge, varios Sí, deshacer solo el segundo, salto y mantener, reabrir con vistos y mezcla 17+3, píldora al llegar a Cifras, títulos largos y errores. Safari/iPhone no son requisito de esta entrega. No usar datos reales en DEV.

No promover una UI activa antes de verificar que los objetos y permisos de base están listos. Push, respaldo, merge, SQL y despliegue tienen aprobaciones independientes. Ante un rollback, volver al artefacto web anterior: conservar fechas, vínculos y vistos; no retirar esquema ni restaurar la base como rollback habitual.
