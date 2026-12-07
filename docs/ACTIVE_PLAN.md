# Plan activo

## Propósito y autoridad

Este documento es el checkpoint de ejecución de Coffeecito. No sustituye a los contratos estables de los documentos especializados ni al código, schema, tests y configuración como evidencia de lo implementado. Si existe una contradicción material, detener el paso afectado y reportarla según [AGENTS.md](../AGENTS.md).

## Estado vigente

No hay una nueva iniciativa de producto contratada. Antes de abrir otra fase, verificar el baseline real y pedir al dueño decisión de alcance. Los procedimientos vigentes viven en el [runbook](RELEASE_RUNBOOK.md), y los candidatos en el [backlog](planning/BACKLOG.md).

## CAL-SHARED y CONTACT-CSV-01: cierre PROD (07/12/2026)

- El [PR funcional #65](https://github.com/sahudson-prog/crm-networking-cloud/pull/65) se integró en `4f78a4d91ee83c2161926b9df0cf5448fb887667`; el dueño confirmó Production Ready/Current y smoke. Backup fresco, restore aislado, ensayo del paquete, instalación OFF y disponibilidad previa al corte acreditados. El corte transaccional retiró V2 globalmente antes de admitir al primer propietario.
- Status y Member: motor, gestor y LOGIN activos en la comprobación. Cobertura: un propietario elegible, también observado en V2, admitido; `eligible_remaining=0` y `eligible_v2_remaining=0`. Es una foto, no un alta automática. Para nuevas admisiones o parada autorizada, seguir [el procedimiento vigente](RELEASE_RUNBOOK.md#promoción-consolidada-cal-shared); no repetir instalación ni corte, y no reabrir V2.
- Smoke autenticado PROD **solo de lectura y navegación**: vCard/CSV, selector ICS/calendario compartido y gestor. No se importaron archivos, conectaron calendarios ni editaron vínculos. La evidencia de escritura y proveedores corresponde a QA DEV/aislada; no certifica escrituras PROD. El [detalle histórico de QA y del corte](https://github.com/sahudson-prog/crm-networking-cloud/blob/d740cc8ab214a632bda252f18842c91cce875231/docs/ACTIVE_PLAN.md#cal-shared-y-contact-csv-01-cierre-prod-07122026) se conserva en Git.
- El [PR documental #66](https://github.com/sahudson-prog/crm-networking-cloud/pull/66) se integró en `d740cc8ab214a632bda252f18842c91cce875231`. El 07-12-2026 se comprobó que el [deployment Production de ese SHA](https://vercel.com/crm-networking-dev/coffeecito-prod/8kydou4MTuutmAN18pxaeutMjnGt) estaba `Ready` y servía `coffeecito.cl`. No acredita un segundo smoke ni nuevas escrituras. La evidencia de disparadores vive en [ENVIRONMENTS.md](ENVIRONMENTS.md#preview-y-staging).

## Registro libre (REG-OPEN-01): cierre OFF y activación pendiente

Para [PR #62](https://github.com/sahudson-prog/crm-networking-cloud/pull/62), el dueño confirmó preflight, backup/restore, SQL/verificadores PROD y smoke OFF con login existente, landing y navegación. El último estado OFF corresponde a esa comprobación. El `success` de GitHub no acredita que ese SHA haya servido el dominio, y el cierre documental #66 no suple esa evidencia específica.

El alta pública Google/email sigue **NO PROBADA**. Cualquier prueba real o activación ON requiere una ventana y aprobación separadas según [el procedimiento REG-OPEN-01](planning/REG-OPEN-01-PROD-CUTOVER.md). No dar ON por hecho ni repetir controles del cierre OFF sin evidencia de cambio.

## Retomar el trabajo

1. Leer [AGENTS.md](../AGENTS.md) y este checkpoint; consultar solo los documentos especializados pertinentes.
2. Verificar `origin/main`, el clone canónico y, si hay fase activa, su rama y worktree según [el runbook](RELEASE_RUNBOOK.md).
3. Antes de implementar, reportar fase y estado, SHA comprobado, rama/worktree, qué está hecho, pendiente o bloqueado, qué requiere acción manual/remota y el siguiente paso concreto. Reconstruir el detalle desde Git; no asumir que un checkpoint antiguo describe el estado actual.

## Deuda / pre-Early-Access gate

- Antes de ampliar el acceso real, revisar seguridad de dependencias contra el árbol actual, privacidad/retención y controles de abuso del registro abierto. El audit histórico no certifica el árbol actual ni justifica correcciones sin aprobar alcance.
- El cierre de releases anteriores no elimina las verificaciones pendientes de Calendar posterior a UI-STRUCT cuando sean aplicables al alcance, E2E Google histórico/periódico ni retención de PII. No reabrir releases de oficio.

## Candidatos futuros sin prioridad aprobada

Consultar [BACKLOG.md](planning/BACKLOG.md) para el hardening de diagnósticos de sync, consentimiento Google, privacidad/retención, QA y refinamientos del core. Los enlaces no contratan trabajo. Para los candidatos con ficha, conservar la decisión en su documento: [OBS-BETA-01](planning/OBS-BETA-01.md), [QA-UX-01](planning/QA-UX-01.md), [UX-SAVE-01](planning/UX-SAVE-01.md) y [UX-COPY-01](planning/UX-COPY-01.md). El [orden UX anterior](https://github.com/sahudson-prog/crm-networking-cloud/blob/d740cc8ab214a632bda252f18842c91cce875231/docs/ACTIVE_PLAN.md#iniciativas-ux-planificadas-para-beta) no autoriza ninguna de las pendientes ni desplaza los gates pre-Early-Access.

- **UX-NAV-01 · decisión pendiente, sin ficha propia:** investigar los estados de carga repetidos al navegar entre vistas. No hay causa raíz confirmada; antes de implementar, reproducir y acordar el comportamiento. Referencias: [UI](UI_SYSTEM.md), [producto](PRODUCT.md) y [testing](TESTING.md).

## Antecedentes de releases cerradas

El [checkpoint previo a #65 y el pipeline histórico](https://github.com/sahudson-prog/crm-networking-cloud/blob/d740cc8ab214a632bda252f18842c91cce875231/docs/ACTIVE_PLAN.md#checkpoint-histórico-anterior-a-pr-65) permanecen en Git. Las fichas de [INV-01](planning/INV-01.md), [OBJ-02](planning/OBJ-02.md), [ONBOARDING-01](planning/ONBOARDING-01.md) y [BRAND-BETA-01](planning/BRAND-BETA-01.md) conservan sus decisiones. El [PR #23](https://github.com/sahudson-prog/crm-networking-cloud/pull/23) conserva el antecedente de LEGAL-01; el contrato actual vive en [privacidad](PRIVACY_COMPLIANCE.md), [seguridad](SECURITY_ACCESS.md) y [modelo de datos](DATA_MODEL.md). El [runbook](RELEASE_RUNBOOK.md) es la referencia de la operación estable, no el relato del corte de Git local ni el cierre de REL-01.

## Reglas de mantención

Actualizar el checkpoint solo al cambiar la fase, baseline, evidencias, bloqueos o siguiente paso. Al cerrar una fase, dejar resultado estable, PR/SHA, deploy y alcance de smoke. Mantener contratos en sus documentos propietarios y el detalle histórico en Git. No presentar propuestas como contratadas ni resolver contradicciones en silencio.
