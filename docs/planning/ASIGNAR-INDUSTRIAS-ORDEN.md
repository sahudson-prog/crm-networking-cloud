# Asignar industrias: elegibilidad y orden

El mismo juego se abre desde Contactos o Planificar. Entran solo contactos activos, con foco y sin industria oficial asignada ni fecha `contacts.industries_reviewed_at`. Para la exclusión basta un vínculo oficial de Industria, incluso de otro ciclo o inactivo si el vínculo sigue existiendo. Solo las industrias activas del ciclo vigente forman el mazo. Entrar al juego nunca crea una industria, un vínculo o una fecha.

1. Sin Prioridades activas del ciclo vigente antes que con alguna. Empresa también cuenta para ordenar.
2. Agradecimiento enviado, Cita concretada, Agendado, Contactado y Pendiente.
3. Más interacciones válidas realizadas; desempate por nombre y luego ID.

La cola es estable dentro de la sesión. El primer Sí guarda su vínculo oficial y excluye al contacto al reabrir el juego, sin marcar una fecha. Los No a cartas sin vínculo no escriben ni se guardan entre sesiones; las cartas mantienen sus sellos al volver a un contacto anterior durante la misma sesión. Deshacer revierte el último cambio dentro de la sesión, incluyendo Mantener, Quitar del foco y un Sí confirmado. Un contacto con todas las cartas en No permite Mantener, Quitar del foco o ir a Objetivos. Mantener avanza como un salto sin Sí: conserva el foco y las respuestas en sesión, sigue pendiente y no escribe fecha ni modifica datos. Las fechas históricas ya guardadas se conservan y mantienen su efecto de exclusión.

## Interacción válida

Es visible en Contactos, vinculada explícitamente al contacto como participante, con fecha válida ya ocurrida. Se excluyen descarte, eliminación y cancelaciones reconocidas por el modelo de visibilidad existente. Cuenta el historial disponible, no solo el ciclo activo. Un mismo ID se cuenta una vez por contacto; llamada y café pesan igual. No se infieren interacciones por estado ni se usa el indicador Cafés.

## Aceptación

- Un contacto con vínculo de Industria o fecha de revisión no entra. Empresa no lo excluye.
- Un Pendiente sin Prioridades activas precede a un Agradecimiento enviado con Empresa activa. Las Prioridades históricas o inactivas no pesan en el orden.
- Más interacciones válidas preceden a menos dentro del mismo grupo y estado. Igual conteo se desempata por nombre e ID.
- Los No temporales no alteran ni orden, ni fecha ni asignaciones. Un nuevo lanzamiento vuelve a partir con cartas sin responder para cada contacto que siga elegible.

## Decisiones del juego: rondas y presentación

- Rondas de 20 contactos, sin selector (si todo el universo elegible tiene menos de 20, solo se muestran los que existen, sin duplicar contactos). La composición y el total de la ronda se congelan al empezar. El encabezado muestra solo «X de N», con hasta 20 contactos; el total pendiente se muestra en el resumen.
- **Cierre y siguiente ronda:** al llegar al final se muestra el resumen, sin repetir contactos en esa ronda. Saltar sin responder, saltar con solo No y elegir Mantener tienen el mismo tratamiento. Los contactos de esos tres casos, si siguen en foco y no están revisados, cuentan como «Contactos pendientes de la sesión». En «Otra ronda» van primero los contactos que no se han mostrado en esta sesión; los saltados solo completan los cupos restantes. Ambos grupos conservan el orden normal y, si un saltado vuelve en la misma sesión, conserva sus respuestas. Con el registro de vistos habilitado, se conserva entre aperturas por cuenta. Solo se registra un contacto que llegó a mostrarse con el juego visible, sin escribir en contactos ni guardar respuestas No. Si el registro no está disponible, se mantiene el orden temporal de la sesión.
- El primer Sí se guarda de inmediato y excluye al contacto al reabrir el juego, pero en la ronda abierta se completa su mazo carta por carta. Una respuesta no confirmada no avanza. Si se intenta salir con un Sí guardado e industrias de ese contacto sin revisar, se muestra «¿Salir igual?».
- Alto fijo en móvil. Tarjeta Sí verde y No rosa/roja con sello e ícono; área fija en ambos bordes, sin línea, con opacidad aproximada 0%, 20% a mitad del gesto y 40% al cruzar el borde interno. Cada área gana 20% de ancho sobre la geometría original (distancia base: el menor entre 35% del ancho y 140 px). El centro de la tarjeta cruza ese borde tanto para confirmar al soltar como para alcanzar 40% de opacidad. También confirma un flick horizontal suficientemente largo y rápido, aunque se suelte antes del borde. Los tirones cortos o soltadas lentas fuera del área no cuentan. Al confirmar, cancelar, deshacer o navegar, la siguiente carta arranca centrada y sin estado del gesto previo.
- **Ajuste 4:** al revisitar, se pueden cambiar respuestas y terminar el mazo en la última carta, sin volver a la primera. Al terminar, se pasa al contacto siguiente de la ronda y, si es el último, al resumen. Si se llega a la última carta dejando otras sin responder, se conserva lo marcado; un Sí excluye al contacto de rondas posteriores. Arrastre, botones y atajos comparten el mismo flujo. Los contactos fuera del foco solo vuelven mediante Deshacer.
- Cierre sin pausa: cuadro verde centrado, no interactivo, con ✓ «Contacto revisado», sin conteos y con el siguiente contacto ya cargado detrás. **Ajuste 5:** fondo crema tenue y desenfoque suave, cuadro centrado horizontalmente y apenas más abajo en pantallas bajas, sin cubrir el progreso, 1,3 s visible más 200 ms de entrada y 200 ms de salida. Con movimiento reducido queda solo la capa tenue con fade, sin desenfoque ni escala. El aviso y su fondo no capturan toques; se puede arrastrar la siguiente tarjeta mientras están visibles. El chime coincide con la aparición del aviso. El chime dura cerca de 0,75 s y tiene dos notas ascendentes; respeta Sonido On/Off, con On por defecto, preferencia por navegador e ícono de parlante con estado visible.
- Resumen por contacto: con prioridades (al menos una industria con Sí), quitados del foco y pendientes de la ronda en esta sesión. El total global va destacado. «Otra ronda» aparece solo si hay pendientes globales; si no, «Sin pendientes». Se mantienen Deshacer y Volver.
- El orden base y la elegibilidad no cambian. El registro nuevo es independiente de `contacts.industries_reviewed_at`, vínculos de industria, permisos de Contactos y estado de networking; ver `202612100001_industry_game_seen.sql`.

## Apertura desde Inicio y tiempo hasta la primera tarjeta

- La píldora abre el juego sobre Inicio sin navegar por Planificar. Atrás o Salir vuelven a Inicio; una URL directa sigue disponible. Mientras carga se muestra el marco del juego.
- El lector conserva las mismas consultas, páginas y orden. Lee hasta cuatro tandas de 80 contactos en paralelo por etapa, primero asignaciones y luego interacciones. No cambia Auth, la elegibilidad ni la regla de 20 por ronda.
- El número de solicitudes y filas no disminuye; una lectura de solo 20 exigiría calcular primero el orden global. Medir aparte el efecto en DEV conectado antes de afirmar tiempos.
