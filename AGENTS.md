# Reglas para Codex en CRM Networking

Este archivo contiene solo instrucciones transversales para trabajar en este repositorio. No es manual de producto, arquitectura, datos, UI, QA ni planificación.

## Fuente de verdad

- La aplicación activa vive en `cloud/web`.
- El backend usa Supabase/Postgres; schema, migraciones y verificadores viven en `cloud/supabase`.
- Código, schema, migrations, tests y configuración prueban el estado observado; no sustituyen el contrato ni otorgan permisos.
- La documentación especializada se consulta solo cuando es relevante para la tarea.
- Antes de planificar o implementar producto o release, leer [ACTIVE_PLAN.md](docs/ACTIVE_PLAN.md) para el checkpoint y los documentos especializados para los contratos estables.
- Mantener herramientas legacy aisladas del runtime cloud.

## Forma de trabajo

- Trabajar en cambios pequeños, acotados, reversibles y verificables.
- Antes de crear una función, componente, tabla, regla o flujo nuevo, revisar si ya existe algo reutilizable en el contexto directamente relacionado.
- Preferir extender, parametrizar o corregir piezas existentes antes que duplicar lógica.
- No hacer refactors amplios, limpiezas colaterales ni cambios de alcance si no son necesarios para el objetivo.
- Si el encargo contradice un .md aplicable, o dos fuentes discrepan sobre un contrato material, detener el paso afectado y reportar las dos referencias y una propuesta. Separar una descripción desactualizada de un conflicto de contrato o autorización; no resolver este último eligiendo una fuente en silencio. Si solo hay ambigüedad de implementación, elegir lo más conservador y reversible y declarar el supuesto.

## Seguridad y efectos externos

- No exponer secretos, tokens, variables `.env`, credenciales, cuerpos de correos, minutas, teléfonos, correos personales ni datos sensibles.
- La revisión y aprobación de cambios persistentes, incluidas migraciones, se rigen por [PROD_CONTRACTS.md](docs/PROD_CONTRACTS.md#regla-para-agentes-y-aprobación).
- No inferir permiso para operaciones externas, destructivas o con datos reales. La publicación y promoción se rigen por [RELEASE_RUNBOOK.md](docs/RELEASE_RUNBOOK.md); fuera de ese flujo, pedir autorización explícita para cambios en servicios externos, permisos, secretos, borrados o gastos.
- Una autorización explícita cubre solo el paso aprobado y no se pide de nuevo. Si aparece un riesgo material nuevo, informarlo y detener ese paso hasta que el dueño decida. No inferir los OK separados de SQL, respaldo, push, PR, merge o despliegue.

## Validación

- Validar proporcionalmente al riesgo y alcance del cambio.
- Codex no debe solicitar ni proponer pruebas visuales en navegadores externos a su entorno integrado.
- Ejecutar primero la validación más específica y barata relacionada con el cambio.
- Ampliar a `npm run typecheck`, tests más amplios o `npm run build` cuando el alcance o riesgo lo justifique.
- Si no se puede ejecutar una validación importante, reportarlo claramente junto con el riesgo residual.

## Git y archivos

- Usar el clone canónico y el worktree aislado según [RELEASE_RUNBOOK.md](docs/RELEASE_RUNBOOK.md#repositorio-canónico). No usar clones históricos para implementar.
- No revertir cambios del usuario salvo solicitud explícita.
- No usar comandos destructivos como reset, clean o borrados masivos sin autorización clara.
- Antes de editar archivos, entender el contexto cercano y mantener los cambios limitados al objetivo.
- No hacer commit, push, PR, merge, rebase ni cambios de rama fuera del alcance autorizado y del flujo del runbook.
- El commit local está permitido en el worktree de la tarea, nunca en `main`. Push, apertura del PR en borrador y merge requieren el OK explícito del dueño según el runbook; el dueño realiza el merge con un OK separado.

## Routing documental

Consulta documentación adicional solo según el tipo de tarea:

- Producto: `docs/PRODUCT.md`.
- Dominio y vocabulario: `docs/DOMAIN_MODEL.md`.
- Arquitectura: `docs/ARCHITECTURE.md`.
- Datos y schema: `docs/DATA_MODEL.md` y `cloud/supabase`.
- Importación/sincronización: `docs/INGESTION_SYNC.md`.
- Google: `docs/connectors/GOOGLE.md`.
- Acciones internas: `docs/ACTIONS.md`.
- Coach: `docs/COACH_RULES.md`.
- Auth, RLS, roles y permisos: `docs/SECURITY_ACCESS.md`.
- Compatibilidad de releases y estado persistente PROD: `docs/PROD_CONTRACTS.md`.
- Ambientes, deploy y configuración externa: `docs/ENVIRONMENTS.md`.
- Privacidad y datos personales: `docs/PRIVACY_COMPLIANCE.md`.
- UI: `docs/UI_SYSTEM.md`.
- Testing: `docs/TESTING.md`.
- Planificación: [checkpoint activo](docs/ACTIVE_PLAN.md) y [candidatos](docs/planning/BACKLOG.md).
