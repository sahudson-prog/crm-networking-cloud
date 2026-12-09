# Asignar industrias: evidencia local y siguiente gate

## Prueba local sin base

El banco de Edge monta `StructuralViews`, el botón real de Contactos/Planificar y el componente real del juego, sustituyendo el router, los paneles ajenos y el transporte de datos. No usa sesiones reales ni conecta Supabase. Comprueba interruptor apagado (incluye enlaces directos y cero accesos de datos), abrir/salir desde ambas vistas, atrás, preservar filtros de la URL, restaurar foco, swipe cancelado, tamaño móvil, No solo en la sesión, Sí, Mantener, Deshacer, reintento y diez acciones sin recargar el mazo entero. Volumen: 600 contactos ficticios.

Desde `cloud/web` del worktree, con las dependencias ya instaladas:

```powershell
npm run typecheck
node --experimental-strip-types --disable-warning=ExperimentalWarning --disable-warning=MODULE_TYPELESS_PACKAGE_JSON --test tests/industryReview.test.ts tests/industryReviewLive.test.mjs
node tests/local/industry-review-browser.cjs
```

El banco escucha solo en loopback. Las pruebas del adaptador real usan un cliente inventado, no PostgreSQL. El interruptor `NEXT_PUBLIC_INDUSTRY_REVIEW_ENABLED` sigue apagado por defecto; la prueba no cambia el entorno ni lo habilita en la app real.

## Validación bajo OK expreso de DEV

1. Verificar origen y nombre del destino DEV de forma local y comparar la referencia con la de PROD sin exponer credenciales. Si no se pueden distinguir inequívocamente, detener. Registrar SHA de los dos SQL revisados y comprobar antes que los objetos no existen con otro contrato.
2. Solo tras autorizar la ejecución, aplicar las migraciones 001 y 002 en orden al destino DEV verificado. Confirmar que la nueva columna es nullable y sin default, que las políticas de tabla no cambian, y que la función es invoker y solo el rol autenticado tiene ejecución como cliente. No usar datos reales ni modificar PROD.
3. Usar dos cuentas de prueba y un ciclo activo; armar contactos ficticios con y sin foco, fecha, industria y una Empresa. Validar cola y ambos accesos, No sin escritura, Sí sin fecha, Mantener con fecha, Quitar del foco y cada tipo de Deshacer. Verificar desde una segunda pestaña que la relación Empresa se conserva; si se reemplaza por fuera el vínculo que se quiere deshacer, el intento obsoleto debe fallar sin borrar el vínculo nuevo. Probar cierre de ciclo, acceso revocado y respuesta incierta. Restaurar solo estados de esas pruebas; no borrar datos.
4. Recargar y repetir una ronda desde el otro acceso. Reportar qué se verificó, qué no y cómo desactivar la UI sin retirar datos. No hacer push, abrir PR ni desplegar con el OK de DEV.

El impacto del SQL, los permisos y la reversión están en [la ficha de persistencia](ASIGNAR-INDUSTRIAS-PERSISTENCIA.md). Esta lista no autoriza ejecutar nada por sí sola.
